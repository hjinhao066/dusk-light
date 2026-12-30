// Two lamps with the same small interface: a real Matter light, and a simulated one for the demo and the tests.
//   read()            -> { on, level, colorMode, mireds, hue, sat }   level/hue/sat are Matter's 0–254
//   on() / off()
//   level(v, t)       t = transition in tenths of a second
//   ct(mireds, t) / hs(hue, sat, t)
//   close()
// onChange() fires when the lamp reports a change, onOnline(bool) when it connects or drops.

export async function openMatterLamp({ storage, nodeId = 1, onChange, onOnline }) {
  await import("@matter/nodejs");
  const { Environment, Logger } = await import("@matter/main");
  const { NodeId } = await import("@matter/main/types");
  const { OnOff, LevelControl, ColorControl } = await import("@matter/main/clusters");
  const { CommissioningController } = await import("@project-chip/matter.js");
  const { NodeStates } = await import("@project-chip/matter.js/device");

  const env = Environment.default;
  env.vars.set("storage.path", storage);
  Logger.level = process.env.MATTER_LOG || "warn";
  const controller = new CommissioningController({
    environment: { environment: env, id: "dusk-light" }, autoConnect: false, adminFabricLabel: "dusk-light",
  });
  await controller.start();
  if (!controller.getCommissionedNodes().length) {
    await controller.close();
    throw Object.assign(new Error("No lamp is paired yet. Run: npm run pair -- <11-digit Matter code>   (or try it without one: npm run demo)"), { code: "UNPAIRED" });
  }
  const node = await controller.getNode(NodeId(nodeId));
  node.events.stateChanged.on(s => onOnline(s === NodeStates.Connected));
  node.events.attributeChanged.on(() => onChange());
  node.connect();
  if (!node.initialized) await node.events.initialized;
  const ep = node.getDevices()[0];
  const o = ep.getClusterClient(OnOff.Cluster), l = ep.getClusterClient(LevelControl.Cluster), c = ep.getClusterClient(ColorControl.Cluster);
  if (!o || !l || !c) throw new Error("This lamp has no on/off, brightness or color control over Matter");
  const opts = { optionsMask: {}, optionsOverride: {} };
  return {
    connected: () => node.isConnected,
    read: async () => ({
      on: await o.attributes.onOff.get(),
      level: await l.attributes.currentLevel.get(),
      colorMode: await c.attributes.colorMode.get(),
      mireds: await c.attributes.colorTemperatureMireds.get(),
      hue: await c.attributes.currentHue?.get(),
      sat: await c.attributes.currentSaturation?.get(),
    }),
    on: () => o.commands.on(),
    off: () => o.commands.off(),
    level: (v, t) => l.commands.moveToLevelWithOnOff({ level: v, transitionTime: t, ...opts }),
    ct: (m, t) => c.commands.moveToColorTemperature({ colorTemperatureMireds: m, transitionTime: t, ...opts }),
    hs: (h, s, t) => c.commands.moveToHueAndSaturation({ hue: h, saturation: s, transitionTime: t, ...opts }),
    close: () => controller.close(),
  };
}

export async function openSimLamp({ onChange, onOnline }) {
  const s = { on: false, level: 254, colorMode: 2, mireds: 200, hue: 0, sat: 0 };
  let up = true, failNext = 0;
  const change = patch => async () => {
    if (!up) throw new Error("simulated lamp is unplugged");
    if (failNext > 0) { failNext--; throw new Error("simulated lamp did not answer"); }
    Object.assign(s, patch);
    setTimeout(onChange, 5);
  };
  return {
    connected: () => up,
    read: async () => { if (!up) throw new Error("simulated lamp is unplugged"); return { ...s }; },
    on: () => change({ on: true })(),
    off: () => change({ on: false })(),
    level: v => change({ on: true, level: v })(),
    ct: m => change({ colorMode: 2, mireds: m })(),
    hs: (h, sat) => change({ colorMode: 0, hue: h, sat })(),
    close: async () => {},
    // demo and tests only: act like the wall switch, a voice assistant, or a flaky network
    outside: patch => { Object.assign(s, patch); if (up) onChange(); },
    plug: v => { up = v; onOnline(v); },
    fail: n => { failNext = n; },
  };
}
