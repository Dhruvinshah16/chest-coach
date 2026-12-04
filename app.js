// Chest Coach Trainer — live pose-based form coach. Runs fully on-device (MediaPipe Pose Landmarker).
import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem("cc." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("cc." + k, JSON.stringify(v)); } catch {} },
};

/* ---------------- exercises ---------------- */
// kind: reps | hold | press.  ref: lower body point for the body line (ankle or knee).
const EX = {
  palm:    { name: "Palm-press squeeze", kind: "press", tip: "Sit or stand. Press palms together hard in front of your chest. No camera needed.", setup: "Press your palms together at chest height and squeeze." },
  wall:    { name: "Wall push-up", kind: "reps", ref: "ankle", depth: 105, lock: 150, minDown: 0.7, tip: "Hands on a wall at shoulder height, feet an arm's length away.", setup: "Stand sideways to the camera, hands on the wall at shoulder height. Camera at waist height, 2–3 m away, your whole body visible." },
  wallhold:{ name: "Wall plank hold", kind: "hold", ref: "ankle", tip: "Arms straight on the wall, body leaning in one straight line.", setup: "Stand sideways to the camera, arms straight on the wall, body leaning in a straight line." },
  slowwall:{ name: "Slow wall push-up", kind: "reps", ref: "ankle", depth: 105, lock: 150, minDown: 2.2, tip: "Like a wall push-up, but take 3 seconds to go down.", setup: "Same as wall push-up. Lower yourself slowly — count three on the way down." },
  counter: { name: "Table / counter push-up", kind: "reps", ref: "ankle", depth: 100, lock: 150, minDown: 0.7, tip: "Hands on a sturdy kitchen counter or dining table edge.", setup: "Hands on the table edge, body straight. Camera at table height, sideways, 2–3 m away." },
  counterhold:{ name: "Table plank hold", kind: "hold", ref: "ankle", tip: "Arms straight on the table, body in one straight line.", setup: "Hands on the table edge, arms straight, body straight like a plank." },
  incline: { name: "Chair / bed push-up", kind: "reps", ref: "ankle", depth: 100, lock: 150, minDown: 0.7, tip: "Hands on a bed edge or a chair pushed against a wall.", setup: "Hands on the bed edge or a chair against the wall. Camera low, sideways, 2–3 m away." },
  inclinehold:{ name: "Chair plank hold", kind: "hold", ref: "ankle", tip: "Arms straight on the chair, body straight.", setup: "Hands on the chair, arms straight, body straight." },
  knee:    { name: "Knee push-up", kind: "reps", ref: "knee", depth: 95, lock: 150, minDown: 0.7, tip: "On the floor, knees down, hips in line with shoulders.", setup: "On the floor on your knees, sideways to the camera. Put the phone on the floor 2–3 m away." },
  negative:{ name: "Slow lowering push-up", kind: "reps", ref: "ankle", depth: 95, lock: 145, minDown: 2.2, negative: true, tip: "Start on toes, lower slowly for 3 seconds, then come up on your knees.", setup: "Push-up position on your toes, sideways to the camera, phone on the floor 2–3 m away." },
  full:    { name: "Push-up", kind: "reps", ref: "ankle", depth: 95, lock: 150, minDown: 0.7, tip: "Full push-up on toes. Chest to a fist above the floor.", setup: "Push-up position on your toes, sideways to the camera, phone on the floor 2–3 m away." },
};

const PHASES = {
  1: { name: "Wall stage", plan: [["palm", 3, 20], ["wall", 3, 8], ["wallhold", 2, 20]] },
  2: { name: "Table / counter stage", plan: [["palm", 2, 20], ["counter", 3, 8], ["slowwall", 2, 6], ["counterhold", 2, 20]] },
  3: { name: "Chair / bed stage", plan: [["palm", 2, 20], ["incline", 3, 8], ["knee", 2, 6], ["inclinehold", 2, 25]] },
  4: { name: "First real push-up", plan: [["knee", 3, 8], ["negative", 3, 4], ["full", 1, 3]] },
};

/* ---------------- settings ---------------- */
const S = Object.assign({ lang: "hi", phase: 1, rest: 60, cam: "user", model: "lite", count: true, debug: false }, store.get("settings", {}));
function saveSettings() { store.set("settings", S); }
{ // Chest Coach opens the trainer with ?phase=2&lang=gu so both stay in step
  const q = new URLSearchParams(location.search);
  if (PHASES[q.get("phase")]) S.phase = +q.get("phase");
  if (["hi", "gu", "hi+gu", "en"].includes(q.get("lang"))) S.lang = q.get("lang");
  if (q.has("phase") || q.has("lang")) { saveSettings(); history.replaceState(null, "", location.pathname); }
}

/* ---------------- voice ---------------- */
let CUES = {};
const audioCache = {};
let speaking = false, voiceQ = [];
const lastSaid = {};
function cueText(key) {
  const c = CUES[key]; if (!c) return "";
  if (S.lang === "hi+gu") return c.hi + "  ·  " + c.gu;
  return c[S.lang] || c.en;
}
function clip(lang, key) {
  const id = lang + "/" + key;
  if (!audioCache[id]) { const a = new Audio(`audio/${lang}/${key}.mp3`); a.preload = "auto"; audioCache[id] = a; }
  return audioCache[id];
}
function say(key, { gap = 4000, show = true, good = false, urgent = false } = {}) {
  const now = performance.now();
  if (lastSaid[key] && now - lastSaid[key] < gap) return;
  lastSaid[key] = now;
  const langs = S.lang === "hi+gu" ? (key.startsWith("n") ? ["hi"] : ["hi", "gu"]) : [S.lang];
  if (urgent) voiceQ = [];
  if (voiceQ.length > 3) voiceQ.splice(0, voiceQ.length - 2);
  langs.forEach((l) => voiceQ.push(clip(l, key)));
  if (show && !key.startsWith("n")) showCue(cueText(key), good);
  pump();
}
function pump() {
  if (speaking || !voiceQ.length) return;
  const a = voiceQ.shift(); speaking = true;
  a.currentTime = 0;
  const done = () => { speaking = false; a.onended = a.onerror = null; pump(); };
  a.onended = done; a.onerror = done;
  a.play().catch(done);
}
let cueTimer;
function showCue(text, good) {
  const b = $("cueBox"); b.textContent = text; b.className = "cue show" + (good ? " good" : "");
  clearTimeout(cueTimer); cueTimer = setTimeout(() => (b.className = "cue"), 3200);
}
function unlockAudio() { // mobile browsers need a tap before audio
  const a = clip(S.lang === "hi+gu" ? "hi" : S.lang, "n1"); a.muted = true;
  a.play().then(() => { a.pause(); a.muted = false; }).catch(() => { a.muted = false; });
}

/* ---------------- geometry ---------------- */
const L = { ear: [7, 8], sh: [11, 12], el: [13, 14], wr: [15, 16], hip: [23, 24], knee: [25, 26], ank: [27, 28] };
function angle(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180) / Math.PI;
}
const cross = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/* ---------------- pose ---------------- */
let landmarker = null, landmarkerModel = null;
async function loadModel() {
  if (landmarker && landmarkerModel === S.model) return;
  $("loadText").textContent = "Loading body tracking…";
  const files = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  const url = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${S.model}/float16/1/pose_landmarker_${S.model}.task`;
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: url, delegate }, runningMode: "VIDEO", numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
  try { landmarker = await PoseLandmarker.createFromOptions(files, opts("GPU")); }
  catch { landmarker = await PoseLandmarker.createFromOptions(files, opts("CPU")); }
  landmarkerModel = S.model;
}

/* ---------------- workout state ---------------- */
let queue = [], qi = 0, setNo = 0, session = null, cur = null;
let stream = null, running = false, lastVideoTime = -1;
let mode = "idle"; // setup | active | rest | idle
const video = $("video"), canvas = $("overlay"), ctx = canvas.getContext("2d");

function newSet() {
  return { reps: 0, partial: 0, scores: [], faults: {}, mins: [], downs: [], holdGood: 0, holdTotal: 0, t0: performance.now(), lastRep: performance.now() };
}
function fault(k) { cur.set.faults[k] = (cur.set.faults[k] || 0) + 1; }

// rep tracker state
let rep;
function resetRep() { rep = { phase: "up", min: 180, max: 0, tDown: 0, tBottom: 0, flags: new Set(), sagF: 0, pikeF: 0, headF: 0, frames: 0, sEl: null, sBody: null, sHead: null }; }

async function startWorkout(items) {
  queue = items.map(([ex, sets, target]) => ({ ex, sets, target }));
  qi = 0; setNo = 1;
  session = { start: Date.now(), phase: S.phase, lang: S.lang, items: [] };
  show("workout"); unlockAudio();
  $("loadBox").classList.add("on");
  try {
    if (!Object.keys(CUES).length) CUES = await (await fetch("cues.json")).json();
    if (queue.some((q) => EX[q.ex].kind !== "press")) {
      await startCamera();
      await loadModel();
    }
  } catch (e) {
    $("loadText").textContent = "Couldn't start the camera or tracking: " + (e.message || e) + ". Allow camera access and try again.";
    return;
  }
  $("loadBox").classList.remove("on");
  running = true; requestAnimationFrame(loop);
  beginExercise();
}

async function startCamera() {
  if (stream) return;
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: S.cam, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  video.srcObject = stream; await video.play();
  const mirror = S.cam === "user";
  video.classList.toggle("mirror", mirror); canvas.classList.toggle("mirror", mirror);
}
function stopCamera() { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; }

function beginExercise() {
  const q = queue[qi], ex = EX[q.ex];
  cur = { q, ex, set: newSet(), item: { ex: q.ex, name: ex.name, target: q.target, kind: ex.kind, sets: [] } };
  session.items.push(cur.item);
  $("exName").textContent = ex.name;
  updateSetInfo(); resetRep(); updateCounter();
  $("setupTitle").textContent = ex.name;
  $("setupText").textContent = ex.setup;
  $("visDot").className = ""; $("visText").textContent = ex.kind === "press" ? "No camera needed for this one" : "Looking for you…";
  $("setupBox").classList.add("on");
  $("btnEndSet").textContent = "End set";
  visOkSince = 0; mode = "setup";
  if (ex.kind !== "press") say("side", { gap: 0 });
}
function updateSetInfo() { $("setInfo").textContent = `Set ${setNo} / ${cur.q.sets}`; }
function updateCounter() {
  const ex = cur.ex, s = cur.set;
  if (ex.kind === "reps") {
    $("repNum").textContent = s.reps; $("repOf").textContent = "of " + cur.q.target;
    $("partialNum").textContent = s.partial ? `${s.partial} half rep${s.partial > 1 ? "s" : ""} (not counted)` : "";
  } else {
    const left = Math.max(0, Math.ceil(cur.q.target - (ex.kind === "hold" ? s.holdGood : s.holdTotal)));
    $("repNum").textContent = left; $("repOf").textContent = "seconds left"; $("partialNum").textContent = "";
  }
}
function beginSet() {
  $("setupBox").classList.remove("on");
  cur.set = newSet(); resetRep(); updateCounter(); updateSetInfo();
  mode = "active";
  say(setNo === 1 ? "start" : "next", { gap: 0, urgent: true });
  if (cur.ex.kind === "press") setTimeout(() => mode === "active" && say("press", { gap: 0 }), 1500);
  else if (cur.ex.kind === "reps" && setNo === 1) setTimeout(() => mode === "active" && say("breathe", { gap: 0 }), 1800);
}

function endSet() {
  if (mode !== "active") return;
  const s = cur.set, ex = cur.ex;
  const avg = s.scores.length ? Math.round(s.scores.reduce((a, b) => a + b, 0) / s.scores.length) : null;
  cur.item.sets.push({
    clean: s.reps, half: s.partial, score: avg, faults: s.faults,
    bottomAngle: s.mins.length ? Math.round(s.mins.reduce((a, b) => a + b, 0) / s.mins.length) : null,
    downSec: s.downs.length ? +(s.downs.reduce((a, b) => a + b, 0) / s.downs.length).toFixed(1) : null,
    holdSec: ex.kind !== "reps" ? Math.round(ex.kind === "hold" ? s.holdGood : s.holdTotal) : undefined,
  });
  say("set_done", { gap: 0, good: true, urgent: true });
  if (setNo < cur.q.sets) { setNo++; startRest(`Next: ${ex.name}, set ${setNo} of ${cur.q.sets}`, () => { updateSetInfo(); beginSet(); }); }
  else if (qi < queue.length - 1) { qi++; setNo = 1; const nx = EX[queue[qi].ex]; startRest(`Next: ${nx.name}`, beginExercise); }
  else finishSession();
}

let restTimer;
function startRest(nextText, then) {
  mode = "rest"; let left = S.rest;
  $("restNum").textContent = left; $("restNext").textContent = nextText; $("restBox").classList.add("on");
  setTimeout(() => say("rest", { gap: 0 }), 2200);
  clearInterval(restTimer);
  const finish = () => { clearInterval(restTimer); $("restBox").classList.remove("on"); then(); };
  restTimer = setInterval(() => { left--; $("restNum").textContent = left; if (left <= 3 && left > 0) say("n" + left, { gap: 0, show: false }); if (left <= 0) finish(); }, 1000);
  $("btnSkipRest").onclick = finish;
}

function finishSession() {
  mode = "idle"; running = false; stopCamera();
  setTimeout(() => say("done", { gap: 0, good: true }), 1600);
  session.end = Date.now();
  const hist = store.get("history", []); hist.unshift(session); store.set("history", hist.slice(0, 60));
  renderSummary(session); show("summary");
}
function quit() {
  clearInterval(restTimer); running = false; stopCamera(); mode = "idle";
  $("restBox").classList.remove("on"); $("setupBox").classList.remove("on");
  if (session && session.items.some((i) => i.sets.length)) { session.end = Date.now(); session.stoppedEarly = true; const h = store.get("history", []); h.unshift(session); store.set("history", h.slice(0, 60)); renderSummary(session); show("summary"); }
  else show("home");
}

/* ---------------- main loop ---------------- */
let lastT = performance.now();
function loop() {
  if (!running) return;
  const now = performance.now(), dt = Math.min(0.2, (now - lastT) / 1000); lastT = now;
  let lm = null;
  if (landmarker && stream && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const res = landmarker.detectForVideo(video, now);
    lm = res.landmarks && res.landmarks[0];
    draw(lm);
  }
  if (cur) tick(lm, dt, now);
  requestAnimationFrame(loop);
}

let visOkSince = 0, lostSince = 0;
function pick(lm) { // choose the side facing the camera
  const vis = (i) => lm[i].visibility ?? 0;
  const sum = (side) => ["sh", "el", "wr", "hip", "knee", "ank"].reduce((a, k) => a + vis(L[k][side]), 0);
  const side = sum(0) >= sum(1) ? 0 : 1;
  const W = video.videoWidth || 1000, H = video.videoHeight || 1000;
  const p = {}; for (const k in L) p[k] = { x: lm[L[k][side]].x * W, y: lm[L[k][side]].y * H, v: vis(L[k][side]) };
  return p;
}

function tick(lm, dt, now) {
  const ex = cur.ex;
  if (ex.kind === "press") {
    if (mode === "active") {
      cur.set.holdTotal += dt; updateCounter();
      const left = cur.q.target - cur.set.holdTotal;
      if (left < 6 && left > 5.5) say("hold", { gap: 3000 });
      if (left <= 0) endSet();
    }
    return;
  }
  if (!lm) { if (mode === "active" && stream && now - lostSince > 5000 && lostSince) say("visible", { gap: 8000 }); if (!lostSince) lostSince = now; return; }
  const p = pick(lm);
  const need = ["sh", "el", "wr", "hip", ex.ref === "knee" ? "knee" : "ank"];
  const visible = need.every((k) => p[k].v > 0.5);
  if (mode === "setup") {
    $("visDot").className = visible ? "ok" : "";
    $("visText").textContent = visible ? "I can see you. Tap “I'm ready” or just start." : "Move so your whole side is in the picture";
    if (visible) { if (!visOkSince) visOkSince = now; if (now - visOkSince > 1500) say("ready", { gap: 20000, good: true }); } else visOkSince = 0;
    return;
  }
  if (mode !== "active") return;
  if (!visible) { if (!lostSince) lostSince = now; if (now - lostSince > 2500) say("visible", { gap: 8000 }); return; }
  lostSince = 0;

  const base = p[ex.ref === "knee" ? "knee" : "ank"];
  const sm = (old, v) => (old == null ? v : old * 0.55 + v * 0.45);
  rep.sEl = sm(rep.sEl, angle(p.sh, p.el, p.wr));
  rep.sBody = sm(rep.sBody, angle(p.sh, p.hip, base));
  rep.sHead = sm(rep.sHead, angle(p.ear, p.sh, p.hip));
  const el = rep.sEl, bodyDev = 180 - rep.sBody;
  const hipSide = Math.sign(cross(p.sh, base, p.hip)), wrSide = Math.sign(cross(p.sh, base, p.wr));
  const sag = bodyDev > 17 && hipSide === wrSide, pike = bodyDev > 24 && hipSide !== wrSide;
  const headDown = rep.sHead < 138 && Math.sign(cross(p.sh, p.hip, p.ear)) === Math.sign(cross(p.sh, p.hip, p.wr));
  if (S.debug) $("debugBox").textContent = `elbow ${el.toFixed(0)}°\nbody  ${rep.sBody.toFixed(0)}° ${sag ? "SAG" : pike ? "PIKE" : "ok"}\nhead  ${rep.sHead.toFixed(0)}°\nphase ${rep.phase}`;

  if (ex.kind === "hold") {
    cur.set.holdTotal += dt;
    const armsOk = el > 135, ok = armsOk && !sag && !pike;
    if (ok) cur.set.holdGood += dt;
    if (sag) { say("hips_sag"); rep.flags.add("hips_sag"); }
    else if (pike) { say("hips_high"); rep.flags.add("hips_high"); }
    else if (!armsOk) say("lock_out", { gap: 6000 });
    const left = cur.q.target - cur.set.holdGood;
    if (left < 5.5 && left > 5) say("hold", { gap: 4000 });
    setScore(ok ? 100 : 40);
    updateCounter();
    if (left <= 0) { Object.keys(Object.fromEntries([...rep.flags].map((f) => [f, 1]))).forEach(fault); cur.set.scores.push(Math.round((cur.set.holdGood / Math.max(1, cur.set.holdTotal)) * 100)); endSet(); }
    return;
  }

  // ---- reps ----
  if (rep.phase === "up") {
    if (el >= ex.lock + 5 || !rep.tTop) rep.tTop = now; // last moment at the top
    if (el < ex.lock - 12) { rep.phase = "down"; rep.tDown = rep.tTop || now; rep.min = el; rep.max = 0; rep.flags.clear(); rep.sagF = rep.pikeF = rep.headF = rep.frames = 0; }
  }
  if (rep.phase === "down" || rep.phase === "rise") {
    rep.frames++;
    if (ex.negative && rep.phase === "rise") { /* coming up on knees is allowed */ }
    else if (sag) rep.sagF++; if (pike) rep.pikeF++; if (headDown) rep.headF++;
    if (rep.sagF === 8) { say("hips_sag"); rep.flags.add("hips_sag"); }
    if (rep.pikeF === 8) { say("hips_high"); rep.flags.add("hips_high"); }
    if (rep.headF === 10) { say("head", { gap: 8000 }); rep.flags.add("head"); }
  }
  if (rep.phase === "down") {
    if (el < rep.min) { rep.min = el; rep.tBottom = now; }
    if (el > rep.min + 15) { // started pushing up
      rep.phase = "rise"; rep.max = el;
      const downSec = (rep.tBottom - rep.tDown) / 1000;
      cur.set.downs.push(downSec); cur.set.mins.push(rep.min);
      if (rep.min > ex.depth) { rep.flags.add("go_lower"); say("go_lower", { gap: 2500, urgent: true }); }
      if (downSec < ex.minDown) { rep.flags.add("too_fast"); say("too_fast", { gap: 6000 }); }
    }
  } else if (rep.phase === "rise") {
    if (el > rep.max) rep.max = el;
    if (el >= ex.lock) completeRep(now, true);
    else if (rep.max - el > 18) { // went back down without locking out
      rep.flags.add("lock_out"); say("lock_out", { gap: 3000, urgent: true }); completeRep(now, false);
      rep.phase = "down"; rep.tDown = now; rep.min = el; rep.sagF = rep.pikeF = rep.headF = 0;
    }
  }
  if (cur.set.reps > 0 && now - cur.set.lastRep > 30000) endSet(); // walked away
}

function completeRep(now, lockedOut) {
  const f = rep.flags;
  let score = 100;
  if (f.has("go_lower")) score -= 30; if (!lockedOut || f.has("lock_out")) score -= 20;
  if (f.has("hips_sag") || f.has("hips_high")) score -= 30; if (f.has("too_fast")) score -= 10; if (f.has("head")) score -= 10;
  score = Math.max(0, score);
  f.forEach(fault);
  const clean = !f.has("go_lower") && lockedOut && !f.has("hips_sag") && !f.has("hips_high");
  const s = cur.set; s.scores.push(score); s.lastRep = now;
  if (clean) {
    s.reps++;
    if (S.count) say("n" + Math.min(20, s.reps), { gap: 0, show: false });
    if (score === 100 && s.reps % 3 === 0) say(s.reps % 6 === 0 ? "great" : "good", { gap: 5000, good: true });
    if (cur.q.target - s.reps === 3) setTimeout(() => say("last3", { gap: 0, show: true, good: true }), 700);
  } else s.partial++;
  setScore(score); updateCounter();
  rep.phase = "up"; rep.flags = new Set(); rep.tTop = now;
  if (s.reps >= cur.q.target) setTimeout(endSet, 600);
}
function setScore(v) {
  const b = $("scoreBar"); b.style.width = v + "%"; b.style.background = v >= 80 ? "var(--good)" : v >= 55 ? "var(--warn)" : "var(--bad)";
  $("scoreText").textContent = "Form " + v;
}

/* ---------------- drawing ---------------- */
const BONES = [[11, 13], [13, 15], [12, 14], [14, 16], [11, 12], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [7, 11], [8, 12]];
function draw(lm) {
  const w = video.videoWidth, h = video.videoHeight;
  if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  const f = rep ? rep.flags : new Set();
  const bad = new Set();
  if (f.has("hips_sag") || f.has("hips_high")) [11, 12, 23, 24, 25, 26, 27, 28].forEach((i) => bad.add(i));
  if (f.has("go_lower") || f.has("lock_out")) [13, 14, 15, 16].forEach((i) => bad.add(i));
  if (f.has("head")) [7, 8].forEach((i) => bad.add(i));
  ctx.lineCap = "round"; ctx.lineWidth = Math.max(4, w / 180);
  for (const [a, b] of BONES) {
    if ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) continue;
    ctx.strokeStyle = bad.has(a) && bad.has(b) ? "#ff4d4d" : "rgba(46,204,113,.9)";
    ctx.beginPath(); ctx.moveTo(lm[a].x * w, lm[a].y * h); ctx.lineTo(lm[b].x * w, lm[b].y * h); ctx.stroke();
  }
  for (const i of [7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    if ((lm[i].visibility ?? 1) < 0.4) continue;
    ctx.fillStyle = bad.has(i) ? "#ff4d4d" : "#ffffff";
    ctx.beginPath(); ctx.arc(lm[i].x * w, lm[i].y * h, Math.max(5, w / 150), 0, 7); ctx.fill();
  }
}

/* ---------------- summary + history ---------------- */
const FIX = { hips_sag: "Hips sagging", hips_high: "Hips too high", go_lower: "Not deep enough", lock_out: "Arms not straight at top", too_fast: "Lowering too fast", head: "Head dropping" };
function renderSummary(ses) {
  let clean = 0, half = 0, sc = [];
  const rows = ses.items.filter((i) => i.sets.length).map((i) => {
    const c = i.sets.reduce((a, s) => a + (s.clean || 0), 0), hf = i.sets.reduce((a, s) => a + (s.half || 0), 0);
    const scores = i.sets.map((s) => s.score).filter((x) => x != null); sc.push(...scores);
    const fl = {}; i.sets.forEach((s) => Object.entries(s.faults || {}).forEach(([k, v]) => (fl[k] = (fl[k] || 0) + v)));
    const top = Object.entries(fl).sort((a, b) => b[1] - a[1])[0];
    clean += c; half += hf;
    const val = i.kind === "reps" ? [c, hf] : [i.sets.map((s) => s.holdSec + "s").join(" · "), "—"];
    const form = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : "—";
    return `<tr><td data-l="Exercise">${esc(i.name)}</td><td data-l="Clean">${esc(val[0])}</td><td data-l="Half">${esc(val[1])}</td><td data-l="Form">${form}</td><td data-l="Main fix">${top ? esc(FIX[top[0]] || top[0]) : "None 👍"}</td></tr>`;
  }).join("");
  const mins = Math.max(1, Math.round(((ses.end || Date.now()) - ses.start) / 60000));
  const avg = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : "—";
  $("sumStats").innerHTML = `<div><b>${clean}</b>clean reps</div><div><b>${half}</b>half reps</div><div><b>${avg}</b>avg form score</div><div><b>${mins}</b>minutes</div>`;
  $("sumRows").innerHTML = rows || `<tr><td colspan="5">No sets finished.</td></tr>`;
  $("sumCode").value = "CHESTCOACH " + JSON.stringify(compact(ses));
  $("copyMsg").textContent = "";
}
function compact(ses) {
  return { d: new Date(ses.start).toLocaleDateString("en-CA"), ph: ses.phase, min: Math.max(1, Math.round(((ses.end || Date.now()) - ses.start) / 60000)), early: !!ses.stoppedEarly,
    ex: ses.items.filter((i) => i.sets.length).map((i) => ({ n: i.name, t: i.target, k: i.kind, s: i.sets })) };
}
function esc(v) { return String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
function renderHistory() {
  const h = store.get("history", []);
  $("history").innerHTML = h.length ? h.slice(0, 8).map((s, i) => {
    const reps = s.items.reduce((a, it) => a + it.sets.reduce((b, x) => b + (x.clean || 0), 0), 0);
    return `<button class="hrow" data-h="${i}"><span>${esc(new Date(s.start).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span><span>${reps} clean reps · Phase ${esc(s.phase)}</span></button>`;
  }).join("") : `<p class="muted">No sessions yet. Your first one starts with the button above.</p>`;
  document.querySelectorAll("[data-h]").forEach((b) => (b.onclick = () => { renderSummary(h[+b.dataset.h]); show("summary"); }));
}

/* ---------------- home ---------------- */
function renderHome() {
  const ph = PHASES[S.phase];
  $("phaseLabel").textContent = `Phase ${S.phase} · ${ph.name}`;
  $("todayList").innerHTML = ph.plan.map(([k, sets, t]) => `<li>${esc(EX[k].name)} <span>— ${sets} × ${t}${EX[k].kind === "reps" ? " reps" : " sec"}</span></li>`).join("");
  $("exGrid").innerHTML = Object.entries(EX).map(([k, e]) => `<button class="ex" data-ex="${k}"><span class="tag">${e.kind === "reps" ? "Reps" : e.kind === "hold" ? "Hold" : "Timer"}</span><b>${esc(e.name)}</b><small>${esc(e.tip)}</small></button>`).join("");
  document.querySelectorAll("[data-ex]").forEach((b) => (b.onclick = () => { const e = EX[b.dataset.ex]; startWorkout([[b.dataset.ex, 3, e.kind === "reps" ? 8 : 20]]); }));
  renderHistory();
}
function show(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("on", s.id === id));
  if (id === "home") renderHome();
  window.scrollTo(0, 0);
}

/* ---------------- wiring ---------------- */
$("btnToday").onclick = () => startWorkout(PHASES[S.phase].plan);
$("btnSettings").onclick = () => show("settings");
document.querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => show("home")));
$("btnBegin").onclick = () => beginSet();
$("btnEndSet").onclick = () => endSet();
$("btnQuit").onclick = quit;
$("btnCopy").onclick = async () => {
  try { await navigator.clipboard.writeText($("sumCode").value); $("copyMsg").textContent = "Copied. Paste it into Chest Coach."; }
  catch { $("sumCode").select(); $("copyMsg").textContent = "Select the text above and copy it."; }
};
const bind = (id, key, conv = (v) => v) => { const el = $(id); el.value = S[key]; el.onchange = () => { S[key] = conv(el.value); saveSettings(); }; };
bind("setLang", "lang"); bind("setPhase", "phase", Number); bind("setRest", "rest", (v) => Math.min(180, Math.max(20, +v || 60)));
bind("setCam", "cam", (v) => { stopCamera(); return v; }); bind("setModel", "model");
$("setCount").checked = S.count; $("setCount").onchange = (e) => { S.count = e.target.checked; saveSettings(); };
$("setDebug").checked = S.debug; $("setDebug").onchange = (e) => { S.debug = e.target.checked; $("debugBox").style.display = S.debug ? "block" : "none"; saveSettings(); };
$("debugBox").style.display = S.debug ? "block" : "none";
$("btnTestVoice").onclick = async () => { if (!Object.keys(CUES).length) CUES = await (await fetch("cues.json")).json(); say("great", { gap: 0 }); };

// mid-set: start counting automatically once the person is visible and starts moving
setInterval(() => { if (mode === "setup" && cur && cur.ex.kind !== "press" && visOkSince && performance.now() - visOkSince > 4000) beginSet(); }, 500);

fetch("cues.json").then((r) => r.json()).then((c) => (CUES = c)).catch(() => {});

/* ---------------- PIN lock (deters casual visitors; this device remembers the unlock) ---------------- */
const PIN_HASH = "1cc5102c10e4d4234d097c1c669b1a13cf0e3f5c9f7de87d4f99c4e0356b3271";
async function pinHash(pin) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("chestcoach-v1:" + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
let pinTries = 0;
$("lockForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pin = $("pinIn").value.trim();
  if ((await pinHash(pin)) === PIN_HASH) { store.set("unlock", PIN_HASH); show("home"); }
  else {
    pinTries++; $("pinIn").value = "";
    $("pinMsg").textContent = pinTries >= 5 ? "Too many tries. Wait 30 seconds." : "Wrong PIN. Try again.";
    if (pinTries >= 5) { $("pinIn").disabled = true; setTimeout(() => { $("pinIn").disabled = false; pinTries = 0; $("pinMsg").textContent = ""; }, 30000); }
  }
});
if (store.get("unlock") === PIN_HASH) show("home"); else { show("lock"); $("pinIn").focus(); }

// Test hook: feed synthetic landmarks without a camera (used to check the form rules).
window.__cc = {
  start(exKey, target = 8) {
    queue = [{ ex: exKey, sets: 1, target }]; qi = 0; setNo = 1;
    session = { start: Date.now(), phase: S.phase, lang: S.lang, items: [] };
    show("workout"); beginExercise(); beginSet();
  },
  feed(lm, now, dt = 1 / 30) { tick(lm, dt, now); },
  state() { return { mode, reps: cur.set.reps, partial: cur.set.partial, faults: cur.set.faults, scores: cur.set.scores, downs: cur.set.downs, mins: cur.set.mins.map(Math.round), holdGood: +cur.set.holdGood.toFixed(1) }; },
};
