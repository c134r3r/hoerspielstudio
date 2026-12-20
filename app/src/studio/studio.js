// c134r3rs Aufnahmebutze – runs fully in the browser, no network needed.
// Projects live in localStorage, recordings in IndexedDB.

const $ = (s, r = document) => r.querySelector(s);
const SR = 44100;
const TRACK_COUNT = 4;
const TRACK_COLORS = ["#4fc3d9", "#f2b84b", "#4aa3a0", "#6bb38a"];
const LABEL_W = 150;
const TRACK_H = 84;
const MAX_TRACKS = 24;
const FX_LIST = [["none", "Kein Effekt"], ["robot", "🤖 Roboter"], ["high", "🐿 Hoch (Chipmunk)"], ["low", "🐘 Tief (Monster)"], ["echo", "🏔 Echo"]];
const fxPitch = (t) => (t.fx === "high" ? 1.5874 : t.fx === "low" ? 0.7071 : 1);

// ---------- Audio engine ----------
let ctx;
const buffers = new Map(); // sourceId -> AudioBuffer
const getCtx = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SR }));

// ---------- Storage ----------
const LS = "aa-projects-v1";
const loadProjects = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
const saveProjects = (p) => localStorage.setItem(LS, JSON.stringify(p));

const dbp = new Promise((res) => {
  try {
    const r = indexedDB.open("aa-recordings", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("rec");
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  } catch { res(null); }
});
async function dbPut(key, val) { const db = await dbp; if (!db) return; return new Promise((r) => { const t = db.transaction("rec", "readwrite"); t.objectStore("rec").put(val, key); t.oncomplete = r; t.onerror = r; }); }
async function dbGet(key) { const db = await dbp; if (!db) return null; return new Promise((r) => { const q = db.transaction("rec").objectStore("rec").get(key); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); }
async function dbDel(key) { const db = await dbp; if (!db) return; return new Promise((r) => { const t = db.transaction("rec", "readwrite"); t.objectStore("rec").delete(key); t.oncomplete = r; t.onerror = r; }); }

function wavEncode(chan, rate) {
  const n = chan.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, chan[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return buf;
}
async function wavDecode(ab) { return getCtx().decodeAudioData(ab.slice(0)); }

// ---------- State ----------
let projects = loadProjects();
let project = null; // {id,name,tracks:[{vol,mute}],clips:[],recs:[{id,name,dur}],updated}
let selClip = null, selTrack = 0, pxPerSec = 60;
let playing = false, playStart = 0, playFrom = 0, sources = [], rafId = 0, pos = 0;

const trackLevel = (t) => (t.mute ? 0 : t.vol);
const uid = () => Math.random().toString(36).slice(2, 10);
const fmt = (s) => { const m = Math.floor(s / 60); const r = s - m * 60; return String(m).padStart(2, "0") + ":" + r.toFixed(1).padStart(4, "0"); };
const say = (t) => { $("#status").textContent = t; };

function persist() { if (!project) return; project.updated = Date.now(); const i = projects.findIndex((p) => p.id === project.id); if (i < 0) projects.unshift(project); else projects[i] = project; saveProjects(projects); }
const totalDur = () => Math.max(20, ...project.clips.map((c) => c.start + c.dur + 4));
const clipSrcBuffer = (c) => buffers.get(c.src);

// ---------- Home ----------
function renderHome() {
  $("#home").hidden = false; $("#editor").hidden = true; project = null; stop();
  const g = $("#project-grid"); g.innerHTML = "";
  const nw = document.createElement("button"); nw.className = "project-tile new"; nw.type = "button"; nw.textContent = "+"; nw.setAttribute("aria-label", "Neues Hörspiel anlegen");
  nw.onclick = () => openProject(newProject()); g.append(nw);
  projects.slice().sort((a, b) => b.updated - a.updated).forEach((p) => {
    const t = document.createElement("div"); t.className = "project-tile";
    const len = Math.max(0, ...p.clips.map((c) => c.start + c.dur));
    t.innerHTML = `<div class="thumb">♪</div><strong></strong><small>${fmt(len)} · ${p.clips.length} Clips</small><div class="row"><button class="btn" data-o>Öffnen</button><button class="btn danger" data-d aria-label="Löschen">🗑</button></div>`;
    $("strong", t).textContent = p.name;
    $(".thumb", t).onclick = $("strong", t).onclick = $("[data-o]", t).onclick = () => openProject(p);
    $("[data-d]", t).onclick = async () => { if (!confirm(`„${p.name}“ wirklich löschen?`)) return; for (const r of p.recs || []) await dbDel(r.id); projects = projects.filter((x) => x.id !== p.id); saveProjects(projects); renderHome(); };
    g.append(t);
  });
}
function newProject() { return { id: uid(), name: "Mein Hörspiel", tracks: Array.from({ length: TRACK_COUNT }, () => ({ vol: 1, mute: false, fx: "none" })), clips: [], recs: [], updated: Date.now() }; }

async function openProject(p) {
  getCtx();
  project = p; selClip = null; selTrack = 0; pos = 0;
  p.tracks.forEach((t) => { if (!t.fx) t.fx = "none"; });
  for (const r of p.recs || []) { if (!buffers.has("rec:" + r.id)) { const ab = await dbGet(r.id); if (ab) buffers.set("rec:" + r.id, await wavDecode(ab)); } }
  p.clips = p.clips.filter((c) => !!buffers.get(c.src));
  $("#home").hidden = true; $("#editor").hidden = false;
  $("#project-name").value = p.name;
  renderRecordings(); renderTracks(); renderRuler(); setPos(0); say("");
}

// ---------- Recordings ----------
function renderRecordings() {
  const box = $("#recordings"); box.innerHTML = "";
  if (!project.recs.length) { box.innerHTML = '<p class="hint">Noch keine Aufnahmen.</p>'; return; }
  project.recs.forEach((r) => {
    const el = document.createElement("div"); el.className = "lib-item";
    el.innerHTML = `<span class="sw" style="background:#6bb38a"></span><span class="nm"></span><button type="button" aria-label="Anhören">▶</button><button type="button" class="add" aria-label="Einfügen">+</button>`;
    $(".nm", el).textContent = r.name;
    const [pb, ab] = el.querySelectorAll("button");
    pb.onclick = () => preview(buffers.get("rec:" + r.id));
    ab.onclick = () => addClip("rec:" + r.id, r.name, "#6bb38a");
    box.append(el);
  });
}
let prev;
function preview(buf) { try { prev?.stop(); } catch {} const c = getCtx(); c.resume(); const s = c.createBufferSource(); s.buffer = buf; s.connect(c.destination); s.start(); prev = s; }

// ---------- Clips ----------
async function addClip(src, name, color, at = pos, track = selTrack) {
  const b = buffers.get(src);
  if (!b) return say("Diese Aufnahme konnte nicht geladen werden.");
  const c = { id: uid(), track, start: +at.toFixed(3), offset: 0, dur: b.duration, src, name, color, gain: 1 };
  project.clips.push(c); selClip = c.id; persist(); renderTracks(); say(`„${name}“ auf „${project.tracks[track]?.name || "Spur " + (track + 1)}“ eingefügt.`);
}
const getClip = (id) => project.clips.find((c) => c.id === id);

function renderRuler() {
  const r = $("#ruler"), total = totalDur(); r.innerHTML = ""; r.style.width = total * pxPerSec + "px";
  const step = pxPerSec >= 100 ? 1 : pxPerSec >= 50 ? 2 : 5;
  for (let s = 0; s <= total; s += step) { const i = document.createElement("i"); i.style.left = s * pxPerSec + "px"; r.append(i); const sp = document.createElement("span"); sp.style.left = s * pxPerSec + "px"; sp.textContent = fmt(s).slice(0, 5); r.append(sp); }
}

function renderTracks() {
  const box = $("#tracks"); box.innerHTML = "";
  const total = totalDur(); $("#timeline").style.width = LABEL_W + total * pxPerSec + "px"; renderRuler();
  project.tracks.forEach((t, ti) => {
    const row = document.createElement("div"); row.className = "track" + (ti === selTrack ? " sel" : "");
    row.innerHTML = `<div class="track-head"><div class="row1"><input class="tname" type="text" maxlength="24" spellcheck="false" title="Spurname – zum Umbenennen anklicken" aria-label="Name von Spur ${ti + 1}"><button type="button" class="rm" title="Spur entfernen" aria-label="Spur ${ti + 1} entfernen">✕</button></div><div class="row2"><button type="button" class="mute ${t.mute ? "on" : ""}">${t.mute ? "Stumm" : "Ton an"}</button><select class="fxsel" title="Effekt für diese Spur" aria-label="Effekt Spur ${ti + 1}">${FX_LIST.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></div><input type="range" min="0" max="1" step="0.05" value="${t.vol}" aria-label="Lautstärke Spur ${ti + 1}"></div><div class="lane"></div>`;
    const [mb, vr] = [$("button.mute", row), $("input[type=range]", row)];
    const tn = $("input.tname", row); tn.value = t.name || ""; tn.placeholder = "Spur " + (ti + 1);
    tn.onclick = (e) => e.stopPropagation(); tn.onfocus = () => { selTrack = ti; document.querySelectorAll(".track").forEach((r, k) => r.classList.toggle("sel", k === ti)); };
    tn.oninput = () => { t.name = tn.value.trim(); persist(); };
    tn.onkeydown = (e) => { if (e.key === "Enter" || e.key === "Escape") tn.blur(); };
    const fxs = $("select.fxsel", row); fxs.value = t.fx; fxs.onclick = (e) => e.stopPropagation(); fxs.onchange = () => { t.fx = fxs.value; persist(); renderTracks(); if (playing) restartPlay(); say(t.fx === "none" ? "Effekt entfernt." : "Effekt gesetzt: " + FX_LIST.find((f) => f[0] === t.fx)[1]); };
    const rm = $("button.rm", row); rm.onclick = (e) => { e.stopPropagation(); removeTrack(ti); };
    mb.onclick = (e) => { e.stopPropagation(); t.mute = !t.mute; persist(); renderTracks(); if (playing) restartPlay(); };
    vr.oninput = () => { t.vol = +vr.value; persist(); applyTrackGain(); };
    vr.onclick = (e) => e.stopPropagation();
    $(".track-head", row).onclick = () => { selTrack = ti; renderTracks(); };
    const lane = $(".lane", row);
    lane.onclick = (e) => { if (e.target !== lane) return; selTrack = ti; selClip = null; setPos((e.clientX - lane.getBoundingClientRect().left) / pxPerSec); renderTracks(); };
    project.clips.filter((c) => c.track === ti).forEach((c) => lane.append(clipEl(c, ti)));
    box.append(row);
  });
  updatePlayhead();
}

function addTrack() {
  if (project.tracks.length >= MAX_TRACKS) return say("Mehr als " + MAX_TRACKS + " Spuren sind nicht möglich.");
  project.tracks.push({ vol: 1, mute: false, fx: "none" }); selTrack = project.tracks.length - 1;
  persist(); renderTracks(); if (playing) restartPlay(); say("Spur " + project.tracks.length + " hinzugefügt.");
}
function removeTrack(i) {
  if (project.tracks.length <= 1) return say("Eine Spur muss bleiben.");
  const n = project.clips.filter((c) => c.track === i).length;
  if (n && !confirm(`Spur ${i + 1} mit ${n} Clip${n > 1 ? "s" : ""} wirklich entfernen?`)) return;
  project.clips = project.clips.filter((c) => c.track !== i); project.clips.forEach((c) => { if (c.track > i) c.track--; });
  project.tracks.splice(i, 1); selClip = null; selTrack = Math.min(selTrack, project.tracks.length - 1);
  persist(); renderTracks(); if (playing) restartPlay(); say("Spur entfernt.");
}
function drawWave(cv, c, w, h) {
  const b = clipSrcBuffer(c); if (!b) return;
  cv.width = Math.max(1, Math.floor(w)); cv.height = Math.floor(h);
  const g = cv.getContext("2d"), d = b.getChannelData(0), s0 = Math.floor(c.offset * SR), len = Math.floor(c.dur * SR);
  g.fillStyle = "#fff"; const step = Math.max(1, Math.floor(len / cv.width));
  for (let x = 0; x < cv.width; x++) { let mx = 0; const a = s0 + x * step; for (let i = 0; i < step; i += Math.max(1, step >> 4)) mx = Math.max(mx, Math.abs(d[a + i] || 0)); const hh = Math.max(1, mx * h * 0.9); g.fillRect(x, (h - hh) / 2, 1, hh); }
}

function clipEl(c, ti) {
  const el = document.createElement("div"); el.className = "clip" + (c.id === selClip ? " sel" : "");
  el.style.left = c.start * pxPerSec + "px"; el.style.width = Math.max(14, c.dur * pxPerSec) + "px"; el.style.background = c.color;
  const [fxi, fxo] = effFades(c);
  el.innerHTML = `<canvas></canvas><span class="fx in" style="width:${fxi * pxPerSec}px"></span><span class="fx out" style="width:${fxo * pxPerSec}px"></span><span class="lbl"></span><span class="h l"></span><span class="h r"></span>`;
  $(".lbl", el).textContent = c.name;
  requestAnimationFrame(() => drawWave($("canvas", el), c, el.clientWidth, el.clientHeight));
  el.tabIndex = 0;
  el.onkeydown = (e) => { if (e.key === "Delete" || e.key === "Backspace") { selClip = c.id; delClip(); } if (e.key === "ArrowLeft") { c.start = Math.max(0, c.start - 0.1); persist(); renderTracks(); } if (e.key === "ArrowRight") { c.start += 0.1; persist(); renderTracks(); } };
  el.onpointerdown = (e) => {
    e.stopPropagation(); selClip = c.id; selTrack = ti;
    document.querySelectorAll(".clip.sel").forEach((x) => x.classList.remove("sel")); el.classList.add("sel");
    const mode = e.target.classList.contains("l") ? "l" : e.target.classList.contains("r") ? "r" : "m";
    const x0 = e.clientX, y0 = e.clientY, s0 = c.start, o0 = c.offset, d0 = c.dur, t0 = c.track; const bufDur = clipSrcBuffer(c).duration;
    el.setPointerCapture(e.pointerId); let moved = false;
    el.onpointermove = (ev) => {
      moved = true; const dx = (ev.clientX - x0) / pxPerSec;
      if (mode === "m") {
        c.start = Math.max(0, +(s0 + dx).toFixed(3));
        const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".lane");
        if (lane) { const idx = [...document.querySelectorAll(".lane")].indexOf(lane); if (idx >= 0) { c.track = idx; selTrack = idx; el.style.transform = `translateY(${(idx - t0) * TRACK_H}px)`; } }
        el.style.left = c.start * pxPerSec + "px";
      } else if (mode === "r") {
        c.dur = Math.max(0.1, Math.min(bufDur - c.offset, d0 + dx)); el.style.width = c.dur * pxPerSec + "px";
      } else {
        const nd = Math.min(Math.max(-o0, dx), d0 - 0.1); c.offset = o0 + nd; c.start = Math.max(0, s0 + nd); c.dur = d0 - nd;
        el.style.left = c.start * pxPerSec + "px"; el.style.width = c.dur * pxPerSec + "px";
      }
    };
    el.onpointerup = () => { el.onpointermove = el.onpointerup = null; if (moved) { persist(); renderTracks(); if (playing) restartPlay(); } };
  };
  return el;
}

function delClip() { if (!selClip) return say("Wähle zuerst einen Clip aus."); project.clips = project.clips.filter((c) => c.id !== selClip); selClip = null; persist(); renderTracks(); if (playing) restartPlay(); say("Clip gelöscht."); }
function splitClip() {
  const c = selClip && getClip(selClip); if (!c) return say("Wähle zuerst einen Clip aus.");
  if (pos <= c.start + 0.05 || pos >= c.start + c.dur - 0.05) return say("Setze die Abspielposition (Klick ins Lineal) mitten in den Clip.");
  const cut = pos - c.start, b = { ...c, id: uid(), start: pos, offset: c.offset + cut, dur: c.dur - cut };
  c.dur = cut; project.clips.push(b); selClip = b.id; persist(); renderTracks(); say("Clip geschnitten – beide Teile lassen sich jetzt einzeln verschieben.");
  if (playing) restartPlay();
}
const fadeLen = () => Math.max(0.1, Math.min(8, +$("#fade-len").value || 1));
function fadeClip(which) {
  const c = selClip && getClip(selClip); if (!c) return say("Wähle zuerst einen Clip aus.");
  const key = which === "in" ? "fadeIn" : "fadeOut", L = Math.min(fadeLen(), c.dur);
  c[key] = c[key] === L ? 0 : L; persist(); renderTracks(); if (playing) restartPlay();
  say(c[key] ? (which === "in" ? "Einblenden" : "Ausblenden") + " gesetzt." : "Blende entfernt.");
}
function crossfadeNext() {
  const c = selClip && getClip(selClip); if (!c) return say("Wähle zuerst den Clip aus, der ausgeblendet werden soll.");
  const next = project.clips.filter((o) => o !== c && o.track === c.track && o.start > c.start + 0.001).sort((a, b) => a.start - b.start)[0];
  if (!next) return say("Auf dieser Spur folgt kein weiterer Clip. Füge einen zweiten Clip hinter diesen ein.");
  const L = Math.min(fadeLen(), c.dur * 0.9, next.dur * 0.9);
  next.start = Math.max(0, +(c.start + c.dur - L).toFixed(3)); selClip = next.id;
  persist(); renderTracks(); if (playing) restartPlay();
  say(`Die beiden Clips liegen jetzt ${L.toFixed(1)} s übereinander: der erste wird leiser, der zweite lauter.`);
}
function dupClip() {
  const c = selClip && getClip(selClip); if (!c) return say("Wähle zuerst einen Clip aus.");
  const n = { ...c, id: uid(), start: c.start + c.dur + 0.1 }; project.clips.push(n); selClip = n.id; persist(); renderTracks(); say("Clip kopiert.");
}

// ---------- Playback ----------
let master, trackGains = [];
// Fades: a clip fades in / out by its own settings, and automatically crossfades
// (equal-power) wherever it overlaps another clip on the same track.
function effFades(cl) {
  let fi = cl.fadeIn || 0, fo = cl.fadeOut || 0; const end = cl.start + cl.dur;
  for (const o of project.clips) {
    if (o === cl || o.track !== cl.track) continue; const oend = o.start + o.dur;
    if (o.start > cl.start + 0.001 && o.start < end) fo = Math.max(fo, Math.min(end, oend) - o.start);
    if (cl.start > o.start + 0.001 && cl.start < oend) fi = Math.max(fi, Math.min(end, oend) - cl.start);
  }
  const sum = fi + fo; if (sum > cl.dur) { fi *= cl.dur / sum; fo *= cl.dur / sum; }
  return [fi, fo];
}
// Pitch shift that keeps the speed: two crossfading read taps whose delay sweeps through a short window.
const fxBufCache = new Map();
function pitchBuffer(key, b, r) {
  const ck = key + "|" + r; if (fxBufCache.has(ck)) return fxBufCache.get(ck);
  const x = b.getChannelData(0), n = x.length, y = new Float32Array(n), W = Math.max(64, Math.floor(0.05 * b.sampleRate));
  const at = (t) => { if (t < 0 || t >= n - 1) return 0; const i = Math.floor(t), f = t - i; return x[i] * (1 - f) + x[i + 1] * f; };
  for (let i = 0; i < n; i++) {
    let p1 = ((i * (1 - r)) / W) % 1; if (p1 < 0) p1 += 1;
    const p2 = (p1 + 0.5) % 1, w1 = Math.sin(Math.PI * p1) ** 2, w2 = Math.sin(Math.PI * p2) ** 2;
    y[i] = at(i - p1 * W) * w1 + at(i - p2 * W) * w2;
  }
  const out = getCtx().createBuffer(1, n, b.sampleRate); out.copyToChannel(y, 0); fxBufCache.set(ck, out); return out;
}
function playBuffer(cl) {
  const b = clipSrcBuffer(cl); if (!b) return null;
  const r = fxPitch(project.tracks[cl.track]); return r === 1 ? b : pitchBuffer(cl.src, b, r);
}
function scheduleClip(c, dest, cl, when0, from, level, rate = 1) {
  const b = playBuffer(cl); if (!b) return null; const end = cl.start + cl.dur; if (end <= from) return null;
  const skip = Math.max(0, from - cl.start), len = cl.dur - skip; if (len < 0.002) return null;
  const t0 = when0 + Math.max(0, cl.start - from);
  const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; const g = c.createGain(); s.connect(g); g.connect(dest);
  const wall = len / rate;
  const [fi, fo] = effFades(cl), base = (cl.gain ?? 1) * level;
  if (fi > 0 || fo > 0) {
    const n = Math.max(2, Math.min(2000, Math.ceil(wall * 100))), curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = skip + (len * i) / (n - 1); let v = base;
      if (fi > 0 && t < fi) v *= Math.sin((Math.PI / 2) * (t / fi));
      if (fo > 0 && t > cl.dur - fo) v *= Math.cos((Math.PI / 2) * ((t - (cl.dur - fo)) / fo));
      curve[i] = v;
    }
    g.gain.setValueCurveAtTime(curve, t0, wall);
  } else g.gain.value = base;
  s.start(t0, cl.offset + skip, len); return s;
}
// Per-track effect chain. Returns the node the track's clips connect to.
function fxInput(c, t, dest, list) {
  if (t.fx === "robot") {
    const inp = c.createGain(), dry = c.createGain(), ring = c.createGain(), wet = c.createGain(), osc = c.createOscillator();
    dry.gain.value = 0.25; ring.gain.value = 0; wet.gain.value = 1.2; osc.type = "sine"; osc.frequency.value = 55;
    osc.connect(ring.gain); inp.connect(dry); dry.connect(dest); inp.connect(ring); ring.connect(wet); wet.connect(dest);
    osc.start(); list.push(osc); return inp;
  }
  if (t.fx === "echo") {
    const inp = c.createGain(), dly = c.createDelay(1), fb = c.createGain(), wet = c.createGain();
    dly.delayTime.value = 0.3; fb.gain.value = 0.45; wet.gain.value = 0.6;
    inp.connect(dest); inp.connect(dly); dly.connect(fb); fb.connect(dly); dly.connect(wet); wet.connect(dest);
    return inp;
  }
  return dest;
}
function buildGraph(c, when0, from) {
  master = c.createGain(); master.connect(c.destination);
  trackGains = project.tracks.map((t) => { const g = c.createGain(); g.gain.value = trackLevel(t); g.connect(master); return g; });
  const out = [];
  const inputs = project.tracks.map((t, i) => fxInput(c, t, trackGains[i], out));
  project.clips.forEach((cl) => { const s = scheduleClip(c, inputs[cl.track], cl, when0, from, 1); if (s) out.push(s); });
  return out;
}
function applyTrackGain() { project.tracks.forEach((t, i) => { if (trackGains[i]) trackGains[i].gain.setTargetAtTime(trackLevel(t), getCtx().currentTime, 0.015); }); }
async function play() {
  const c = getCtx(); await c.resume(); stopSources(); playFrom = pos; playStart = c.currentTime + 0.05;
  sources = buildGraph(c, playStart, playFrom); playing = true; $("#btn-play").textContent = "❚❚"; $("#btn-play").setAttribute("aria-label", "Pause"); tick();
}
function stopSources() { sources.forEach((s) => { try { s.stop(); } catch {} }); sources = []; try { master?.disconnect(); } catch {} }
function pause() { if (!playing) return; pos = Math.max(0, getCtx().currentTime - playStart + playFrom); playing = false; stopSources(); cancelAnimationFrame(rafId); $("#btn-play").textContent = "▶"; $("#btn-play").setAttribute("aria-label", "Abspielen"); setPos(pos); }
function stop() { if (playing) { playing = false; stopSources(); cancelAnimationFrame(rafId); } if ($("#btn-play")) { $("#btn-play").textContent = "▶"; $("#btn-play").setAttribute("aria-label", "Abspielen"); } if (project) setPos(0); }
function restartPlay() { pause(); play(); }
function tick() {
  pos = getCtx().currentTime - playStart + playFrom; if (pos < 0) pos = playFrom;
  const end = Math.max(0, ...project.clips.map((c) => c.start + c.dur));
  if (pos >= end + (project.tracks.some((t) => t.fx === "echo") ? 1.5 : 0.2)) { stop(); setPos(0); return; }
  updatePlayhead(); rafId = requestAnimationFrame(tick);
}
function setPos(s) { pos = Math.max(0, s); if (playing) { playFrom = pos; playStart = getCtx().currentTime + 0.02; stopSources(); sources = buildGraph(getCtx(), playStart, playFrom); } updatePlayhead(); }
function updatePlayhead() { $("#playhead").style.left = LABEL_W + pos * pxPerSec + "px"; $("#time").textContent = fmt(pos); }

// ---------- Recording ----------
let rec = null;
async function toggleRec() {
  const btn = $("#btn-rec");
  if (rec) { rec.mr.stop(); return; }
  if (!project) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return say("Dieser Browser erlaubt keine Aufnahme. Bitte Chrome, Edge, Firefox oder Safari nutzen (über localhost oder https).");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return say("Kein Mikrofon-Zugriff. Bitte erlaube das Mikrofon in der Adressleiste."); }
  pause();
  const c = getCtx(); await c.resume();
  const mr = new MediaRecorder(stream), chunks = [];
  const an = c.createAnalyser(); an.fftSize = 1024; c.createMediaStreamSource(stream).connect(an); // meter only, not routed to the speakers
  const startPos = pos, ti = selTrack, t0 = performance.now(), peaks = [], tbuf = new Float32Array(an.fftSize);
  const lane = document.querySelectorAll(".lane")[ti];
  const live = document.createElement("div"); live.className = "clip live"; live.innerHTML = '<canvas></canvas><span class="lbl">● Aufnahme …</span>'; lane.append(live);
  const cv = $("canvas", live);
  rec = { mr, raf: 0 }; btn.classList.add("rec-on"); btn.textContent = "■ Stopp (R)";
  const loop = () => {
    if (!rec) return;
    an.getFloatTimeDomainData(tbuf); let mx = 0; for (let i = 0; i < tbuf.length; i++) mx = Math.max(mx, Math.abs(tbuf[i])); peaks.push(mx);
    const el = (performance.now() - t0) / 1000; pos = startPos + el;
    const w = Math.max(2, Math.floor(el * pxPerSec)); live.style.left = startPos * pxPerSec + "px"; live.style.width = w + "px";
    cv.width = Math.min(w, 16000); cv.height = live.clientHeight || 60; const g = cv.getContext("2d"); g.fillStyle = "#fff";
    for (let x = 0; x < cv.width; x++) { const pk = peaks[Math.min(peaks.length - 1, Math.floor((x / cv.width) * peaks.length))] || 0; const h = Math.max(2, Math.min(1, pk * 3) * cv.height * 0.9); g.fillRect(x, (cv.height - h) / 2, 1, h); }
    const need = LABEL_W + (pos + 6) * pxPerSec; if (need > parseFloat($("#timeline").style.width || 0)) $("#timeline").style.width = need + "px";
    const sc = $("#tl-scroll"), px = LABEL_W + pos * pxPerSec; if (px > sc.scrollLeft + sc.clientWidth - 60) sc.scrollLeft = px - sc.clientWidth + 120;
    updatePlayhead(); say("Aufnahme läuft … " + el.toFixed(1) + " s – mit R oder „Stopp“ beenden");
    rec.raf = requestAnimationFrame(loop);
  };
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.onstop = async () => {
    cancelAnimationFrame(rec?.raf); stream.getTracks().forEach((t) => t.stop()); btn.classList.remove("rec-on"); btn.textContent = "● Aufnehmen (R)"; rec = null; live.remove();
    try {
      const ab = await new Blob(chunks, { type: mr.mimeType }).arrayBuffer(); const buf = await getCtx().decodeAudioData(ab);
      const id = uid(), data = buf.getChannelData(0), wav = wavEncode(data, buf.sampleRate), rb = getCtx().createBuffer(1, data.length, buf.sampleRate); rb.copyToChannel(data, 0);
      buffers.set("rec:" + id, rb); await dbPut(id, wav);
      const name = "Aufnahme " + (project.recs.length + 1); project.recs.push({ id, name, dur: buf.duration }); renderRecordings();
      await addClip("rec:" + id, name, "#6bb38a", startPos, ti); setPos(startPos + buf.duration);
    } catch { say("Die Aufnahme konnte nicht verarbeitet werden."); renderTracks(); }
  };
  mr.start(); loop();
}

// ---------- Export ----------
async function exportWav() {
  const end = Math.max(0, ...project.clips.map((c) => c.start + c.dur)); if (!end) return say("Es gibt noch nichts zu speichern – füge Clips ein.");
  const tail = project.tracks.some((t) => t.fx === "echo") ? 2 : 0.2;
  say("Exportiere …"); const off = new OfflineAudioContext(1, Math.ceil((end + tail) * SR), SR);
  const m = off.createGain(); m.connect(off.destination);
  const offOsc = []; const offIn = project.tracks.map((t) => fxInput(off, t, m, offOsc));
  project.clips.forEach((cl) => { const t = project.tracks[cl.track]; if (t.mute) return; scheduleClip(off, offIn[cl.track], cl, 0, 0, trackLevel(t)); });
  const out = await off.startRendering(); const blob = new Blob([wavEncode(out.getChannelData(0), SR)], { type: "audio/wav" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (project.name || "hoerspiel").replace(/[^\w\-äöüß ]+/gi, "_") + ".wav"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); say("Gespeichert als WAV-Datei.");
}

// ---------- Wiring ----------
$("#btn-home").onclick = () => { persist(); renderHome(); };
$("#btn-play").onclick = () => (playing ? pause() : play());
$("#btn-stop").onclick = () => stop();
$("#btn-rec").onclick = toggleRec;
$("#btn-split").onclick = splitClip;
$("#btn-dup").onclick = dupClip;
$("#btn-xclip").onclick = crossfadeNext;
$("#btn-addtrack").onclick = addTrack;
$("#btn-fin").onclick = () => fadeClip("in");
$("#btn-fout").onclick = () => fadeClip("out");
$("#btn-del").onclick = delClip;
$("#btn-export").onclick = exportWav;
$("#project-name").oninput = (e) => { project.name = e.target.value || "Mein Hörspiel"; persist(); };
$("#zoom").oninput = (e) => { pxPerSec = +e.target.value; renderTracks(); };
$("#ruler").onclick = (e) => setPos((e.clientX - $("#ruler").getBoundingClientRect().left) / pxPerSec);
addEventListener("keydown", (e) => {
  if ($("#editor").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement.tagName;
  if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
  if (e.key === "r" || e.key === "R") { e.preventDefault(); toggleRec(); return; }
  if (tag === "BUTTON") return;
  if (e.code === "Space") { e.preventDefault(); playing ? pause() : play(); }
  if (e.key === "s" || e.key === "S") splitClip();
});
$("#btn-lib").onclick = () => { const p = $("#library-panel"); p.hidden = !p.hidden; $(".ed-main").classList.toggle("lib-open", !p.hidden); $("#btn-lib").textContent = p.hidden ? "🎙 Aufnahmen" : "✕ Aufnahmen schließen"; };
renderHome();
