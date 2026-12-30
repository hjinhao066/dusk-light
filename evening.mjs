// The evening fade, as a pure function of time.
// plan = { start, end } and rel, all in minutes on the same scale. Before start: null. After end: stays at the last value.
//   first third    4000K -> 2700K, 100% -> 30%
//   second third   2700K, 30% -> 18%
//   last third     pure red at 20%, and over the final half of it 20% -> 10%
// It aims at the evening advice in Brown et al. 2022 (PLOS Biology): keep light low from three hours before bed.
// The numbers were picked by eye in one bedroom, not measured with a light meter. Change them to suit yours.
const lerp = (a, b, g) => a + (b - a) * g;
export function rampTarget(plan, rel) {
  if (!plan || rel < plan.start) return null;
  const f = Math.min(1, Math.max(0, (rel - plan.start) / Math.max(1, plan.end - plan.start)));
  if (f < 1 / 3) { const g = f * 3; return { f, level: Math.round(lerp(100, 30, g)), kelvin: Math.round(lerp(4000, 2700, g) / 50) * 50 }; }
  if (f < 2 / 3) { const g = (f - 1 / 3) * 3; return { f, level: Math.round(lerp(30, 18, g)), kelvin: 2700 }; }
  if (f < 5 / 6) return { f, level: 20, hue: 0, sat: 100 };
  return { f, level: Math.round(lerp(20, 10, (f - 5 / 6) * 6)), hue: 0, sat: 100 };
}
export const stageOf = f => (f < 1 / 3 ? "warming" : f < 2 / 3 ? "dimming" : "red");
