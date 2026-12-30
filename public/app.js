const TEXT = {
  en: {
    on: "On", scenes: "Scenes", modes: "Modes", builtin: "Built-in scenes", more: "More…", evening: "Evening fade", bedtime: "Bedtime", startsBefore: "Starts before",
    lightsOut: "Lights out at", autoNight: "Switching on at night gives evening light", nightEnd: "Night ends", sleepfade: "Fade to off", sunrise: "Sunrise",
    brightness: "Brightness", whites: "White tone", play: "Play an evening", playing: "Playing…",
    turnOn: "Turn on", turnOff: "Turn off", start: "Start", stop: "Stop", off: "Off", color: "Color", connecting: "Connecting…",
    offline: "Offline. Check the wall switch.", install: "Run npm install, or npm run demo", unpaired: "No light yet. Run npm run pair", noserver: "Cannot reach the controller", saved: "Saved", failed: "That did not work",
    noanswer: "The lamp did not answer. Try again in a moment.", mic: "Allow the microphone to follow music", https: "Following music needs an https address (for the microphone)",
    left: m => `${m} min left`, hours: h => `${h} h`, mins: m => `${m} min`, windMeta: (m, l) => `${m} min to red ${l}%`,
    scene: { bright: "Bright", daylight: "Cool white", warm: "Warm", movie: "Movie", amber: "Amber", red: "Red reading", night: "Night light", winddown: "Wind down" },
    mode: { party: "Party", music: "Music", karaoke: "Karaoke", friends: "Friends", winddown: "Wind down", sleepfade: "Fade to off", autooff: "Lights out", sunrise: "Sunrise" },
    hue: { 0: "Red", 15: "Orange red", 30: "Amber", 50: "Yellow", 120: "Green", 185: "Cyan", 225: "Blue", 280: "Purple" },
    stage: { warming: "Getting warmer", dimming: "Getting dimmer", red: "Red" },
    bedOff: "Off", skipped: "Skipped tonight", resume: "Resume", resumeNow: "Resume now", skip: "Skip tonight", pause: "Pause 1 h",
    paused: t => `You changed the light. Paused until ${t}.`, pausedSub: e => `Then on towards red at ${e}`, heldSub: "Stays like this until morning",
    active: (s, l, c) => `${s} · ${l}% ${c}`, span: (a, b) => `${a} to ${b}`, tonight: (a, b) => `Tonight ${a}, red by ${b}`, moved: r => `Moved for: ${r}`, calError: "Calendar unreadable, using set times",
    offRunning: "Fading out. Touch the lamp to cancel.", offSkipped: t => `Stays on past ${t} tonight`, offDone: "Done for tonight", offAt: (t, d) => `Tonight at ${t}${d ? " (moved for a call)" : ""}`, offKeep: "Not tonight", offRestore: "Undo",
  },
  zh: {
    on: "开启", scenes: "场景", modes: "模式", builtin: "灯自带场景", more: "更多…", evening: "睡前渐变", bedtime: "睡觉时间", startsBefore: "提前开始",
    lightsOut: "到点关灯", autoNight: "夜里开灯直接用睡前光", nightEnd: "夜间到", sleepfade: "渐暗入睡", sunrise: "日出唤醒",
    brightness: "亮度", whites: "色温", play: "快放一个晚上", playing: "正在快放…",
    turnOn: "开灯", turnOff: "关灯", start: "开始", stop: "停止", off: "关", color: "彩色", connecting: "连接中…",
    offline: "离线，看下墙上开关", install: "先运行 npm install，或 npm run demo", unpaired: "还没配对灯，运行 npm run pair", noserver: "连不上控制服务", saved: "已保存", failed: "没成功",
    noanswer: "灯没响应，稍后再试", mic: "跟音乐要允许使用麦克风", https: "跟音乐要用 https 地址打开（麦克风）",
    left: m => `还剩 ${m} 分钟`, hours: h => `${h} 小时`, mins: m => `${m} 分钟`, windMeta: (m, l) => `${m} 分钟到暗红 ${l}%`,
    scene: { bright: "明亮", daylight: "冷白", warm: "暖光", movie: "观影", amber: "琥珀", red: "红光阅读", night: "夜灯", winddown: "助眠" },
    mode: { party: "派对", music: "跟音乐", karaoke: "卡拉OK", friends: "朋友聚会", winddown: "助眠", sleepfade: "渐暗入睡", autooff: "到点关灯", sunrise: "日出唤醒" },
    hue: { 0: "红", 15: "橙红", 30: "琥珀", 50: "黄", 120: "绿", 185: "青", 225: "蓝", 280: "紫" },
    stage: { warming: "变暖变暗", dimming: "暖光调暗", red: "红光" },
    bedOff: "已关闭", skipped: "今晚跳过了", resume: "恢复", resumeNow: "现在继续", skip: "今晚跳过", pause: "暂停 1 小时",
    paused: t => `你调过灯，暂停到 ${t}`, pausedSub: e => `之后接着往 ${e} 红光走`, heldSub: "保持到早上",
    active: (s, l, c) => `${s} · ${l}% ${c}`, span: (a, b) => `${a} 到 ${b}`, tonight: (a, b) => `今晚 ${a} 开始，${b} 到红光`, moved: r => `有安排，往后推了：${r}`, calError: "读不到日程，按设定时间",
    offRunning: "正在关灯，动一下灯就取消", offSkipped: t => `今晚 ${t} 不关`, offDone: "今晚已经到点了", offAt: (t, d) => `今晚 ${t} 关${d ? "（有会，往后推了）" : ""}`, offKeep: "今晚不关", offRestore: "照常关",
  },
};
// ?lang=zh or ?lang=en wins, otherwise the browser's language
const LANG = new URLSearchParams(location.search).get("lang") || (navigator.language || "en").slice(0, 2);
const T = TEXT[LANG] || TEXT.en;
document.documentElement.lang = T === TEXT.zh ? "zh-CN" : "en";

const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
let S = null, C = null, skew = 0, dragging = null;
const holdUntil = { bri: 0, ct: 0 }, held = {};
const now = () => Date.now() + skew; // the server's clock
const clockText = new Intl.DateTimeFormat(T === TEXT.zh ? "zh-CN" : navigator.language, { hour: "numeric", minute: "2-digit", timeZone: "UTC", ...(T === TEXT.zh ? { hourCycle: "h23" } : {}) });
const hm = s => clockText.format(new Date(`2000-01-01T${s}:00Z`)); // "22:30" the way the reader writes it
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
const HUES = [0, 15, 30, 50, 120, 185, 225, 280];
const hueName = h => { const k = HUES.find(x => hueDist(x, h) < 8); return k == null ? `${h}°` : T.hue[k]; };
const kToRgb = k => {
  const t = Math.min(1, Math.max(0, (k - 2700) / 3800)), a = [255, 179, 92], m = [255, 226, 191], b = [244, 246, 255];
  const mix = (x, y, f) => x.map((v, i) => Math.round(v + (y[i] - v) * f));
  return `rgb(${t < .45 ? mix(a, m, t / .45) : mix(m, b, (t - .45) / .55)})`;
};
const hsl = (h, s = 100) => `hsl(${h} ${s}% 55%)`;
const sceneColor = sc => sc.kelvin ? kToRgb(sc.kelvin) : hsl(sc.hue, sc.sat);
const g = (...c) => `linear-gradient(90deg,${c.join()})`;
const MODES = [
  ["party", g("#ff2d55", "#ffcc00", "#34c759", "#0a84ff", "#bf5af2", "#ff2d55")], ["music", g("#bf5af2", "#ff2d55", "#ff9f0a", "#bf5af2")],
  ["karaoke", g("#bf5af2", "#5e5ce6", "#64d2ff", "#bf5af2")], ["friends", g("#ff9f0a", "#ffd9a0", "#ff9f0a")],
];
const GOVEE = { "Party": g("#ff2d55", "#ffcc00", "#0a84ff"), "Aurora": g("#30d158", "#64d2ff", "#5e5ce6"), "Fire": g("#ff3b1f", "#ff9f0a", "#ffd60a"), "Sunset": g("#ff9f0a", "#ff375f", "#5e3a8c") };
const CHECK = '<svg class="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const minutesLeft = end => Math.max(1, Math.ceil((end - now()) / 60000));

let toastTimer;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2400); }
async function api(path, body) {
  try {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(T[j.key] || (T === TEXT.en && j.error) || T.failed); return null; }
    return j;
  } catch { toast(T.noserver); return null; }
}

function render() {
  if (!S || !C) return;
  document.body.classList.toggle("offline", !S.online);
  const st = $("#status");
  st.className = S.online ? "" : "off";
  if (!S.online) st.textContent = T[S.problem] || T.offline;
  else if (S.effect) st.textContent = T.mode[S.effect.id] + (S.effect.endsAt ? " · " + T.left(minutesLeft(S.effect.endsAt)) : "");
  else if (!S.on) st.textContent = T.off;
  else st.textContent = `${S.brightness}% · ${S.mode === "ct" && S.kelvin ? S.kelvin + "K" : S.mode === "hs" && S.hue != null ? hueName(S.hue) : T.color}`;
  const p = $("#power");
  p.disabled = !S.online; p.classList.toggle("on", !!S.on); p.setAttribute("aria-pressed", !!S.on);
  p.title = S.on ? T.turnOff : T.turnOn; p.setAttribute("aria-label", p.title);
  const color = S.mode === "hs" && S.hue != null ? hsl(S.hue, S.sat ?? 100) : kToRgb(S.kelvin || 4000), t = Date.now();
  if (dragging !== "bri") setBri(t < holdUntil.bri ? held.bri : S.on ? S.brightness ?? 0 : 0, color);
  if (dragging !== "ct") setCt(t < holdUntil.ct ? held.ct : S.mode === "ct" ? S.kelvin : null);
  $$(".sw").forEach(b => b.classList.toggle("sel", !!S.on && S.mode === "hs" && S.hue != null && hueDist(+b.dataset.hue, S.hue) < 8));
  $$("#modes .mode, #gvTiles .mode").forEach(b => { const on = b.dataset.id ? S.effect?.id === b.dataset.id : S.goveeScene === b.dataset.n; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  $$("#scenes .row").forEach(r => { const on = r.dataset.fx ? S.effect?.id === r.dataset.fx || S.scene === r.dataset.fx : S.scene === r.dataset.id; r.classList.toggle("active", on); r.setAttribute("aria-pressed", on); });
  const w = C.winddown, wd = $("#wdMeta");
  if (wd) wd.textContent = S.effect?.id === "winddown" ? T.left(minutesLeft(S.effect.endsAt)) : T.windMeta(w.minutes, w.level);
  const fading = S.effect?.id === "sleepfade";
  $("#fadeGo").classList.toggle("on", fading); $("#fadeGo").textContent = fading ? T.stop : T.start;
  if (S.effect?.id !== "music") stopMic();
  renderBed(); renderOff(); renderRoom(color);
}
function renderRoom(color) {
  $("#demo").hidden = !S.demo; document.body.classList.toggle("demo", !!S.demo);
  if (!S.demo) return;
  $("#lit").style.opacity = S.on ? Math.min(1, .08 + .92 * Math.pow((S.brightness || 0) / 100, .55)) : 0; // eyes judge light by ratio, so the picture does too
  $("#tint").style.background = S.mode === "hs" ? `hsl(${S.hue} ${S.sat}% 50%)` : color;
  $("#clock").textContent = hm(S.demo.hm);
  const playing = S.demo.speed > 1;
  $("#play").disabled = playing || !S.online; $("#play").textContent = playing ? T.playing : T.play;
}
function renderOff() {
  const o = S.autoOff || {};
  $("#offRow").hidden = !o.enabled;
  if (!o.enabled) return;
  const running = S.effect?.id === "autooff", b = $("#offSkip");
  $("#offLine").textContent = running ? T.offRunning : o.skip ? T.offSkipped(hm(o.at)) : o.done ? T.offDone : T.offAt(hm(o.at), o.delayed);
  b.hidden = running || o.done; b.textContent = o.skip ? T.offRestore : T.offKeep; b.dataset.a = o.skip ? "unskipoff" : "skipoff";
}
function renderBed() {
  const b = S.bed || {}, B = (a, text, on) => `<button class="go${on ? " on" : ""}" data-a="${a}">${text}</button>`;
  let line, sub = "", btns = "";
  if (!b.enabled) line = T.bedOff;
  else if (b.skip) { line = T.skipped; btns = B("resume", T.resume); }
  else if (b.pausedUntil) {
    line = T.paused(hm(b.pausedHm)); sub = T.pausedSub(hm(b.end));
    btns = B("resume", T.resumeNow, true) + B("skip", T.skip);
  } else if (b.active) {
    line = b.pct >= 100 ? `${T.stage.red} · ${b.target.level}%` : T.active(T.stage[b.stage], b.target.level, b.target.kelvin ? b.target.kelvin + "K" : "");
    sub = b.pct >= 100 ? T.heldSub : T.span(hm(b.start), hm(b.end)); btns = B("pause", T.pause) + B("skip", T.skip);
  } else { line = T.tonight(hm(b.start), hm(b.end)); sub = b.delayed && b.reason ? T.moved(b.reason) : ""; btns = B("skip", T.skip); }
  if (b.calendar === "error") sub = (sub ? sub + " · " : "") + T.calError;
  $("#bedLine").textContent = line; $("#bedSub").textContent = sub;
  const el = $("#bedBtns");
  if (el.dataset.html !== btns) { el.innerHTML = btns; el.dataset.html = btns; }
  $("#bedMark").style.display = b.enabled && b.active && !b.skip ? "block" : "none"; $("#bedMark").style.left = `${Math.min(100, b.pct || 0)}%`;
}
function setBri(pct, color) {
  const el = $("#bri");
  if (color) el.style.setProperty("--lamp", color);
  el.querySelector(".fill").style.width = `${pct}%`; el.querySelector(".label").textContent = pct ? `${pct}%` : T.off;
  el.classList.toggle("dim", pct < 22); el.setAttribute("aria-valuenow", pct);
}
function setCt(k) {
  const el = $("#ct"), { min, max } = C.kelvin, thumb = el.querySelector(".thumb");
  thumb.style.display = k ? "" : "none";
  if (k) thumb.style.left = `${Math.min(100, Math.max(0, ((k - min) / (max - min)) * 100))}%`;
  el.querySelector(".label").textContent = k ? `${k}K` : T.whites;
  k ? el.setAttribute("aria-valuenow", k) : el.removeAttribute("aria-valuenow");
}

const options = (el, list, label, value) => { el.innerHTML = [...new Set([...list, value])].sort((a, b) => a - b).map(v => `<option value="${v}">${label(v)}</option>`).join(""); el.value = value; };
function renderStatic() {
  $$("[data-t]").forEach(e => { e.textContent = T[e.dataset.t]; });
  $$("[data-a]").forEach(e => { if (T[e.dataset.a] && e.tagName !== "BUTTON") e.setAttribute("aria-label", T[e.dataset.a]); });
  document.title = $("#title").textContent = C.name || "Dusk Light";
  $("#ct").setAttribute("aria-valuemin", C.kelvin.min); $("#ct").setAttribute("aria-valuemax", C.kelvin.max);
  $("#swatches").innerHTML = HUES.map(h => `<button class="sw" data-hue="${h}" style="background:${hsl(h)}" aria-label="${T.hue[h]}" title="${T.hue[h]}"></button>`).join("");
  $("#scenes").innerHTML = C.scenes.map(sc => `<button class="row" data-id="${sc.id}"><span class="dot" style="background:${sceneColor(sc)}"></span><span class="name">${T.scene[sc.id] || sc.name}</span><span class="meta">${sc.level}% · ${sc.kelvin ? sc.kelvin + "K" : hueName(sc.hue)}</span>${CHECK}</button>`).join("")
    + `<button class="row" data-fx="winddown"><span class="dot" style="background:linear-gradient(135deg,#ffb35c,#ff2d1a)"></span><span class="name">${T.scene.winddown}</span><span class="meta" id="wdMeta"></span>${CHECK}</button>`;
  $("#modes").innerHTML = MODES.map(([id, bg]) => `<button class="mode" data-id="${id}" style="--g:${bg}"><i></i>${T.mode[id]}${id === "music" ? '<span class="lvl"></span>' : ""}</button>`).join("");
  options($("#bedMin"), [60, 90, 120, 150, 180, 240], m => T.hours(m / 60), C.bedtime.minutes);
  options($("#fadeMin"), [10, 20, 30, 45, 60], T.mins, C.fadeMinutes);
  $("#bedOn").checked = C.bedtime.enabled; $("#bedTime").value = C.bedtime.time; $("#nightEnd").value = C.nightEnd; $("#autoNight").checked = C.autoNightOnPowerOn;
  $("#offTime").value = C.autoOff.time; $("#offOn").checked = C.autoOff.enabled; $("#wakeTime").value = C.wake.time; $("#wakeOn").checked = C.wake.enabled;
}

let saving = Promise.resolve(), savesPending = 0;
function saveConfig() {
  savesPending++;
  saving = saving.then(async () => {
    const j = await api("/api/config", {
      bedtime: { enabled: $("#bedOn").checked, time: $("#bedTime").value || C.bedtime.time, minutes: +$("#bedMin").value }, nightEnd: $("#nightEnd").value || C.nightEnd,
      autoNightOnPowerOn: $("#autoNight").checked, fadeMinutes: +$("#fadeMin").value, autoOff: { enabled: $("#offOn").checked, time: $("#offTime").value || C.autoOff.time },
      wake: { enabled: $("#wakeOn").checked, time: $("#wakeTime").value || C.wake.time, minutes: C.wake.minutes },
    });
    if (j) { C = j.config; toast(T.saved); }
  }).finally(() => { savesPending--; });
}
function bindSlider(el, key, toValue, onMove, onCommit) {
  let last = 0, timer;
  const at = e => { const r = el.getBoundingClientRect(); return toValue(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); };
  el.addEventListener("pointerdown", e => { if (!S?.online) return; el.setPointerCapture(e.pointerId); dragging = key; onMove(at(e)); });
  el.addEventListener("pointermove", e => { if (dragging !== key) return; const v = at(e); onMove(v); if (Date.now() - last > 350) { last = Date.now(); onCommit(v); } });
  el.addEventListener("pointerup", e => { if (dragging !== key) return; const v = at(e); dragging = null; held[key] = v; holdUntil[key] = Date.now() + 1500; clearTimeout(timer); timer = setTimeout(() => onCommit(v), 60); });
  el.addEventListener("pointercancel", () => { dragging = null; });
  el.addEventListener("keydown", e => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!d || !S?.online) return;
    e.preventDefault();
    onCommit(key === "bri" ? Math.min(100, Math.max(1, (S.brightness || 0) + d * 5)) : Math.min(C.kelvin.max, Math.max(C.kelvin.min, (S.kelvin || 4000) + d * 200)));
  });
}
function wire() {
  const span = () => C.kelvin.max - C.kelvin.min;
  $("#power").onclick = () => api("/api/power", { on: !S.on });
  bindSlider($("#bri"), "bri", f => Math.max(1, Math.round(f * 100)), v => setBri(v), v => api("/api/brightness", { pct: v }));
  bindSlider($("#ct"), "ct", f => Math.round((C.kelvin.min + f * span()) / 50) * 50, v => setCt(v), v => api("/api/kelvin", { kelvin: v }));
  $("#swatches").onclick = e => { const b = e.target.closest(".sw"); if (b) api("/api/color", { hue: +b.dataset.hue, sat: 100 }); };
  $("#scenes").onclick = e => {
    const b = e.target.closest(".row"); if (!b) return;
    if (b.dataset.fx) return S.effect?.id === b.dataset.fx ? api("/api/effect/stop") : api("/api/effect", { id: b.dataset.fx });
    api("/api/scene", { id: b.dataset.id });
  };
  $("#bed").addEventListener("change", e => { if (e.target.matches("input, select")) saveConfig(); });
  $("#offSkip").onclick = e => api("/api/bed", { action: e.currentTarget.dataset.a });
  $("#bedBtns").onclick = e => { const b = e.target.closest("button"); if (b) api("/api/bed", { action: b.dataset.a }); };
  $("#modes").onclick = e => {
    const id = e.target.closest(".mode")?.dataset.id; if (!id) return;
    if (S.effect?.id === id) return api("/api/effect/stop");
    if (id !== "music") return api("/api/effect", { id });
    if (!window.isSecureContext) return toast(T.https);
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); // created inside the tap, or iOS keeps it muted
    api("/api/effect", { id }).then(j => j ? startMic(ctx) : ctx.close());
  };
  $("#gvTiles").onclick = e => { const b = e.target.closest(".mode"); if (b) api("/api/govee/scene", { name: b.dataset.n }); };
  $("#gvMore").onchange = e => { const n = e.target.value; e.target.value = ""; if (n) api("/api/govee/scene", { name: n }); };
  $("#fadeGo").onclick = () => S.effect?.id === "sleepfade" ? api("/api/effect/stop") : api("/api/effect", { id: "sleepfade", minutes: +$("#fadeMin").value });
  $("#play").onclick = playEvening;
  fetch("/api/govee/scenes").then(r => r.json()).then(d => {
    if (!d.scenes?.length) return;
    const el = (tag, o, text) => { const x = document.createElement(tag); Object.assign(x, o); x.append(text); return x; };
    $("#gvTiles").replaceChildren(...d.scenes.filter(n => GOVEE[n]).map(n => { const b = el("button", { className: "mode" }, n); b.dataset.n = n; b.style.setProperty("--g", GOVEE[n]); b.prepend(document.createElement("i")); return b; }));
    $("#gvMore").replaceChildren(el("option", { value: "" }, T.more), ...d.scenes.filter(n => !GOVEE[n]).map(n => el("option", { value: n }, n)));
    $("#gv").hidden = false; render();
  }).catch(() => {});
}
// Demo only: starts five minutes before the fade and runs the real schedule at 400x
let playTimer;
async function playEvening() {
  const start = S.bed.enabled ? S.bed.start : "19:30", m = (+start.slice(0, 2) * 60 + +start.slice(3) + 1435) % 1440, text = x => `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  if (!await api("/api/demo", { at: text(m), speed: 400 })) return;
  const total = (S.bed.enabled ? C.bedtime.minutes : 180) + 15;
  clearTimeout(playTimer); playTimer = setTimeout(() => api("/api/demo", { speed: 1 }), total * 60000 / 400);
}

// ---------- Microphone: loudness and beats only, computed here ----------
let mic = null;
async function startMic(ctx) {
  if (mic) return ctx.close();
  const me = mic = { alive: true };
  try {
    me.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (mic !== me || !me.alive) { me.stream.getTracks().forEach(t => t.stop()); return ctx.close(); }
    me.ctx = ctx;
    await ctx.resume();
    const an = ctx.createAnalyser(), buf = new Float32Array(an.fftSize = 1024);
    ctx.createMediaStreamSource(me.stream).connect(an);
    let avg = .01, peak = .05, floor = .002, beat = false, lastBeat = 0, lastSend = 0;
    const loop = () => {
      if (!me.alive) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length), t = performance.now();
      avg = avg * .97 + rms * .03; peak = Math.max(rms, peak * .995, .02); floor = Math.min(floor * 1.002 + .00001, rms + .0005);
      const level = Math.max(0, Math.min(1, (rms - floor) / (peak - floor)));
      if (rms > avg * 1.45 && rms > floor * 3 && t - lastBeat > 280) { beat = true; lastBeat = t; }
      const bar = $(".mode[data-id=music] .lvl"); if (bar) bar.style.width = `${Math.round(level * 100)}%`;
      if (t - lastSend > 125) { lastSend = t; fetch("/api/music", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ level: +level.toFixed(3), beat }) }).then(r => { if (r.status === 409) stopMic(); }).catch(() => {}); beat = false; }
      requestAnimationFrame(loop);
    };
    me.ready = true; loop();
  } catch { me.stream?.getTracks().forEach(t => t.stop()); ctx.close(); if (mic === me) mic = null; toast(T.mic); api("/api/effect/stop"); }
}
function stopMic() {
  if (!mic?.ready) return;
  mic.alive = false; mic.stream.getTracks().forEach(t => t.stop()); mic.ctx.close(); mic = null;
  const bar = $(".mode[data-id=music] .lvl"); if (bar) bar.style.width = "0";
}

let es = null, wired = false, configText = "";
function connect() {
  es?.close();
  es = new EventSource("/api/events");
  es.onmessage = e => {
    const d = JSON.parse(e.data), text = JSON.stringify(d.config);
    S = d.state; skew = S.now - Date.now();
    if (!C || (text !== configText && !savesPending && !document.activeElement?.closest?.("#bed"))) { C = d.config; configText = text; renderStatic(); }
    if (!wired) { wired = true; wire(); }
    render();
  };
  es.onerror = () => { $("#status").textContent = T.noserver; $("#status").className = "off"; if (es.readyState === EventSource.CLOSED) setTimeout(connect, 3000); };
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && es?.readyState === EventSource.CLOSED) connect(); });
setInterval(() => { if (S?.effect?.endsAt) render(); }, 10000);
$("#status").textContent = T.connecting;
connect();
