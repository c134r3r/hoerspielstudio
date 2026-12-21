// c134r3rs Aufnahmebutze – runs fully in the browser, no network needed.
// Projects live in localStorage, recordings in IndexedDB.

const $ = (s, r = document) => r.querySelector(s);
const SR = 44100;
const TRACK_COUNT = 4;
const TRACK_COLORS = ["#4fc3d9", "#f2b84b", "#4aa3a0", "#6bb38a"];
const LABEL_W = 150;
const TRACK_H = 102;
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
    const r = indexedDB.open("aa-recordings", 2);
    r.onupgradeneeded = () => { for (const n of ["rec", "dir"]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  } catch { res(null); }
});
// store "rec": WAV bytes per recording id; store "dir": linked project folder (FileSystemDirectoryHandle) per project id
async function dbOp(store, mode, fn) { const db = await dbp; if (!db) return null; return new Promise((r) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => r(q?.result ?? null); t.onerror = t.onabort = () => r(null); }); }
const dbPut = (key, val, store = "rec") => dbOp(store, "readwrite", (o) => o.put(val, key));
const dbGet = (key, store = "rec") => dbOp(store, "readonly", (o) => o.get(key));
const dbDel = (key, store = "rec") => dbOp(store, "readwrite", (o) => o.delete(key));

function wavEncode(chan, rate, chanR) { // 16-bit PCM; mono, or stereo when a right channel is given
  const ch = chanR ? 2 : 1, n = chan.length, buf = new ArrayBuffer(44 + n * 2 * ch), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2 * ch, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2 * ch, true); v.setUint16(32, 2 * ch, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2 * ch, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, (c ? chanR : chan)[i])); v.setInt16(44 + (i * ch + c) * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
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

function persist() { if (!project) return; project.updated = Date.now(); const i = projects.findIndex((p) => p.id === project.id); if (i < 0) projects.unshift(project); else projects[i] = project; saveProjects(projects); autosaveFolder(); }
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
    $("[data-d]", t).onclick = async () => { if (!confirm(`„${p.name}“ wirklich löschen?`)) return; for (const r of p.recs || []) await dbDel(r.id); await dbDel(p.id, "dir"); projects = projects.filter((x) => x.id !== p.id); saveProjects(projects); renderHome(); };
    g.append(t);
  });
}
function newProject() { return { id: uid(), name: "Mein Hörspiel", tracks: Array.from({ length: TRACK_COUNT }, () => ({ vol: 1, pan: 0, mute: false, fx: "none" })), clips: [], recs: [], updated: Date.now() }; }

async function openProject(p) {
  getCtx();
  project = p; selClip = null; selTrack = 0; pos = 0;
  p.tracks.forEach((t) => { if (!t.fx) t.fx = "none"; });
  for (const r of p.recs || []) { if (!buffers.has("rec:" + r.id)) { const ab = await dbGet(r.id); if (ab) buffers.set("rec:" + r.id, await wavDecode(ab)); } }
  p.clips = p.clips.filter((c) => !!buffers.get(c.src));
  $("#home").hidden = true; $("#editor").hidden = false;
  $("#project-name").value = p.name;
  renderRecordings(); renderTracks(); renderRuler(); setPos(0); say(""); showFolder();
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
    row.innerHTML = `<div class="track-head"><div class="row1"><input class="tname" type="text" maxlength="24" spellcheck="false" title="Spurname – zum Umbenennen anklicken" aria-label="Name von Spur ${ti + 1}"><button type="button" class="rm" title="Spur entfernen" aria-label="Spur ${ti + 1} entfernen">✕</button></div><div class="row2"><button type="button" class="mute ${t.mute ? "on" : ""}">${t.mute ? "Stumm" : "Ton an"}</button><select class="fxsel" title="Effekt für diese Spur" aria-label="Effekt Spur ${ti + 1}">${FX_LIST.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></div><input type="range" min="0" max="1" step="0.05" value="${t.vol}" title="Lautstärke" aria-label="Lautstärke Spur ${ti + 1}"><div class="row3"><span aria-hidden="true">L</span><input type="range" class="pan" min="-1" max="1" step="0.05" value="${t.pan || 0}" title="Position links/rechts – Doppelklick: Mitte" aria-label="Position Spur ${ti + 1}: links bis rechts"><span aria-hidden="true">R</span></div></div><div class="lane"></div>`;
    const [mb, vr, pr] = [$("button.mute", row), $("input[type=range]", row), $("input.pan", row)];
    const tn = $("input.tname", row); tn.value = t.name || ""; tn.placeholder = "Spur " + (ti + 1);
    tn.onclick = (e) => e.stopPropagation(); tn.onfocus = () => { selTrack = ti; document.querySelectorAll(".track").forEach((r, k) => r.classList.toggle("sel", k === ti)); };
    tn.oninput = () => { t.name = tn.value.trim(); persist(); };
    tn.onkeydown = (e) => { if (e.key === "Enter" || e.key === "Escape") tn.blur(); };
    const fxs = $("select.fxsel", row); fxs.value = t.fx; fxs.onclick = (e) => e.stopPropagation(); fxs.onchange = () => { t.fx = fxs.value; persist(); renderTracks(); if (playing) restartPlay(); say(t.fx === "none" ? "Effekt entfernt." : "Effekt gesetzt: " + FX_LIST.find((f) => f[0] === t.fx)[1]); };
    const rm = $("button.rm", row); rm.onclick = (e) => { e.stopPropagation(); removeTrack(ti); };
    mb.onclick = (e) => { e.stopPropagation(); t.mute = !t.mute; persist(); renderTracks(); if (playing) restartPlay(); };
    vr.oninput = () => { t.vol = +vr.value; persist(); applyTrackGain(); };
    vr.onclick = (e) => e.stopPropagation();
    pr.onclick = (e) => e.stopPropagation(); pr.oninput = () => { t.pan = +pr.value; persist(); applyTrackGain(); };
    pr.ondblclick = () => { pr.value = 0; pr.oninput(); };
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
  project.tracks.push({ vol: 1, pan: 0, mute: false, fx: "none" }); selTrack = project.tracks.length - 1;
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
// Left/right balance for a mono track: centre keeps full level on both sides, moving to one side fades the other.
function panStage(c, dest, pan) {
  const inp = c.createGain(), l = c.createGain(), r = c.createGain(), mg = c.createChannelMerger(2);
  inp.connect(l); inp.connect(r); l.connect(mg, 0, 0); r.connect(mg, 0, 1); mg.connect(dest);
  const set = (p, smooth) => { const L = 1 - Math.max(0, p), R = 1 + Math.min(0, p), t = c.currentTime; if (smooth) { l.gain.setTargetAtTime(L, t, 0.015); r.gain.setTargetAtTime(R, t, 0.015); } else { l.gain.value = L; r.gain.value = R; } };
  set(pan || 0, false);
  return { input: inp, set };
}
let trackPans = [];
function buildGraph(c, when0, from) {
  master = c.createGain(); master.connect(c.destination);
  trackPans = project.tracks.map((t) => panStage(c, master, t.pan));
  trackGains = project.tracks.map((t, i) => { const g = c.createGain(); g.gain.value = trackLevel(t); g.connect(trackPans[i].input); return g; });
  const out = [];
  const inputs = project.tracks.map((t, i) => fxInput(c, t, trackGains[i], out));
  project.clips.forEach((cl) => { const s = scheduleClip(c, inputs[cl.track], cl, when0, from, 1); if (s) out.push(s); });
  return out;
}
function applyTrackGain() { project.tracks.forEach((t, i) => { if (trackGains[i]) trackGains[i].gain.setTargetAtTime(trackLevel(t), getCtx().currentTime, 0.015); trackPans[i]?.set(t.pan || 0, true); }); }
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
async function renderMix() {
  const end = Math.max(0, ...project.clips.map((c) => c.start + c.dur)); if (!end) { say("Es gibt noch nichts zu speichern – füge Clips ein."); return null; }
  const tail = project.tracks.some((t) => t.fx === "echo") ? 2 : 0.2;
  say("Exportiere …"); const off = new OfflineAudioContext(2, Math.ceil((end + tail) * SR), SR);
  const m = off.createGain(); m.connect(off.destination);
  const offOsc = []; const offIn = project.tracks.map((t) => fxInput(off, t, panStage(off, m, t.pan).input, offOsc));
  project.clips.forEach((cl) => { const t = project.tracks[cl.track]; if (t.mute) return; scheduleClip(off, offIn[cl.track], cl, 0, 0, trackLevel(t)); });
  const out = await off.startRendering(); return [out.getChannelData(0), out.getChannelData(1)]; // stereo: [left, right]
}
function download(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
async function exportWav() {
  const mix = await renderMix(); if (!mix) return;
  download(new Blob([wavEncode(mix[0], SR, mix[1])], { type: "audio/wav" }), safeName() + ".wav"); say("Gespeichert als WAV-Datei (Stereo).");
}
// MP3 with 320 kbit/s (LAME via lamejs; loaded on first use, inlined in the offline file)
function loadLame() {
  if (window.lamejs?.Mp3Encoder) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = "vendor/lame.min.js"; s.onload = res; s.onerror = () => rej(new Error("MP3-Encoder konnte nicht geladen werden.")); document.head.append(s); });
}
async function exportMp3() {
  const mix = await renderMix(); if (!mix) return;
  try {
    say("Erzeuge MP3 …"); await loadLame();
    const pcm = mix.map((d) => { const o = new Int16Array(d.length); for (let i = 0; i < d.length; i++) { const x = Math.max(-1, Math.min(1, d[i])); o[i] = x < 0 ? x * 0x8000 : x * 0x7fff; } return o; });
    const enc = new lamejs.Mp3Encoder(2, SR, 320), parts = [], step = 1152 * 20;
    for (let i = 0; i < pcm[0].length; i += step) { const b = enc.encodeBuffer(pcm[0].subarray(i, i + step), pcm[1].subarray(i, i + step)); if (b.length) parts.push(b); if (i % (step * 20) === 0) await new Promise((r) => setTimeout(r)); }
    parts.push(enc.flush());
    const blob = new Blob(parts, { type: "audio/mpeg" }); download(blob, safeName() + ".mp3");
    say("Gespeichert als MP3 (Stereo, 320 kbit/s, " + (blob.size / 1048576).toFixed(1) + " MB statt " + ((mix[0].length * 4 + 44) / 1048576).toFixed(1) + " MB als WAV).");
  } catch (e) { say(e.message || "Der MP3-Export ist fehlgeschlagen."); }
}

// ---------- Projekt speichern & laden ----------
// A project = one file "projekt.hoerspiel.json" + the recordings as "aufnahmen/<id>.wav".
// Chrome/Edge: link a folder once; wavs and project file are then written there automatically.
// Other browsers: "Speichern" downloads a single .hoerspiel file (a zip with the same structure).
const PROJECT_FILE = "projekt.hoerspiel.json", REC_DIR = "aufnahmen";
const hasFS = typeof window.showDirectoryPicker === "function";
const dirs = new Map(); // project id -> directory handle
const safeName = () => (project?.name || "hoerspiel").replace(/[äöüÄÖÜß]/g, (c) => ({ ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" })[c]).replace(/[^\w\- ]+/g, "_"); // ASCII only: safe file name everywhere
const recPath = (id) => `${REC_DIR}/${id}.wav`;
const projectJson = (p) => JSON.stringify({ format: "hoerspiel-1", ...p, recs: p.recs.map((r) => ({ ...r, file: recPath(r.id) })) }, null, 1);
async function recWav(id) { return (await dbGet(id)) || (buffers.has("rec:" + id) ? wavEncode(buffers.get("rec:" + id).getChannelData(0), buffers.get("rec:" + id).sampleRate) : null); }

async function fsPath(dir, path, create) { const parts = path.split("/"); let d = dir; for (const n of parts.slice(0, -1)) d = await d.getDirectoryHandle(n, { create }); return d.getFileHandle(parts.at(-1), { create }); }
async function fsWrite(dir, path, data) { const w = await (await fsPath(dir, path, true)).createWritable(); await w.write(data); await w.close(); }
async function fsRead(dir, path) { return (await (await fsPath(dir, path, false)).getFile()).arrayBuffer(); }
const fsHas = (dir, path) => fsPath(dir, path, false).then(() => true, () => false);

async function dirFor(id, interactive, pick) {
  let h = dirs.get(id) || (await dbGet(id, "dir"));
  if (h && !pick) {
    let perm = await h.queryPermission({ mode: "readwrite" });
    if (perm !== "granted" && interactive) perm = await h.requestPermission({ mode: "readwrite" });
    if (perm === "granted") { dirs.set(id, h); return h; }
  }
  if (!interactive) return null;
  h = await showDirectoryPicker({ mode: "readwrite", id: "hoerspiel" });
  dirs.set(id, h); await dbPut(id, h, "dir");
  return h;
}
async function showFolder() {
  const el = $("#folder-label"); if (!el || !project) return;
  const h = dirs.get(project.id) || (hasFS ? await dbGet(project.id, "dir") : null);
  const ok = h && (await h.queryPermission({ mode: "readwrite" }).catch(() => "denied")) === "granted";
  el.textContent = h ? "📁 " + h.name + (ok ? "" : " (zum Fortfahren „Speichern“ klicken)") : "";
  el.title = h ? "Projektordner: Aufnahmen und Projektdatei werden hier automatisch gespeichert" : "";
}
// Writes missing wavs and the project file into the linked folder. interactive=true may ask for the folder.
async function syncFolder(interactive, pick) {
  if (!project || !hasFS) return false;
  const p = project;
  try {
    const dir = await dirFor(p.id, interactive, pick); if (!dir) return false;
    for (const r of p.recs) { if (await fsHas(dir, recPath(r.id))) continue; const wav = await recWav(r.id); if (wav) await fsWrite(dir, recPath(r.id), wav); }
    await fsWrite(dir, PROJECT_FILE, projectJson(p));
    if (project === p) showFolder();
    return true;
  } catch (e) { if (e?.name !== "AbortError") say("Der Ordner konnte nicht beschrieben werden (" + (e?.message || e) + ")."); return false; }
}
let saveTimer = 0, saveChain = Promise.resolve();
function autosaveFolder() {
  if (!hasFS || !project) return;
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveChain = saveChain.then(() => syncFolder(false)); }, 700);
}

const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u) => { let c = -1; for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function zipStore(files) { // uncompressed zip: wavs are not worth compressing
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    parts.push(h, nm, f.data); cen.push(c, nm); off += 30 + nm.length + n;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cen.reduce((a, x) => a + x.byteLength, 0), true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, e], { type: "application/zip" });
}
async function unzip(ab) {
  const v = new DataView(ab), u = new Uint8Array(ab), dec = new TextDecoder(), out = new Map();
  let e = ab.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("kein Zip");
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const ds = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true); let data = u.subarray(ds, ds + cs);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    else if (method !== 0) throw new Error("Zip-Methode " + method);
    out.set(name, data);
  }
  return out;
}
async function saveBundle() {
  const files = [{ name: PROJECT_FILE, data: new TextEncoder().encode(projectJson(project)) }];
  for (const r of project.recs) { const wav = await recWav(r.id); if (wav) files.push({ name: recPath(r.id), data: new Uint8Array(wav) }); }
  const a = document.createElement("a"); a.href = URL.createObjectURL(zipStore(files)); a.download = safeName() + ".hoerspiel"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  say("Projektdatei „" + a.download + "“ heruntergeladen (enthält alle Aufnahmen).");
}
async function saveProject() {
  if (!project) return; persist();
  if (hasFS) {
    if (await syncFolder(true)) return say("Gespeichert: Projektdatei und Aufnahmen liegen im Ordner „" + (dirs.get(project.id)?.name || "") + "“.");
    if (!$("#folder-label").textContent && !$("#status").textContent.startsWith("Der Ordner")) return say("Speichern abgebrochen – es wurde kein Ordner gewählt.");
  }
  await saveBundle();
}

// Loads a project (JSON object) whose wavs are delivered by getWav(id) -> ArrayBuffer.
async function importProject(p, getWav) {
  if (!p || !Array.isArray(p.tracks) || !Array.isArray(p.clips)) throw new Error("Das ist keine Hörspiel-Projektdatei.");
  p.id = /^[\w-]+$/.test(p.id || "") ? p.id : uid(); p.recs = (p.recs || []).filter((r) => /^[\w-]+$/.test(r.id || "")); p.name = String(p.name || "Mein Hörspiel").slice(0, 40);
  let missing = 0;
  for (const r of p.recs) {
    const ab = await getWav(r.id).catch(() => null);
    if (!ab) { missing++; continue; }
    await dbPut(r.id, ab); buffers.set("rec:" + r.id, await wavDecode(ab));
  }
  projects = projects.filter((x) => x.id !== p.id); projects.unshift(p); saveProjects(projects);
  return missing;
}
async function openFolder() {
  let dir; try { dir = await showDirectoryPicker({ mode: "readwrite", id: "hoerspiel" }); } catch { return; }
  try {
    const p = JSON.parse(new TextDecoder().decode(await fsRead(dir, PROJECT_FILE).catch(() => { throw new Error("In diesem Ordner liegt keine Projektdatei (" + PROJECT_FILE + ")."); })));
    getCtx(); const missing = await importProject(p, (id) => fsRead(dir, recPath(id)));
    dirs.set(p.id, dir); await dbPut(p.id, dir, "dir"); await openProject(p);
    if (missing) say(missing + " Aufnahme(n) fehlen im Ordner – die zugehörigen Clips wurden ausgelassen.");
  } catch (e) { alert(e.message || "Das Projekt konnte nicht geladen werden."); }
}
async function openFile(file) {
  try {
    const z = await unzip(await file.arrayBuffer()); const pj = z.get(PROJECT_FILE); if (!pj) throw new Error("Das ist keine Hörspiel-Projektdatei.");
    const p = JSON.parse(new TextDecoder().decode(pj));
    getCtx(); const missing = await importProject(p, async (id) => z.get(recPath(id))?.slice().buffer);
    await openProject(p);
    if (missing) say(missing + " Aufnahme(n) fehlen in der Datei – die zugehörigen Clips wurden ausgelassen.");
  } catch (e) { alert(e.message || "Die Datei konnte nicht geladen werden."); }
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
$("#btn-mp3").onclick = exportMp3;
$("#btn-save").onclick = saveProject;
$("#btn-savefile").onclick = () => { persist(); saveBundle(); };
$("#btn-folder").onclick = async () => { if (await syncFolder(true, true)) say("Projektordner „" + dirs.get(project.id).name + "“ gewählt – alles wird jetzt automatisch dort gespeichert."); };
$("#btn-openfolder").onclick = openFolder;
$("#file-open").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) openFile(f); };
$("#btn-openfile").onclick = () => $("#file-open").click();
for (const el of document.querySelectorAll("[data-fs]")) el.hidden = !hasFS;
if (location.protocol === "file:") $("#dl-app").hidden = true;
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
