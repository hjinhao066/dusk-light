// dusk-light: one ceiling light, a web page, and an evening that dims itself to red.
// node server.mjs           real Matter lamp (pair it first: npm run pair -- <code>)
// node server.mjs --demo    simulated lamp, no hardware and no npm install needed
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openMatterLamp, openSimLamp } from "./lamp.mjs";
import { rampTarget, stageOf } from "./evening.mjs";
import { winddownStart, winddownTarget, WINDDOWN_MINUTES, FINAL as WINDDOWN_FINAL, END_MIN as WD_MIN, END_MAX as WD_MAX } from "./winddown.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEMO = process.argv.includes("--demo");
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const isHM = v => typeof v === "string" && HM.test(v);
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

// ---------- Settings: how this machine and lamp are set up (settings.json, optional) ----------
let settings = {};
if (!DEMO || process.env.DUSK_SETTINGS) {
  const file = process.env.DUSK_SETTINGS || path.join(ROOT, "settings.json");
  if (fs.existsSync(file)) {
    try { settings = JSON.parse(fs.readFileSync(file, "utf8")); if (!isObj(settings)) throw new Error("not a JSON object"); }
    catch (e) { console.error(`Cannot read ${file}: ${e.message}`); process.exit(1); }
  }
}
// Names this page may be opened under. Anything else is refused, so a website cannot point its own name at your lamp (DNS rebinding).
const HOSTS = new Set((Array.isArray(settings.hosts) ? settings.hosts : []).map(h => String(h).toLowerCase()));
const hostOk = host => {
  const h = String(host || "").toLowerCase().replace(/:\d+$/, "");
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /^\[[0-9a-f:.%]+\]$/.test(h) || /^[a-z0-9-]+$/.test(h) || /\.(local|lan|home|internal|localhost|home\.arpa|ts\.net)$/.test(h) || HOSTS.has(h);
};
const PORT = Number(process.env.PORT || settings.port || 8795);
const HOST = process.env.HOST || settings.host || (DEMO ? "127.0.0.1" : "0.0.0.0");
const TZ = process.env.DUSK_TZ || settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
const CT_MIN_K = settings.minKelvin || 2700, CT_MAX_K = settings.maxKelvin || 6500;
const CALENDAR = settings.calendarFile || null;
let MEETING;
try { MEETING = new RegExp(settings.meetingPattern || "coffee chat|interview|mock|1:1|zoom|meeting|\\bcall\\b|会议|面试|通话", "i"); new Intl.DateTimeFormat("en-CA", { timeZone: TZ }); }
catch (e) { console.error(`settings.json: ${e.message}`); process.exit(1); }

// Everything this program writes goes in one folder. The demo uses a throwaway one.
const DATA = process.env.DUSK_DATA || (DEMO ? fs.mkdtempSync(path.join(os.tmpdir(), "dusk-light-")) : path.join(ROOT, "data"));
fs.mkdirSync(DATA, { recursive: true });
const CONFIG = path.join(DATA, "config.json"), FIRED = path.join(DATA, "fired.json");
const LOG = path.join(DATA, "events.log"), HEARTBEAT = path.join(DATA, "heartbeat.json");

// ---------- Small helpers ----------
const log = (msg, extra) => {
  const line = `${new Date().toISOString()} ${msg}${extra ? " " + JSON.stringify(extra) : ""}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG, line + "\n");
    if (fs.statSync(LOG).size > 2_000_000) fs.renameSync(LOG, LOG + ".1");
  } catch {}
};
const writeJsonAtomic = (file, obj) => {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const kToMired = k => Math.round(1e6 / k);
const miredToK = m => (m > 0 ? Math.round(1e6 / m / 50) * 50 : null);
const pctToLevel = p => clamp(Math.round((p / 100) * 254), 1, 254);
const levelToPct = l => Math.round((l / 254) * 100);
const hmToMin = hm => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

// ---------- Clock: real time, except in the demo, where an evening can play in half a minute ----------
const clock = { real: Date.now(), sim: Date.now(), speed: 1 };
const now = () => clock.sim + (Date.now() - clock.real) * clock.speed;
let wakeLoop = () => {};
const setSpeed = speed => { clock.sim = now(); clock.real = Date.now(); clock.speed = speed; wakeLoop(); };
const sleep = ms => new Promise(r => setTimeout(r, ms / clock.speed));
const nowParts = (at = now()) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, min: Number(p.hour) * 60 + Number(p.minute) };
};

// ---------- What you change on the page (data/config.json) ----------
const SCENES = [
  { id: "bright", name: "Bright", level: 100, kelvin: 5000 },
  { id: "daylight", name: "Cool white", level: 100, kelvin: 6500 },
  { id: "warm", name: "Warm", level: 65, kelvin: 2700 },
  { id: "movie", name: "Movie", level: 5, kelvin: 2700 }, // a ceiling light reflects in the screen, full dark tires the eyes
  { id: "amber", name: "Amber", level: 15, hue: 30, sat: 100 },
  { id: "red", name: "Red reading", level: 20, hue: 0, sat: 100 },
  { id: "night", name: "Night light", level: 2, hue: 0, sat: 100 },
].map(sc => sc.kelvin ? { ...sc, kelvin: clamp(sc.kelvin, CT_MIN_K, CT_MAX_K) } : sc);
const DEFAULT_CONFIG = {
  bedtime: { enabled: true, time: "22:30", minutes: 180 }, // the evening fade ends here, and starts this many minutes before
  nightEnd: "06:00",
  autoNightOnPowerOn: true, // switching the lamp on during the fade gives the evening light, not full white
  wake: { enabled: false, time: "07:30", minutes: 20 },
  fadeMinutes: 20,
  autoOff: { enabled: false, time: "23:30" },
  sceneLevels: {},
};
class HttpError extends Error { constructor(code, msg, key) { super(msg); this.code = code; this.key = key; } }
const num = (v, lo, hi, name) => {
  const n = Number(v);
  if (v === null || v === "" || typeof v === "boolean" || !Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, `${name} must be between ${lo} and ${hi}`);
  return n;
};
const validateConfig = body => {
  const out = {};
  const time = (v, name) => { if (!isHM(v)) throw new HttpError(400, `${name} must look like HH:MM`); return v; };
  if (body.bedtime !== undefined) {
    const b = isObj(body.bedtime) ? body.bedtime : {};
    out.bedtime = { enabled: !!b.enabled, time: time(b.time, "bedtime"), minutes: num(b.minutes ?? 180, 30, 240, "minutes") };
  }
  if (body.nightEnd !== undefined) out.nightEnd = time(body.nightEnd, "nightEnd");
  if (body.autoNightOnPowerOn !== undefined) out.autoNightOnPowerOn = !!body.autoNightOnPowerOn;
  if (body.wake !== undefined) {
    const w = isObj(body.wake) ? body.wake : {};
    out.wake = { enabled: !!w.enabled, time: time(w.time, "wake time"), minutes: num(w.minutes ?? 20, 5, 60, "wake minutes") };
  }
  if (body.fadeMinutes !== undefined) out.fadeMinutes = num(body.fadeMinutes, 1, 120, "fadeMinutes");
  if (body.autoOff !== undefined) {
    const a = isObj(body.autoOff) ? body.autoOff : {};
    out.autoOff = { enabled: !!a.enabled, time: time(a.time, "lights-out time") };
  }
  return out;
};
let config = structuredClone(DEFAULT_CONFIG);
if (fs.existsSync(CONFIG)) {
  try {
    const saved = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
    if (!isObj(saved)) throw new Error("not a JSON object");
    config = { ...config, ...validateConfig(saved) };
    const ids = new Set([...SCENES.map(x => x.id), "winddown"]);
    if (isObj(saved.sceneLevels)) config.sceneLevels = Object.fromEntries(Object.entries(saved.sceneLevels).filter(([k, v]) => ids.has(k) && v >= 1 && v <= 100));
  } catch (e) {
    try { fs.renameSync(CONFIG, `${CONFIG}.bad-${Date.now()}`); } catch {}
    log("config.json was unreadable, set aside, using defaults", { err: e.message });
  }
}

// ---------- The lamp ----------
let lamp = null;
let online = false;
let problem = null; // "install" or "unpaired": the page says what to do instead of blaming the wall switch
let lastSeen = null;
let ourCommandUntil = 0; // short window after our own command, to tell it from someone else switching the lamp on
let weTurnedOffAt = 0;
const state = { on: null, level: null, colorMode: null, mireds: null, hue: null, sat: null };
const sseClients = new Set();

// Each scene remembers the brightness you last dragged it to. Bright is always 100%.
const FIXED_LEVEL = new Set(["bright"]);
let activeScene = null;
const sceneLevel = sc => (!FIXED_LEVEL.has(sc.id) && Number.isFinite(config.sceneLevels?.[sc.id]) ? config.sceneLevels[sc.id] : sc.level);
const WINDDOWN = { id: "winddown", level: WINDDOWN_FINAL.level, hue: 0, sat: 100 }; // counts as a scene: it remembers its end brightness
const winddownEnd = () => sceneLevel(WINDDOWN);
const publicConfig = () => ({
  ...config,
  name: settings.name || null,
  kelvin: { min: CT_MIN_K, max: CT_MAX_K },
  scenes: SCENES.map(sc => ({ ...sc, level: sceneLevel(sc), defaultLevel: sc.level, remembered: sceneLevel(sc) !== sc.level })),
  winddown: { level: winddownEnd(), defaultLevel: WINDDOWN.level, remembered: winddownEnd() !== WINDDOWN.level, minutes: WINDDOWN_MINUTES },
});
// Still "in" a scene as long as the color matches. Brightness is not checked: that is the thing being remembered.
function currentScene() {
  const sc = activeScene && (activeScene === WINDDOWN.id ? WINDDOWN : SCENES.find(x => x.id === activeScene));
  if (!sc || !state.on || effect || goveeSceneOn) return null;
  if (sc.kelvin) return state.colorMode === 2 && Math.abs((miredToK(state.mireds) ?? 0) - sc.kelvin) <= 150 ? sc.id : null;
  const h = Math.round(((state.hue ?? 0) / 254) * 360), d = Math.abs(h - sc.hue) % 360;
  return state.colorMode === 0 && Math.min(d, 360 - d) < 8 ? sc.id : null;
}
let saveLevelsTimer = null;
const saveConfig = () => writeJsonAtomic(CONFIG, config);
function rememberSceneLevel(pct) {
  const id = currentScene();
  if (!id || FIXED_LEVEL.has(id)) return;
  if (id === WINDDOWN.id && (pct < WD_MIN || pct > WD_MAX)) return; // turned it up to read, not a new end point
  config.sceneLevels = { ...config.sceneLevels, [id]: pct };
  clearTimeout(saveLevelsTimer);
  saveLevelsTimer = setTimeout(() => { try { saveConfig(); log("remembered scene brightness", { id, pct }); } catch (e) { log("could not save scene brightness", { err: e.message }); } }, 2000);
}

const publicState = () => ({
  online, lastSeen, problem,
  now: now(),
  demo: DEMO ? { speed: clock.speed, hm: nowParts().hm } : null,
  on: state.on,
  brightness: state.level != null ? levelToPct(state.level) : null,
  mode: state.colorMode === 2 ? "ct" : state.colorMode === 0 ? "hs" : state.colorMode === 1 ? "xy" : null,
  kelvin: state.colorMode === 2 ? miredToK(state.mireds) : null,
  hue: state.hue != null ? Math.round((state.hue / 254) * 360) : null,
  sat: state.sat != null ? Math.round((state.sat / 254) * 100) : null,
  effect: effect ? { id: effect.id, name: EFFECTS[effect.id].name, endsAt: effect.endsAt ?? null } : null,
  bed: bedInfo(),
  autoOff: offInfo(),
  presence: { state: presence.state, at: presence.at || null },
  goveeScene: goveeSceneOn,
  scene: currentScene(),
});
const snapshot = () => `data: ${JSON.stringify({ state: publicState(), config: publicConfig() })}\n\n`;
const broadcast = () => { if (!sseClients.size) return; const data = snapshot(); for (const res of sseClients) res.write(data); };

let refreshing = null, refreshAgain = false;
function refreshState() {
  if (refreshing) { refreshAgain = true; return refreshing; }
  refreshing = (async () => {
    try { do { refreshAgain = false; await doRefresh(); } while (refreshAgain); }
    finally { refreshing = null; }
  })();
  return refreshing;
}
async function doRefresh() {
  if (!lamp) return;
  const prevOn = state.on;
  Object.assign(state, await lamp.read());
  lastSeen = new Date().toISOString();
  if (prevOn === false && state.on === true && Date.now() > ourCommandUntil) onExternalPowerOn();
  else if (prevOn === true && state.on === true) checkExternal();
  if (prevOn === true && state.on === false && Date.now() - weTurnedOffAt > 3000 && effect) {
    log("switched off elsewhere, stopping mode", { id: effect.id });
    stopEffect("switched off elsewhere").catch(() => {});
  }
  broadcast();
}
function setOnline(v) {
  const was = online;
  online = v;
  if (was !== v) log(v ? "lamp online" : "lamp offline");
  if (!v && was) {
    state.on = false; // the wall switch cut the power, so coming back counts as "switched on elsewhere"
    if (effect) stopEffect("lamp offline").catch(() => {});
  }
  if (v && !was) refreshState().catch(() => {});
  broadcast();
}
async function startLamp() {
  const hooks = { onChange: () => refreshState().catch(() => {}), onOnline: setOnline };
  lamp = DEMO ? await openSimLamp(hooks) : await openMatterLamp({ storage: path.join(DATA, "matter"), nodeId: Number(settings.nodeId || 1), ...hooks });
  online = lamp.connected();
  await refreshState();
  log(DEMO ? "simulated lamp ready" : "lamp connected", { online });
}

// The last values we sent. If the lamp reports something else, somebody else moved it: a voice assistant, its own app, the wall switch.
const cmd = { level: null, mode: null, mireds: null, hue: null, sat: null, at: 0 };
const mark = () => { ourCommandUntil = Date.now() + 5000; cmd.at = Date.now(); goveeSceneOn = null; };
const syncCmd = () => { Object.assign(cmd, { level: state.level, mode: state.colorMode, mireds: state.mireds, hue: state.hue, sat: state.sat }); };
let recheck = null;
function checkExternal() {
  if (effect || goveeSceneOn || cmd.level == null) return syncCmd();
  const hd = Math.abs((state.hue ?? 0) - (cmd.hue ?? 0));
  const off = Math.abs((state.level ?? 0) - cmd.level) > 6 || (cmd.mode != null && state.colorMode !== cmd.mode)
    || (state.colorMode === 2 && Math.abs((state.mireds ?? 0) - (cmd.mireds ?? 0)) > 8)
    || (state.colorMode === 0 && (Math.min(hd, 254 - hd) > 6 || Math.abs((state.sat ?? 0) - (cmd.sat ?? 0)) > 12));
  if (!off) return;
  if (Date.now() < cmd.at + 3000) { // we just sent something, the lamp may still be moving
    clearTimeout(recheck); recheck = setTimeout(() => refreshState().catch(() => {}), 3200);
    return;
  }
  syncCmd();
  log("lamp changed elsewhere", { level: levelToPct(state.level ?? 0), mode: state.colorMode });
  activeScene = null;
  bedManual("changed elsewhere");
}

async function setPower(on) {
  mark();
  if (on) { cmd.level = null; await lamp.on(); } // the lamp picks its own brightness here, so there is nothing to compare with yet
  else { weTurnedOffAt = Date.now(); await lamp.off(); }
}
async function setBrightness(pct, transition = 0) {
  mark();
  cmd.level = pctToLevel(pct);
  await lamp.level(cmd.level, transition); // also switches the lamp on
}
async function setKelvin(k, transition = 4) {
  mark();
  const m = kToMired(clamp(k, CT_MIN_K, CT_MAX_K));
  Object.assign(cmd, { mode: 2, mireds: m });
  await lamp.ct(m, transition);
}
async function setHueSat(hueDeg, satPct, transition = 4) {
  mark();
  const hue = clamp(Math.round((((hueDeg % 360) + 360) % 360 / 360) * 254), 0, 254), sat = clamp(Math.round((satPct / 100) * 254), 0, 254);
  Object.assign(cmd, { mode: 0, hue, sat });
  await lamp.hs(hue, sat, transition);
}
async function applyScene(id, { transition = 4 } = {}) {
  if (id === "off") { if (state.on) await setPower(false); return; }
  const sc = SCENES.find(s => s.id === id);
  if (!sc) throw new HttpError(400, "No such scene");
  const level = sceneLevel(sc);
  // Off, or going darker: brightness first, so the new color never flashes at 100%
  const dimFirst = !state.on || levelToPct(state.level ?? 254) > level;
  if (dimFirst) await setBrightness(level, 0);
  if (sc.kelvin) await setKelvin(sc.kelvin, transition); else await setHueSat(sc.hue, sc.sat ?? 100, transition);
  if (!dimFirst) await setBrightness(level, 0);
  activeScene = sc.id;
}

// ---------- Optional: scenes built into Govee lamps, through Govee's cloud API ----------
const GOVEE = isObj(settings.govee) && settings.govee.sku && settings.govee.device ? { sku: settings.govee.sku, device: settings.govee.device } : null;
let goveeKey = process.env.GOVEE_API_KEY || null;
if (GOVEE && !goveeKey) { try { goveeKey = fs.readFileSync(path.join(DATA, "govee-key.txt"), "utf8").trim() || null; } catch {} }
let goveeScenes = [];
let goveeSceneOn = null;
async function goveeCall(ep, payload) {
  const r = await fetch(`https://openapi.api.govee.com/router/api/v1/${ep}`, {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { "Govee-API-Key": goveeKey, "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: String(Date.now()), payload: { ...GOVEE, ...payload } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.code && j.code !== 200)) throw new Error(`Govee ${ep} ${r.status} ${j.msg || j.message || ""}`.trim());
  return j;
}
async function loadGoveeScenes() {
  if (!GOVEE || !goveeKey) return;
  try {
    const j = await goveeCall("device/scenes", {});
    goveeScenes = (j.payload?.capabilities || []).flatMap(c => c.parameters?.options || []).filter(o => o?.name && o.value);
    log("Govee scenes loaded", { n: goveeScenes.length });
    broadcast();
  } catch (e) { log("could not load Govee scenes", { err: e.message }); setTimeout(loadGoveeScenes, 10 * 60_000); }
}

// ---------- Modes: light that keeps changing ----------
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, g) => a + (b - a) * g;
let effect = null; // { id, alive, startedAt, endsAt }
const STOPPED = new Error("stopped");
let musicFrame = null; // { level 0..1, beat, at }

async function glideHue(t, from, to, ms) { // the short way round the color wheel, in small steps
  const d = ((to - from + 540) % 360) - 180, steps = Math.max(1, Math.round(ms / 300));
  for (let i = 1; i <= steps && t.alive; i++) { await t.hs((from + (d * i) / steps + 360) % 360, 100, 3); await sleep(300); }
}
// Runs step(f) with f going 0..1 over t.minutes. A failed step is retried, 20 failures in a row give up.
async function overTime(t, every, step) {
  const total = t.minutes * 60_000, t0 = now();
  let fails = 0;
  while (t.alive) {
    const f = Math.min(1, (now() - t0) / total);
    try { await step(f); fails = 0; }
    catch (e) {
      if (e === STOPPED || ++fails > 20) throw e;
      log("a step failed, trying again", { id: t.id, err: e.message });
      await sleep(3000);
      continue;
    }
    if (f >= 1) { t.done = true; return; }
    await sleep(every);
  }
}
const EFFECTS = {
  party: { name: "Party", async run(t) {
    await t.bri(100);
    for (let hue = rand(0, 360); t.alive; hue = (hue + rand(90, 200)) % 360) { await t.hs(hue, 100, 0); await sleep(650); }
  } },
  friends: { name: "Friends over", async run(t) { // full brightness, warm white that drifts very slowly
    await t.ct(3100, 0);
    await t.bri(100);
    for (let k = 3100, dir = 1; t.alive;) { await sleep(8000); k += dir * 50; if (k >= 3400 || k <= 2900) dir = -dir; await t.ct(k, 40); }
  } },
  karaoke: { name: "Karaoke", async run(t) {
    const hues = [300, 260, 200, 330, 280, 190];
    await t.bri(100);
    await t.hs(hues[0], 100, 0);
    for (let i = 0; t.alive; i++) { await glideHue(t, hues[i % hues.length], hues[(i + 1) % hues.length], 3000); await sleep(2500); }
  } },
  // The page measures loudness and beats with the phone's microphone and posts them to /api/music. No audio leaves the phone.
  music: { name: "Follow music", async run(t) {
    let hue = rand(0, 360), lastPct = -1;
    await t.hs(hue, 100, 0);
    while (t.alive) {
      const f = musicFrame;
      if (!f || Date.now() - f.at > 2500) {
        if (Date.now() - (f?.at ?? t.realStart) > 60_000) { stopEffect("no sound for a minute", { restore: true }).catch(() => {}); return; }
        if (lastPct !== 20) { await t.bri(20); lastPct = 20; }
        await sleep(400);
        continue;
      }
      if (f.beat && f.at !== t.lastBeat) { t.lastBeat = f.at; hue = (hue + rand(60, 150)) % 360; await t.hs(hue, 100, 1); }
      const pct = Math.round(8 + Math.min(1, f.level) * 92);
      if (Math.abs(pct - lastPct) >= 4) { await t.bri(pct); lastPct = pct; }
      await sleep(120);
    }
  } },
  winddown: { name: "Wind down", timed: true, minutes: WINDDOWN_MINUTES, async run(t) { // see winddown.mjs
    const st = winddownStart({
      on: state.on, level: levelToPct(state.level ?? 254),
      mode: state.colorMode === 2 ? "ct" : state.colorMode === 0 ? "hs" : null,
      kelvin: miredToK(state.mireds), hue: ((state.hue ?? 0) / 254) * 360, sat: ((state.sat ?? 0) / 254) * 100,
    }, winddownEnd());
    const sent = {};
    await overTime(t, 1000, async f => {
      const tg = winddownTarget(st, f), first = sent.mode == null;
      // Brightness first: it also switches the lamp on, and some lamps ignore color while they are off
      if (tg.level !== sent.level) { await t.bri(tg.level); sent.level = tg.level; }
      if (tg.kelvin) { if (sent.mode !== "ct" || tg.kelvin !== sent.kelvin) { await t.ct(tg.kelvin, first ? 0 : 10); Object.assign(sent, { mode: "ct", kelvin: tg.kelvin }); } }
      else if (sent.mode !== "hs" || tg.hue !== sent.hue || tg.sat !== sent.sat) { await t.hs(tg.hue, tg.sat, first ? 0 : 10); Object.assign(sent, { mode: "hs", hue: tg.hue, sat: tg.sat }); }
    });
  } },
  sleepfade: { name: "Fade to off", timed: true, async run(t) {
    const from = Math.max(5, state.on ? levelToPct(state.level || 127) : 25);
    await t.bri(from);
    await t.hs(15, 100, 50);
    let red = false;
    await overTime(t, 5000, async f => {
      if (f >= 1) return t.power(false);
      await t.bri(Math.max(1, Math.round(Math.exp(lerp(Math.log(from), 0, f)))));
      if (f > 0.4 && !red) { await t.hs(0, 100, 50); red = true; }
    });
  } },
  autooff: { name: "Lights out", timed: true, minutes: 1, async run(t) { // touch the lamp during this minute and it stays on
    const from = Math.max(1, levelToPct(state.level ?? 254));
    let last = from;
    await overTime(t, 1000, async f => {
      const lv = Math.max(1, Math.round(Math.exp(lerp(Math.log(from), 0, f))));
      if (lv !== last) { await t.bri(lv); last = lv; }
      if (f >= 1) { await t.power(false); log("lights out: done"); }
    });
  } },
  sunrise: { name: "Sunrise", timed: true, async run(t) { // deep red -> amber -> warm white -> bright
    await t.bri(1);
    await t.hs(5, 100, 0);
    await overTime(t, 5000, async f => {
      await t.bri(Math.round(1 + f * 99));
      if (f < 0.35) await t.hs(5 + f / 0.35 * 25, 100, 50);
      else await t.ct(Math.round(2700 + ((f - 0.35) / 0.65) * 1300), 50);
    });
  } },
};

let fxLock = Promise.resolve();
const withFx = fn => { const p = fxLock.then(fn, fn); fxLock = p.catch(() => {}); return p; };
const isEffect = id => Object.hasOwn(EFFECTS, id);
async function restoreLight(b, transition = 0) {
  if (!b.on) return setPower(false);
  if (b.colorMode === 2 && b.mireds > 0) { await setBrightness(levelToPct(b.level || 254)); await setKelvin(miredToK(b.mireds), transition); }
  else { await setBrightness(levelToPct(b.level || 254)); await setHueSat(((b.hue ?? 0) / 254) * 360, ((b.sat ?? 0) / 254) * 100, transition); }
}
function stopEffect(reason, o) { return withFx(() => stopEffectNow(reason, o)); }
async function stopEffectNow(reason, { restore = false } = {}) {
  if (!effect) return;
  const e = effect;
  effect = null;
  e.alive = false;
  log("mode stopped", { id: e.id, reason });
  if (restore && e.before && online) {
    try { await restoreLight(e.before, 8); activeScene = e.scene ?? null; }
    catch (err) { log("could not bring back the earlier light", { err: err.message }); }
  }
  broadcast();
}
function startEffect(id, minutes, before) { return withFx(() => startEffectNow(id, minutes, before)); }
async function startEffectNow(id, minutes, before = { ...state }) {
  const def = EFFECTS[id];
  const carried = effect?.before; // mode after mode: stopping still goes back to the light before the first one
  const scene = effect ? effect.scene : activeScene;
  activeScene = null;
  await stopEffectNow("another mode");
  musicFrame = null;
  const t = { id, alive: true, startedAt: now(), realStart: Date.now(), minutes, before: carried ?? before, scene };
  const check = () => { if (!t.alive) throw STOPPED; };
  t.bri = async pct => { check(); await setBrightness(pct, 0); };
  t.hs = async (...a) => { check(); await setHueSat(...a); };
  t.ct = async (...a) => { check(); await setKelvin(...a); };
  t.power = async on => { check(); await setPower(on); };
  if (def.timed) t.endsAt = now() + minutes * 60_000;
  effect = t;
  log("mode started", { id, minutes });
  broadcast();
  Promise.resolve().then(() => def.run(t))
    .catch(err => { if (err !== STOPPED) log("mode broke off", { id, err: err.message }); })
    .finally(() => {
      if (effect === t) { effect = null; activeScene = id === WINDDOWN.id && t.done ? WINDDOWN.id : null; broadcast(); }
    });
}

// ---------- The evening fade ----------
// Evening times are counted in minutes after nightEnd, so 20:00, 23:30 and 00:40 compare directly
const nightRel = min => (min - hmToMin(config.nightEnd) + 1440) % 1440;
const relToHm = rel => { const m = (rel + hmToMin(config.nightEnd)) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const addDays = (date, n) => { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const eveningDate = () => { const { date, min } = nowParts(); return min >= hmToMin(config.nightEnd) ? date : addDays(date, -1); };

let calendarCache = { mtime: 0, items: [], err: null };
function calendarItems() {
  if (!CALENDAR) return [];
  try {
    const st = fs.statSync(CALENDAR);
    if (st.mtimeMs !== calendarCache.mtime || calendarCache.err) {
      const d = JSON.parse(fs.readFileSync(CALENDAR, "utf8")), items = Array.isArray(d) ? d : d?.items;
      calendarCache = { mtime: st.mtimeMs, items: Array.isArray(items) ? items : [], err: null };
    }
  } catch (e) {
    if (calendarCache.err !== e.message) log("cannot read the calendar file, using the set times", { err: e.message });
    calendarCache.err = e.message;
  }
  return calendarCache.items;
}
const calls = pick => calendarItems().filter(i => isObj(i) && (i.kind === undefined || i.kind === "event") && isHM(i.start) && pick(i)
  && MEETING.test(String(i.title || "")) && !["done", "dropped", "cancelled"].includes(i.status))
  .map(m => { const s = nightRel(hmToMin(m.start)); return { m, s, e: isHM(m.end) ? nightRel(hmToMin(m.end)) : s + 30 }; })
  .filter(x => x.e > x.s).sort((a, b) => a.s - b.s);
// "Tonight" runs until nightEnd, so a call at 00:30 belongs to the evening before its date
const callsTonight = date => calls(i => i.date === (i.start < config.nightEnd ? addDays(date, 1) : date));
const meetingLabel = m => `${m.start}${m.end ? "–" + m.end : ""} ${String(m.title).slice(0, 60)}`;

const bed = { date: null, pausedUntil: 0, skip: false, offSkip: false };
const presence = { state: "home", at: 0, before: null };
const TONIGHT = path.join(DATA, "tonight.json"); // so a restart does not forget "skip tonight" or that you are out
try { const t = JSON.parse(fs.readFileSync(TONIGHT, "utf8")); if (isObj(t.bed)) Object.assign(bed, t.bed); if (isObj(t.presence)) Object.assign(presence, t.presence); } catch {}
const saveTonight = () => { try { writeJsonAtomic(TONIGHT, { bed, presence }); } catch (e) { log("could not save tonight.json", { err: e.message }); } };
function bedPlan() {
  const date = eveningDate();
  if (bed.date !== date) Object.assign(bed, { date, pausedUntil: 0, skip: false, offSkip: false });
  const b = config.bedtime;
  if (!b.enabled) return null;
  const bedRel = nightRel(hmToMin(b.time)), base = Math.max(0, bedRel - b.minutes);
  let start = base, reason = null;
  // A call that covers the start moves it. A call later on interrupts the fade once it begins. Either way it starts over ten minutes after.
  const rel = nightRel(nowParts().min);
  for (const x of callsTonight(date)) if (x.s - 5 <= Math.max(start, rel) && x.e + 10 > start) { start = x.e + 10; reason = meetingLabel(x.m); }
  start = Math.min(start, 1400);
  return { date, start, end: Math.min(1439, Math.max(bedRel, start + 30)), delayed: start > base, reason };
}
function offPlan() {
  const ao = config.autoOff;
  bedPlan(); // rolls bed.date over to tonight
  if (!ao.enabled) return null;
  let at = nightRel(hmToMin(ao.time)), reason = null;
  for (const x of callsTonight(bed.date)) if (x.s - 5 <= at && x.e + 10 > at) { at = x.e + 10; reason = meetingLabel(x.m); }
  return { date: bed.date, at: Math.min(at, 1439), delayed: !!reason, reason };
}
const SOCIAL = new Set(["party", "karaoke", "friends", "music"]);
async function autoOffTick() {
  const plan = offPlan();
  if (!plan) return;
  const t = nightRel(nowParts().min), key = `${plan.date} autooff ${relToHm(plan.at)}`;
  // Decide once, within half an hour of the set time. Switch the lamp on again later and it stays on.
  if (t < plan.at || t >= plan.at + 30 || fired.has(key)) return;
  markFired(key);
  if (bed.offSkip) return log("lights out: skipped tonight");
  if (!online || !state.on) return log(online ? "lights out: already off" : "lights out: lamp offline");
  if (effect && SOCIAL.has(effect.id)) return log("lights out: not during " + EFFECTS[effect.id].name);
  await startEffect("autooff", 1, { ...state });
}
function offInfo() {
  const plan = offPlan();
  if (!plan) return { enabled: false };
  return { enabled: true, time: config.autoOff.time, at: relToHm(plan.at), delayed: plan.delayed, reason: plan.reason, skip: bed.offSkip, done: fired.has(`${plan.date} autooff ${relToHm(plan.at)}`) };
}
// After a sunrise the night is over, even if nightEnd is later
const nightOver = () => { const { date, min } = nowParts(); return min < hmToMin(config.nightEnd) && fired.has(`${date} wake`); };
const nowTarget = () => { const plan = bedPlan(); return plan && !bed.skip && !nightOver() ? rampTarget(plan, nightRel(nowParts().min)) : null; };

// Move towards the target. It only ever gets darker and warmer, in small steps, so nothing jumps.
let rampBusy = false;
async function applyTarget(tg, { force = false } = {}) {
  activeScene = null;
  const cur = levelToPct(state.level ?? 254);
  if (force) await setBrightness(tg.level, 0); // brightness first: it also switches the lamp on
  if (tg.kelvin) {
    if (force) await setKelvin(tg.kelvin, 0);
    else if (state.colorMode === 2) {
      const curK = miredToK(state.mireds) || 4000;
      if (curK > tg.kelvin + 25) await setKelvin(Math.max(tg.kelvin, curK - 100), 10);
    }
  } else {
    const curH = Math.round((state.hue ?? 0) / 254 * 360), curS = Math.round((state.sat ?? 0) / 254 * 100), d = ((tg.hue - curH + 540) % 360) - 180;
    if (force || state.colorMode !== 0 || Math.abs(d) > 30) await setHueSat(tg.hue, tg.sat, force ? 0 : 10);
    else if (Math.abs(d) >= 2 || Math.abs(curS - tg.sat) >= 3) await setHueSat(curH + clamp(d, -3, 3), tg.sat, 10);
  }
  if (!force && cur > tg.level) await setBrightness(Math.max(tg.level, cur - 3), 0);
}
async function bedTick() {
  if (rampBusy || !online || !state.on || effect || goveeSceneOn || bed.skip || now() < bed.pausedUntil) return;
  const plan = bedPlan(), tg = nowTarget();
  if (!tg) return;
  rampBusy = true;
  try {
    const span = `${relToHm(plan.start)}-${relToHm(plan.end)}`;
    if (!fired.has(`${bed.date} bed start ${span}`)) { markFired(`${bed.date} bed start ${span}`); log("evening fade started", { span }); }
    if (tg.f >= 1 && !fired.has(`${bed.date} bed end ${span}`)) { markFired(`${bed.date} bed end ${span}`); log("evening fade reached red"); }
    await applyTarget(tg);
  } catch (e) { log("a step of the evening fade failed", { err: e.message }); }
  finally { rampBusy = false; if (!DEMO) setTimeout(() => refreshState().catch(() => {}), 700); }
}
function bedManual(src) { // you moved the lamp yourself: the fade steps aside for an hour
  if (!nowTarget() || now() < bed.pausedUntil) return;
  bed.pausedUntil = now() + 60 * 60_000;
  saveTonight();
  log("evening fade paused for an hour", { src });
  broadcast();
}
function bedInfo() {
  const plan = bedPlan();
  if (!plan) return { enabled: false };
  const tg = nowTarget();
  return {
    enabled: true, start: relToHm(plan.start), end: relToHm(plan.end), delayed: plan.delayed, reason: plan.reason,
    active: !!tg, pct: tg ? Math.round(tg.f * 100) : 0, stage: tg ? stageOf(tg.f) : null,
    target: tg ? { level: tg.level, kelvin: tg.kelvin ?? null, hue: tg.hue ?? null, sat: tg.sat ?? null } : null,
    pausedUntil: bed.pausedUntil > now() ? bed.pausedUntil : null, pausedHm: bed.pausedUntil > now() ? nowParts(bed.pausedUntil).hm : null, skip: bed.skip, calendar: !CALENDAR ? "none" : calendarCache.err ? "error" : "ok",
  };
}
function onExternalPowerOn() {
  syncCmd();
  const tg = config.autoNightOnPowerOn ? nowTarget() : null;
  if (!tg) return;
  bed.pausedUntil = 0;
  log("switched on during the evening, going straight to the evening light", { level: tg.level });
  (async () => { // a lamp that just got its power back often misses the first command
    for (let i = 1; ; i++) {
      try { return await applyTarget(tg, { force: true }); }
      catch (e) { log("could not set the evening light", { try: i, err: e.message }); if (i === 4) return; await new Promise(r => setTimeout(r, 1500)); }
    }
  })();
}

// ---------- Every 15 seconds ----------
let fired = new Set(); // things that happen once a day and already did
try { const f = JSON.parse(fs.readFileSync(FIRED, "utf8")); if (Array.isArray(f)) fired = new Set(f.map(String)); } catch {}
const markFired = key => {
  fired.add(key);
  const keep = addDays(nowParts().date, -3);
  fired = new Set([...fired].filter(k => k.slice(0, 10) >= keep));
  try { writeJsonAtomic(FIRED, [...fired]); } catch {}
};
async function tick() {
  const { date, min } = nowParts();
  if (!DEMO) { try { writeJsonAtomic(HEARTBEAT, { at: new Date().toISOString(), online, on: state.on }); } catch {} }
  if (online && state.on && !effect) {
    for (const { m } of calls(i => i.date === date)) { // five minutes before a call: bright
      const s = hmToMin(m.start), key = `${date} meet ${m.start} ${m.id ?? m.title}`;
      if (min >= s - 5 && min < s && !fired.has(key)) { markFired(key); log("a call is coming up, going bright", { at: m.start }); await applyScene("bright", { transition: 0 }); }
    }
  }
  await bedTick();
  await autoOffTick();
  const w = config.wake;
  if (w.enabled && online && presence.state !== "away") { // if the exact minute was missed (restart, lamp offline), start late and still finish on time
    const left = (hmToMin(w.time) - min + 1440) % 1440, key = `${min + left >= 1440 ? addDays(date, 1) : date} wake`; // counted on the day you wake up
    if (left > 0 && left <= w.minutes && !fired.has(key)) { markFired(key); await startEffect("sunrise", left); }
  }
  if (DEMO && clock.speed > 1) broadcast();
}
(async function loop() {
  for (;;) {
    await new Promise(r => { const timer = setTimeout(r, Math.max(30, 15_000 / clock.speed)); wakeLoop = () => { clearTimeout(timer); r(); }; });
    await tick().catch(e => log("tick failed", { err: e.message }));
  }
})();

// ---------- HTTP ----------
const readBody = req => new Promise((resolve, reject) => {
  let s = "";
  req.on("data", c => { s += c; if (s.length > 20000) { reject(new HttpError(413, "Too large")); req.destroy(); } });
  req.on("end", () => {
    let v;
    try { v = s ? JSON.parse(s) : {}; } catch { return reject(new HttpError(400, "Not valid JSON")); }
    isObj(v) ? resolve(v) : reject(new HttpError(400, "Send a JSON object"));
  });
});
const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(obj)); };
const requireOnline = () => { if (!online || !lamp) throw new HttpError(503, "The lamp is offline. Is the wall switch on?", "offline"); };
const STATIC = { "/": "index.html", "/index.html": "index.html", "/manifest.json": "manifest.json", "/icon.svg": "icon.svg", "/app.js": "app.js" };
const MIME = { ".html": "text/html; charset=utf-8", ".json": "application/manifest+json", ".svg": "image/svg+xml", ".js": "text/javascript; charset=utf-8" };

const POST = {
  "/api/power": async body => {
    requireOnline(); await stopEffect("by hand");
    const want = body.on === undefined ? !state.on : !!body.on;
    const tg = want && !state.on && config.autoNightOnPowerOn ? nowTarget() : null;
    if (tg) { bed.pausedUntil = 0; await applyTarget(tg, { force: true }); } else await setPower(want);
  },
  "/api/brightness": async body => { const v = num(body.pct, 1, 100, "pct"); await byHand(); await setBrightness(v, 0); rememberSceneLevel(Math.round(v)); },
  "/api/kelvin": async body => { const v = num(body.kelvin, CT_MIN_K, CT_MAX_K, "kelvin"); await byHand(); activeScene = null; await setKelvin(v, 0); },
  "/api/color": async body => { const h = num(body.hue, 0, 360, "hue"), sa = num(body.sat ?? 100, 0, 100, "sat"); await byHand(); activeScene = null; await setHueSat(h, sa); },
  "/api/scene": async body => {
    const id = String(body.id || "");
    if (id !== "off" && !SCENES.some(x => x.id === id)) throw new HttpError(400, "No such scene");
    await byHand(); await applyScene(id);
  },
  "/api/effect": async body => {
    const id = String(body.id || "");
    if (!isEffect(id)) throw new HttpError(400, "No such mode");
    const def = EFFECTS[id], minutes = def.timed ? num(body.minutes ?? def.minutes ?? config.fadeMinutes, 1, 120, "minutes") : undefined;
    requireOnline();
    const before = { ...state };
    bedManual("a mode");
    if (!state.on && !def.timed) await setPower(true);
    await startEffect(id, minutes, before);
  },
  "/api/effect/stop": async () => { await stopEffect("by hand", { restore: true }); },
  "/api/presence": async body => { // called by a phone automation when you leave or arrive
    const st = String(body.state || "");
    if (st !== "away" && st !== "home") throw new HttpError(400, "state must be away or home");
    requireOnline();
    if (st === "away") {
      if (presence.state !== "away") presence.before = { ...state, scene: currentScene() }; // leaving twice keeps the first one
      Object.assign(presence, { state: "away", at: now() });
      await stopEffect("left home");
      if (state.on) await setPower(false);
      log("left home, lamp off");
    } else {
      const b = presence.state === "away" ? presence.before : null;
      Object.assign(presence, { state: "home", at: now(), before: null });
      if (state.on) log("back home, lamp already on");
      else {
        const tg = config.autoNightOnPowerOn ? nowTarget() : null;
        if (tg) { bed.pausedUntil = 0; await applyTarget(tg, { force: true }); }
        else if (b?.on) { await restoreLight(b); activeScene = b.scene ?? null; }
        else await applyScene("warm", { transition: 0 });
        log("back home, lamp on");
      }
    }
    saveTonight();
    broadcast();
  },
  "/api/scene-level": async body => {
    const id = String(body.id || "");
    if (id !== WINDDOWN.id && !SCENES.some(x => x.id === id)) throw new HttpError(400, "No such scene");
    if (!body.reset) throw new HttpError(400, "Send reset: true");
    const { [id]: _, ...rest } = config.sceneLevels;
    config.sceneLevels = rest;
    clearTimeout(saveLevelsTimer);
    saveConfig(); broadcast();
    return { config: publicConfig() };
  },
  "/api/govee/scene": async body => {
    const sc = goveeScenes.find(x => x.name === String(body.name || ""));
    if (!sc) throw new HttpError(400, "No such scene");
    await byHand(); activeScene = null;
    if (!state.on) await setPower(true);
    mark();
    await goveeCall("device/control", { capability: { type: "devices.capabilities.dynamic_scene", instance: "lightScene", value: sc.value } });
    goveeSceneOn = sc.name;
  },
  "/api/bed": async body => {
    const a = String(body.action || "");
    if (a === "pause") { if (!nowTarget()) throw new HttpError(409, "The fade has not started yet"); bed.pausedUntil = now() + 60 * 60_000; }
    else if (a === "resume") { bed.pausedUntil = 0; bed.skip = false; }
    else if (a === "skip") { bedPlan(); bed.skip = true; }
    else if (a === "skipoff" || a === "unskipoff") { bedPlan(); bed.offSkip = a === "skipoff"; }
    else throw new HttpError(400, "action must be pause, resume, skip, skipoff or unskipoff");
    saveTonight();
    log("evening: " + a);
    broadcast();
    if (a === "resume") bedTick().catch(() => {});
    return { bed: bedInfo(), autoOff: offInfo() };
  },
  "/api/music": async body => {
    if (effect?.id !== "music") throw new HttpError(409, "Follow music is not on");
    musicFrame = { level: num(body.level, 0, 1, "level"), beat: !!body.beat, at: Date.now() };
    return {};
  },
  "/api/config": async body => {
    const merged = { ...config, ...validateConfig(body) };
    writeJsonAtomic(CONFIG, merged);
    config = merged;
    log("evening settings changed"); broadcast();
    return { config: publicConfig() };
  },
};
if (DEMO) {
  // Set the clock and how fast it runs. {at:"19:25", speed:360} plays an evening in about half a minute.
  POST["/api/demo"] = async body => {
    const speed = body.speed === undefined ? clock.speed : num(body.speed, 1, 1000, "speed");
    if (body.at !== undefined) {
      if (!isHM(body.at)) throw new HttpError(400, "at must look like HH:MM");
      await stopEffect("demo clock moved");
      setSpeed(1);
      clock.sim += (hmToMin(body.at) - nowParts().min) * 60_000 - (now() % 60_000);
      fired.clear(); Object.assign(bed, { date: null, pausedUntil: 0, skip: false, offSkip: false });
      if (body.bright !== false) await applyScene("bright", { transition: 0 });
      await refreshState();
    }
    setSpeed(speed); broadcast();
    return { state: publicState() };
  };
  // Stand in for the outside world: a voice assistant, the wall switch, a lamp that does not answer
  POST["/api/demo/lamp"] = async body => {
    if (isObj(body.outside)) lamp.outside(body.outside);
    if (body.plug !== undefined) lamp.plug(!!body.plug);
    if (body.fail !== undefined) lamp.fail(num(body.fail, 0, 1000, "fail"));
    return {};
  };
}
async function byHand() { requireOnline(); await stopEffect("by hand"); bedManual("by hand"); }

const server = http.createServer(async (req, res) => {
  let pathname = "?";
  try {
    try { pathname = new URL(req.url, "http://x").pathname; } catch { throw new HttpError(400, "Bad address"); }
    if (!hostOk(req.headers.host)) throw new HttpError(403, `This name is not allowed. Add it to "hosts" in settings.json`);
    if (req.method === "GET" && Object.hasOwn(STATIC, pathname)) {
      const f = path.join(ROOT, "public", STATIC[pathname]);
      res.writeHead(200, { "content-type": MIME[path.extname(f)], "cache-control": "no-cache" });
      return fs.createReadStream(f).pipe(res);
    }
    if (req.method === "GET" && pathname === "/api/state") return send(res, 200, { state: publicState(), config: publicConfig() });
    if (req.method === "GET" && pathname === "/api/govee/scenes") return send(res, 200, { scenes: goveeScenes.map(x => x.name) });
    if (req.method === "GET" && pathname === "/api/health") return send(res, online ? 200 : 503, { online, lastSeen });
    if (req.method === "GET" && pathname === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(snapshot());
      sseClients.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 25000);
      req.on("close", () => { clearInterval(ping); sseClients.delete(res); });
      return;
    }
    if (req.method !== "POST" || !Object.hasOwn(POST, pathname)) throw new HttpError(404, "Nothing here");
    // Other websites cannot send this content type without a preflight, and there is no CORS header to let them
    if (!String(req.headers["content-type"] || "").startsWith("application/json")) throw new HttpError(415, "Send application/json");
    const extra = await POST[pathname](await readBody(req));
    if (!extra) setTimeout(() => refreshState().catch(() => {}), DEMO ? 20 : 700);
    return send(res, 200, { ok: true, ...extra });
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) log("request failed", { path: pathname, err: e.message });
    return send(res, known ? e.code : 500, known ? { error: e.message, key: e.key } : { error: "The lamp did not answer. Try again in a moment.", key: "noanswer" });
  }
});

server.on("error", e => { console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is taken. Try PORT=8796` : e.message); process.exit(1); });
server.listen(PORT, HOST, () => log(`open http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${server.address().port}`));
startLamp().catch(e => {
  problem = e.code === "ERR_MODULE_NOT_FOUND" ? "install" : e.code === "UNPAIRED" ? "unpaired" : null;
  log(problem === "install" ? "Packages are missing. Run: npm install   (or try it without a lamp: npm run demo)" : "lamp did not start: " + e.message);
  broadcast();
});
loadGoveeScenes();

const shutdown = async () => { try { await lamp?.close(); } catch {} process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("unhandledRejection", e => log("unhandled rejection", { err: String(e?.message || e) }));
process.on("uncaughtException", e => log("uncaught exception", { err: String(e?.message || e) }));
