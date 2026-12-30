import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const wait = ms => new Promise(r => setTimeout(r, ms));

// One demo server per test, on its own port, clock and data folder, so tests can all run at once
export async function boot(t, { settings, data, env = {} } = {}) {
  const dir = data || fs.mkdtempSync(path.join(os.tmpdir(), "dusk-test-"));
  if (settings) fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify(settings));
  const p = spawn(process.execPath, ["server.mjs", "--demo"], { cwd: ROOT, env: { ...process.env, PORT: "0", DUSK_TZ: "America/New_York", DUSK_DATA: dir, ...(settings ? { DUSK_SETTINGS: path.join(dir, "settings.json") } : {}), ...env } });
  let out = "";
  const base = await new Promise((ok, bad) => {
    const on = d => { out += d; const m = out.match(/open (http:\/\/\S+)\s/); if (m && out.includes("simulated lamp ready")) ok(m[1]); };
    p.stdout.on("data", on); p.stderr.on("data", on);
    p.on("exit", c => bad(new Error(`server exited ${c}: ${out}`)));
    setTimeout(() => bad(new Error("server did not start: " + out)), 20000).unref();
  });
  const stop = () => new Promise(r => { if (p.exitCode !== null) return r(); p.on("exit", r); p.kill(); });
  t.after(stop);
  const post = async (url, body = {}, headers = { "content-type": "application/json" }) => {
    const r = await fetch(base + url, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const get = async () => (await fetch(base + "/api/state")).json();
  const state = async () => (await get()).state;
  // Wait for a condition instead of guessing a delay
  const until = async (fn, what, ms = 15000) => {
    const end = Date.now() + ms;
    for (;;) {
      const s = await state();
      if (fn(s)) return s;
      if (Date.now() > end) throw new Error(`never saw: ${what}. last: ${JSON.stringify(s)}`);
      await wait(25);
    }
  };
  return { base, dir, post, get, state, until, stop, log: () => out };
}
