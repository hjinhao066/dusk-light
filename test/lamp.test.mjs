import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { boot, wait } from "./helper.mjs";
import { winddownStart, winddownTarget, WINDDOWN_MINUTES, FINAL } from "../winddown.mjs";

test("wind down curve: never brighter, never cooler, at most 1% a second, ends deep red", () => {
  const starts = [
    { on: true, level: 100, mode: "ct", kelvin: 5000 }, { on: true, level: 65, mode: "ct", kelvin: 2700 }, { on: true, level: 8, mode: "ct", kelvin: 2700 },
    { on: true, level: 100, mode: "hs", hue: 280, sat: 100 }, { on: true, level: 20, mode: "hs", hue: 0, sat: 100 }, { on: false, level: 100 },
  ];
  for (const s of starts) for (const end of [1, 10, 25]) {
    const st = winddownStart(s, end), n = WINDDOWN_MINUTES * 60;
    let p = null;
    for (let i = 0; i <= n; i++) {
      const x = winddownTarget(st, i / n);
      if (p) { assert.ok(x.level <= p.level); assert.ok(p.level - x.level <= 1); if (x.kelvin && p.kelvin) assert.ok(x.kelvin <= p.kelvin); if (x.hue != null) assert.ok(x.hue <= 30); }
      p = x;
    }
    assert.deepEqual([p.hue, p.sat, p.level], [0, 100, Math.min(end, s.on ? s.level : 20)]);
  }
  assert.equal(FINAL.level, 10);
});

test("lamp and page API", { concurrency: true }, async t => {
  const sub = (name, fn) => t.test(name, { timeout: 60000 }, fn);
  await Promise.all([
    sub("scenes remember the brightness you drag to, also after a restart; bright does not", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      await a.post("/api/scene", { id: "movie" }); await a.until(s => s.scene === "movie" && s.brightness === 5, "movie 5%");
      await a.post("/api/brightness", { pct: 12 });
      await a.post("/api/scene", { id: "bright" }); await a.until(s => s.scene === "bright", "bright");
      await a.post("/api/brightness", { pct: 40 });
      await a.post("/api/scene", { id: "movie" }); await a.until(s => s.scene === "movie" && s.brightness === 12, "movie 12%");
      await a.post("/api/scene", { id: "bright" }); await a.until(s => s.brightness === 100, "bright is always 100%");
      await wait(2300); await a.stop();
      const b = await boot(t, { data: a.dir });
      const { config } = await b.get();
      assert.equal(config.scenes.find(s => s.id === "movie").level, 12);
      await b.post("/api/scene-level", { id: "movie", reset: true });
      assert.equal((await b.get()).config.scenes.find(s => s.id === "movie").level, 5);
    }),
    sub("stopping a mode brings the earlier light back, also after switching between modes", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      await a.post("/api/scene", { id: "warm" }); await a.until(s => s.scene === "warm", "warm");
      await a.post("/api/effect", { id: "party" }); await a.until(s => s.effect?.id === "party" && s.mode === "hs", "party");
      await a.post("/api/effect", { id: "karaoke" }); await a.until(s => s.effect?.id === "karaoke", "karaoke");
      await a.post("/api/effect/stop");
      const s = await a.until(s => !s.effect && s.mode === "ct" && s.brightness === 65, "warm again");
      assert.equal(s.kelvin, 2700); assert.equal(s.scene, "warm");
    }),
    sub("ten taps at once leave exactly one mode running", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      await Promise.all(["party", "karaoke", "friends", "party", "winddown", "karaoke", "party", "friends", "karaoke", "party"].map(id => a.post("/api/effect", { id })));
      const s = await a.state(); assert.ok(s.effect);
      const started = (a.log().match(/mode started/g) || []).length, stopped = (a.log().match(/mode stopped/g) || []).length;
      assert.equal(started - stopped, 1);
    }),
    sub("wind down survives a lamp that misses a few commands", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00", speed: 120 });
      await a.post("/api/effect", { id: "winddown" });
      await wait(400); await a.post("/api/demo/lamp", { fail: 5 });
      const s = await a.until(s => !s.effect && s.mode === "hs", "finished", 30000);
      assert.equal(s.brightness, 10); assert.equal(s.on, true); assert.equal(s.scene, "winddown");
      assert.match(a.log(), /a step failed, trying again/);
    }),
    sub("fade to off ends with the lamp off", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00", speed: 300 });
      await a.post("/api/effect", { id: "sleepfade", minutes: 10 });
      await a.until(s => s.on === false && !s.effect, "off", 20000);
    }),
    sub("a lamp that does not answer gives a clear error, not a hang", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      await a.post("/api/demo/lamp", { fail: 1 });
      const r = await a.post("/api/brightness", { pct: 50 });
      assert.equal(r.status, 500); assert.equal(r.key, "noanswer");
      assert.equal((await a.post("/api/brightness", { pct: 50 })).status, 200);
    }),
    sub("leaving switches off, arriving brings the light back; leaving twice keeps the first", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      await a.post("/api/scene", { id: "warm" }); await a.until(s => s.scene === "warm", "warm");
      await a.post("/api/presence", { state: "away" }); await a.until(s => s.on === false, "off");
      await a.post("/api/presence", { state: "away" });
      await a.post("/api/presence", { state: "home" });
      const s = await a.until(s => s.on && s.brightness === 65, "warm again");
      assert.equal(s.kelvin, 2700);
    }),
    sub("bad input is refused and changes nothing", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      const before = (await a.get()).config;
      const bad = [
        ["/api/brightness", { pct: 0 }], ["/api/brightness", { pct: "abc" }], ["/api/brightness", {}], ["/api/brightness", { pct: null }], ["/api/kelvin", { kelvin: 99999 }],
        ["/api/scene", { id: "constructor" }], ["/api/effect", { id: "__proto__" }], ["/api/effect", { id: "winddown", minutes: -1 }], ["/api/presence", { state: "x" }],
        ["/api/config", { bedtime: { time: "25:00" } }], ["/api/config", { bedtime: null }], ["/api/config", { wake: { enabled: true, time: "7:30" } }], ["/api/config", { nightEnd: 6 }],
        ["/api/bed", { action: "nope" }], ["/api/brightness", "[1]"], ["/api/brightness", "{"], ["/api/nothing", {}], ["/api/constructor", {}],
      ];
      for (const [url, body] of bad) { const r = await a.post(url, body); assert.ok(r.status >= 400 && r.status < 500, `${url} ${JSON.stringify(body)} -> ${r.status}`); }
      assert.equal((await a.post("/api/power", "on=1", { "content-type": "text/plain" })).status, 415, "a form on another website cannot switch the lamp");
      assert.deepEqual((await a.get()).config, before);
    }),
    sub("paths outside the page folder are not served", async t => {
      const a = await boot(t), port = new URL(a.base).port;
      for (const p of ["/../server.mjs", "/%2e%2e/server.mjs", "/settings.json", "/data/config.json", "//x/y", "/toString"]) {
        const code = await new Promise((ok, bad) => http.get({ host: "127.0.0.1", port, path: p }, r => { r.resume(); ok(r.statusCode); }).on("error", bad));
        assert.ok(code >= 400, `${p} -> ${code}`);
      }
    }),
    sub("a website cannot point its own name at the lamp", async t => {
      const a = await boot(t, { settings: { hosts: ["light.example.net"] } }), port = new URL(a.base).port;
      const code = host => new Promise((ok, bad) => http.get({ host: "127.0.0.1", port, path: "/api/state", headers: { host } }, r => { r.resume(); ok(r.statusCode); }).on("error", bad));
      for (const h of ["evil.example", "127.0.0.1.evil.example", "local.evil.example:8795", "evil-ts.net"]) assert.equal(await code(h), 403, h);
      for (const h of ["127.0.0.1:1", "192.0.2.7:8795", "[::1]:8795", "my-pc:8795", "my-pc.local", "box.tail1.ts.net", "light.example.net", "localhost"]) assert.equal(await code(h), 200, h);
    }),
    sub("an unreadable config is set aside and the lamp still works", async t => {
      const dir = fs.mkdtempSync("/tmp/dusk-bad-");
      fs.writeFileSync(path.join(dir, "config.json"), "{oops"); fs.writeFileSync(path.join(dir, "fired.json"), "42");
      const a = await boot(t, { data: dir });
      assert.equal((await a.get()).config.bedtime.time, "22:30");
      assert.ok(fs.readdirSync(dir).some(f => f.startsWith("config.json.bad-")));
    }),
    sub("music mode follows level frames and refuses them when it is off", async t => {
      const a = await boot(t);
      await a.post("/api/demo", { at: "12:00" });
      assert.equal((await a.post("/api/music", { level: 1 })).status, 409);
      await a.post("/api/effect", { id: "music" });
      for (let i = 0; i < 6; i++) { await a.post("/api/music", { level: 1, beat: i % 2 === 0 }); await wait(80); }
      await a.until(s => s.brightness === 100, "loud = bright");
    }),
  ]);
});
