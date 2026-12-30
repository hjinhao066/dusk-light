// Wind down: one tap, then ten minutes from whatever the lamp is doing now to a deep red that stays on.
// Pure functions. server.mjs asks for a target once a second.
//
// f = 0..1, L0 = brightness at the start (it only ever goes down), E = end brightness (10%, or what you last chose)
//   0    – 0.5   white light warms to 2700K, brightness L0 -> min(L0, 35)
//   0.5  – 0.65  switches to color, amber (30°, 60%) slides to pure red (0°, 100%), brightness -> min(L0, 25)
//   0.65 – 1     pure red, brightness -> min(L0, E), then it stays there
// Brightness moves on a log scale, the same ratio every second. The eye judges light by ratio, so a straight line
// looks like nothing is happening for minutes and then drops all at once.
// If the lamp is already red, or off, only the last part runs.
export const WINDDOWN_MINUTES = 10;
export const FINAL = { level: 10, hue: 0, sat: 100 };
export const END_MIN = 1, END_MAX = 25; // brighter than this is not winding down any more
const lerp = (a, b, g) => a + (b - a) * g;
const lerpLog = (a, b, g) => Math.exp(lerp(Math.log(Math.max(1, a)), Math.log(Math.max(1, b)), g));
const clamp01 = x => Math.max(0, Math.min(1, x));
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

// start: { on, level(1..100), mode: "ct"|"hs"|..., kelvin, hue, sat }
export function winddownStart(s, endLevel = FINAL.level) {
  const on = !!s?.on;
  const level = on ? Math.max(1, Math.min(100, Math.round(s.level ?? 100))) : 20;
  const redAlready = !on || (s.mode === "hs" && hueDist(s.hue ?? 0, 0) <= 15 && (s.sat ?? 0) >= 80);
  const kelvin = on && s.mode === "ct" && s.kelvin > 0 ? s.kelvin : 2700; // started from a color: go through warm white first
  const end = Math.max(END_MIN, Math.min(END_MAX, Math.round(Number(endLevel) || FINAL.level)));
  return { level, kelvin, redOnly: redAlready, hue: s?.hue ?? 0, end };
}

export function winddownTarget(start, f) {
  f = clamp01(f);
  const L0 = start.level;
  const E = start.end ?? FINAL.level;
  // a brighter end point lifts the middle too, so brightness never goes back up
  const lC = Math.min(L0, E), lB = Math.min(L0, Math.max(25, lC)), lA = Math.min(L0, Math.max(35, lB));
  const lv = (a, b, g) => Math.round(lerpLog(a, b, g));
  if (start.redOnly) return { level: lv(L0, lC, f), hue: 0, sat: 100 };
  if (f < 0.5) {
    const g = f / 0.5;
    return { level: lv(L0, lA, g), kelvin: Math.round(lerp(start.kelvin, 2700, g) / 50) * 50 };
  }
  if (f < 0.65) {
    const g = (f - 0.5) / 0.15;
    return { level: lv(lA, lB, g), hue: Math.round(lerp(30, 0, g)), sat: Math.round(lerp(60, 100, g)) };
  }
  const g = (f - 0.65) / 0.35;
  return { level: lv(lB, lC, g), hue: 0, sat: 100 };
}
