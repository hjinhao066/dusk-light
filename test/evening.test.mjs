import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { boot, wait } from "./helper.mjs";
import { rampTarget } from "../evening.mjs";
const it = (name, fn) => test(name, { concurrency: true, timeout: 60000 }, fn);

test("curve: darker and warmer all the way (red restarts at 20%, which looks darker than white at 18%)", () => {
  const plan = { start: 100, end: 280 };
  assert.equal(rampTarget(plan, 99), null);
  assert.deepEqual(rampTarget(plan, 100), { f: 0, level: 100, kelvin: 4000 });
  assert.deepEqual(rampTarget(plan, 160), { f: 1 / 3, level: 30, kelvin: 2700 });
  assert.equal(rampTarget(plan, 220).hue, 0);
  assert.deepEqual(rampTarget(plan, 5000), { f: 1, level: 10, hue: 0, sat: 100 });
  let last = 101, k = 9999;
  for (let r = 100; r < 300; r++) { const x = rampTarget(plan, r); assert.ok(x.level <= last || (r === 220 && x.level === 20), `minute ${r}`); last = x.level; if (x.kelvin) { assert.ok(x.kelvin <= k); k = x.kelvin; } }
});

test("evening", { concurrency: true }, async t => {
  const sub = (name, fn) => t.test(name, { timeout: 60000 }, fn);
  await Promise.all([
    sub("a whole evening goes from bright to red 10%", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "19:29", speed: 720 });
      let last = 101;
      const s = await a.until(s => { assert.ok(s.brightness <= last, `went up ${last} -> ${s.brightness}`); last = s.brightness; return s.bed.pct >= 100 && s.brightness === 10; }, "red 10%", 40000);
      assert.equal(s.mode, "hs"); assert.equal(s.hue, 0);
    }),
    sub("before the fade starts nothing moves", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "15:00", speed: 600 });
      await wait(1500);
      const s = await a.state();
      assert.equal(s.brightness, 100); assert.equal(s.kelvin, 5000); assert.equal(s.bed.active, false);
    }),
    sub("moving the lamp by hand pauses the fade for an hour, resume picks it up", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "21:00" });
      await a.post("/api/brightness", { pct: 80 });
      const s = await a.until(s => s.brightness === 80 && s.bed.pausedUntil, "paused at 80%");
      assert.ok(Math.abs(s.bed.pausedUntil - s.now - 3600e3) < 5000);
      await a.post("/api/demo", { speed: 600 }); await wait(1000);
      assert.equal((await a.state()).brightness, 80, "still paused");
      await a.post("/api/bed", { action: "resume" });
      await a.until(s => s.brightness < 40, "fading again");
    }),
    sub("a change made elsewhere pauses the fade too", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "20:30" });
      await wait(3400); // past the settle window after our own command
      await a.post("/api/demo/lamp", { outside: { level: 200, colorMode: 2, mireds: 250 } });
      await a.until(s => s.bed.pausedUntil, "paused");
    }),
    sub("switching on during the evening gives the evening light, not full white", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "22:45" });
      await a.post("/api/power", { on: false }); await a.until(s => s.on === false, "off");
      await a.post("/api/power", { on: true });
      const s = await a.until(s => s.on && s.mode === "hs", "on, red");
      assert.equal(s.brightness, 10); assert.equal(s.hue, 0);
    }),
    sub("the wall switch does the same", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "22:45" });
      await a.post("/api/demo/lamp", { plug: false }); await a.until(s => !s.online, "offline");
      assert.equal((await a.post("/api/power", { on: true })).status, 503);
      await wait(5200); // past the window that means "that was us"
      await a.post("/api/demo/lamp", { outside: { on: true, level: 254, colorMode: 2, mireds: 200 }, fail: 2 }); // power is back at full white, and it misses two commands
      await a.post("/api/demo/lamp", { plug: true });
      await a.until(s => s.online && s.brightness === 10 && s.mode === "hs", "red 10%");
    }),
    sub("skip tonight holds, and is gone tomorrow", async t => {
      const a = await boot(t);
      await a.post("/api/config", { bedtime: { enabled: true, time: "03:00", minutes: 60 }, nightEnd: "04:00" });
      await a.post("/api/demo", { at: "01:45" });
      await a.post("/api/bed", { action: "skip" });
      await a.post("/api/demo", { speed: 1000 });
      const s = await a.until(s => s.demo.hm >= "03:10", "after bedtime");
      assert.equal(s.brightness, 100); assert.equal(s.bed.skip, true);
      await a.until(s => s.demo.hm > "04:00" && !s.bed.skip, "next day, no longer skipped");
    }),
    sub("a call in the evening moves the fade and brightens the room", async t => {
      const dir = fs.mkdtempSync("/tmp/dusk-cal-"), cal = path.join(dir, "cal.json");
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
      const day = n => new Date(Date.parse(today + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
      const every = (start, end) => fs.writeFileSync(cal, JSON.stringify({ items: [-2, -1, 0, 1, 2].map(n => ({ id: n, date: day(n), start, end, title: "Zoom with Sam" })) }));
      every("19:00", "20:00");
      const a = await boot(t, { settings: { calendarFile: cal } });
      await a.post("/api/demo", { at: "18:00" });
      let s = await a.state();
      assert.equal(s.bed.start, "20:10", "a call over the start moves the fade"); assert.equal(s.bed.delayed, true); assert.equal(s.bed.end, "22:30");
      every("22:00", "22:30"); fs.utimesSync(cal, new Date(), new Date(Date.now() + 2000));
      await a.post("/api/demo", { at: "20:30" });
      s = await a.state();
      assert.equal(s.bed.start, "19:30", "a later call does not cancel the evening before it"); assert.equal(s.bed.active, true);
      await a.post("/api/demo", { at: "21:50", speed: 60 });
      await a.until(s => s.demo.hm >= "21:57" && s.brightness === 100 && s.kelvin === 5000, "bright for the call");
      s = await a.state(); assert.equal(s.bed.start, "22:40"); assert.equal(s.bed.end, "23:10");
      await a.post("/api/demo", { speed: 1 });
      fs.writeFileSync(cal, "{broken"); fs.utimesSync(cal, new Date(), new Date(Date.now() + 5000));
      assert.equal((await a.until(s => s.bed.calendar === "error", "calendar error")).bed.enabled, true, "a broken calendar must not stop the fade");
    }),
    sub("lights out fades and switches off once, touching the lamp cancels", async t => {
      const a = await boot(t);
      await a.post("/api/config", { autoOff: { enabled: true, time: "21:00" }, bedtime: { enabled: false, time: "22:30" } });
      await a.post("/api/demo", { at: "20:59", speed: 60 });
      await a.until(s => s.effect?.id === "autooff", "fading out");
      await a.post("/api/brightness", { pct: 50 });
      await wait(2500);
      const s = await a.state();
      assert.equal(s.on, true); assert.equal(s.brightness, 50);
      await a.post("/api/demo", { at: "20:59", speed: 60 });
      await a.until(s => s.on === false, "off");
      await a.post("/api/power", { on: true }); await wait(800);
      assert.equal((await a.state()).on, true, "on again afterwards stays on");
    }),
    sub("a call after midnight belongs to the night before its date", async t => {
      const dir = fs.mkdtempSync("/tmp/dusk-cal-"), cal = path.join(dir, "cal.json"), put = date => { fs.writeFileSync(cal, JSON.stringify([{ id: 1, date, start: "00:30", end: "01:00", title: "Zoom" }])); fs.utimesSync(cal, new Date(), new Date(Date.now() + 1e4 * Math.random())); };
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()), next = new Date(Date.parse(today + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
      const a = await boot(t, { settings: { calendarFile: cal } });
      await a.post("/api/config", { autoOff: { enabled: true, time: "00:30" } });
      put(today); await a.post("/api/demo", { at: "21:00" }); assert.equal((await a.state()).autoOff.at, "00:30", "that one was last night");
      put(next); await wait(20); assert.equal((await a.state()).autoOff.at, "01:10");
    }),
    sub("after an early sunrise the light stays bright", async t => {
      const a = await boot(t);
      await a.post("/api/config", { wake: { enabled: true, time: "05:00", minutes: 5 } });
      await a.post("/api/demo", { at: "04:53", speed: 200 });
      await a.until(s => !s.effect && s.brightness === 100, "full light"); await wait(1500);
      const s = await a.state(); assert.ok(s.demo.hm < "06:00", s.demo.hm); assert.equal(s.brightness, 100); assert.equal(s.mode, "ct");
    }),
    sub("a sunrise across midnight runs once", async t => {
      const a = await boot(t);
      await a.post("/api/config", { bedtime: { enabled: false, time: "22:00" }, wake: { enabled: true, time: "00:05", minutes: 10 } });
      await a.post("/api/demo", { at: "23:53", speed: 200 });
      await a.until(s => !s.effect && s.brightness === 100 && s.demo.hm < "12:00" && s.demo.hm >= "00:05", "full light");
      await wait(500); assert.equal((a.log().match(/mode started/g) || []).length, 1);
    }),
    sub("no sunrise while you are away", async t => {
      const a = await boot(t);
      await a.post("/api/config", { wake: { enabled: true, time: "07:30", minutes: 20 } });
      await a.post("/api/demo", { at: "07:05" }); await a.post("/api/presence", { state: "away" });
      await a.post("/api/demo", { speed: 300 }); await a.until(s => s.demo.hm >= "07:20", "07:20");
      const s = await a.state(); assert.equal(s.on, false); assert.equal(s.effect, null);
    }),
    sub("a restart remembers skip tonight and that you are out", async t => {
      const a = await boot(t);
      await a.post("/api/scene", { id: "warm" }); await a.until(s => s.on && s.brightness === 65, "warm");
      await a.post("/api/bed", { action: "skip" }); await a.post("/api/presence", { state: "away" }); await a.stop();
      const b = await boot(t, { data: a.dir }), s = await b.state();
      assert.equal(s.bed.skip, true); assert.equal(s.presence.state, "away");
      await b.post("/api/presence", { state: "home" }); await b.until(s => s.on && s.brightness === 65, "the light from before");
    }),
    sub("sunrise switches the lamp on at the set time", async t => {
      const a = await boot(t);
      await a.post("/api/config", { wake: { enabled: true, time: "07:30", minutes: 20 } });
      await a.post("/api/demo", { at: "07:15", bright: false, speed: 240 }); // five minutes late, as after a restart
      await a.until(s => s.effect?.id === "sunrise", "sunrise");
      const s = await a.until(s => !s.effect && s.brightness === 100, "full light", 20000);
      assert.equal(s.kelvin, 4000); assert.ok(s.demo.hm >= "07:30" && s.demo.hm <= "07:36", s.demo.hm);
    }),
  ]);
});
