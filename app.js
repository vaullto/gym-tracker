/* ================= GYM Tracker ================= */
"use strict";

/* ---------- State & storage ---------- */
const STORE_KEY = "gym-tracker-v1";

const DEFAULT_EXERCISES = [
  "Chest Press", "Incline Chest Press", "Pec Fly", "Bench Press",
  "Shoulder Press", "Lateral Raise", "Lat Pulldown", "Seated Row",
  "Cable Row", "Bicep Curl", "Dumbbell Curl", "Tricep Pushdown",
  "Leg Press", "Squat", "Smith Squat", "Leg Extension", "Leg Curl",
  "Calf Raise", "Hip Abduction", "Hip Adduction", "Abdominal Crunch",
  "Back Extension", "Deadlift"
];

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (e) { /* corrupted -> fresh */ }
  return migrate({
    settings: { restSec: 120, unit: "kg", alerts: true },
    exercises: DEFAULT_EXERCISES.map(n => ({ id: uid(), name: n })),
    workouts: [],   // completed
    active: null    // { startTs, entries:[{exerciseId, sets:[{weight,reps,ts}]}] }
  });
}
function migrate(s) {
  s.templates = s.templates || [];     // [{id, name, exerciseIds}]
  s.bodyweight = s.bodyweight || [];   // [{ts, w}]
  return s;
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
function uid() {
  return (crypto.randomUUID) ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

/* ---------- Helpers ---------- */
const $ = id => document.getElementById(id);
const unit = () => state.settings.unit;

function exName(id) {
  const e = state.exercises.find(x => x.id === id);
  return e ? e.name : "?";
}
function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
           : `${m}:${String(s).padStart(2, "0")}`;
}
function fmtDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}
function topSet(sets) {
  if (!sets || !sets.length) return null;
  return sets.reduce((a, b) =>
    (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps)) ? b : a);
}
function volume(sets) { return sets.reduce((s, x) => s + x.weight * x.reps, 0); }

function weekStart(ts) {
  const d = new Date(ts);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
/* consecutive weeks (incl. this one) with at least 1 workout */
function streakWeeks() {
  const weeks = new Set(state.workouts.map(w => weekStart(w.endTs)));
  const WEEK = 7 * 864e5;
  let cur = weekStart(Date.now()), n = 0;
  if (!weeks.has(cur)) cur -= WEEK;      // current week not trained yet doesn't break it
  while (weeks.has(cur)) { n++; cur -= WEEK; }
  return n;
}
/* heaviest weight ever logged for this exercise (history + today) */
function allTimeBest(exId) {
  let m = 0;
  const scan = e => { if (e.exerciseId === exId) e.sets.forEach(s => { if (s.weight > m) m = s.weight; }); };
  state.workouts.forEach(w => w.entries.forEach(scan));
  if (state.active) state.active.entries.forEach(scan);
  return m;
}

/* Last completed workout containing this exercise (most recent first) */
function lastEntryFor(exId) {
  const ws = [...state.workouts].sort((a, b) => b.endTs - a.endTs);
  for (const w of ws) {
    const en = w.entries.find(e => e.exerciseId === exId && e.sets.length);
    if (en) return { workout: w, entry: en };
  }
  return null;
}
/* All sessions of an exercise, oldest → newest */
function sessionsFor(exId) {
  return [...state.workouts]
    .sort((a, b) => a.endTs - b.endTs)
    .map(w => ({ w, entry: w.entries.find(e => e.exerciseId === exId && e.sets.length) }))
    .filter(x => x.entry);
}

/* ---------- Views ---------- */
const VIEWS = ["view-home", "view-workout", "view-exercise", "view-summary"];
function show(viewId) {
  VIEWS.forEach(v => $(v).classList.toggle("active", v === viewId));
  window.scrollTo(0, 0);
}

/* ---------- Sound & vibration ---------- */
let audioCtx = null;
function beep() {
  if (!state.settings.alerts) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    [0, 0.35, 0.7].forEach(t => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      o.frequency.value = 880; o.type = "sine";
      const at = audioCtx.currentTime + t;
      g.gain.setValueAtTime(0.001, at);
      g.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.25);
      o.start(at); o.stop(at + 0.3);
    });
  } catch (e) { /* audio blocked */ }
  if (navigator.vibrate) navigator.vibrate([250, 100, 250, 100, 400]);
}
/* unlock audio on first touch (iOS) */
document.addEventListener("pointerdown", () => {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
}, { once: true });

/* ---------- PR celebration ---------- */
let toastTimer = null;
function celebrate(msg) {
  const toast = $("pr-toast");
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  confettiBurst();
  if (navigator.vibrate) navigator.vibrate([80, 40, 80, 40, 250]);
}
function confettiBurst() {
  const cv = $("confetti"), ctx = cv.getContext("2d");
  cv.width = innerWidth; cv.height = innerHeight;
  cv.classList.remove("hidden");
  const colors = ["#38bdf8", "#8b5cf6", "#34d399", "#fbbf24", "#fb7185", "#eef4fb"];
  const parts = Array.from({ length: 130 }, () => ({
    x: cv.width / 2 + (Math.random() - 0.5) * 100,
    y: cv.height * 0.3,
    vx: (Math.random() - 0.5) * 13,
    vy: -Math.random() * 13 - 4,
    s: 4 + Math.random() * 5,
    c: colors[(Math.random() * colors.length) | 0],
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3
  }));
  let frames = 0;
  (function anim() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    parts.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.35; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
      ctx.restore();
    });
    if (++frames < 130) requestAnimationFrame(anim);
    else { ctx.clearRect(0, 0, cv.width, cv.height); cv.classList.add("hidden"); }
  })();
}

/* =========================================================
   HOME
========================================================= */
function renderHome() {
  $("btn-start-workout").textContent = state.active ? "▶ Resume Workout" : "▶ Start Workout";

  /* Hero strip: streak + lifetime volume */
  const lifetime = state.workouts.reduce((s, w) => s + w.entries.reduce((a, e) => a + volume(e.sets), 0), 0);
  $("home-hero").innerHTML = state.workouts.length
    ? `🔥 <b>${streakWeeks()}</b> week streak &nbsp;·&nbsp; 🏆 <b>${Math.round(lifetime).toLocaleString()} ${unit()}</b> lifted all-time`
    : `Your journey starts today 🚀`;

  /* Week stats (Monday start) */
  const now = new Date();
  const mon = new Date(now);
  mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  mon.setHours(0, 0, 0, 0);
  const week = state.workouts.filter(w => w.endTs >= mon.getTime());
  const sets = week.reduce((s, w) => s + w.entries.reduce((a, e) => a + e.sets.length, 0), 0);
  const vol = week.reduce((s, w) => s + w.entries.reduce((a, e) => a + volume(e.sets), 0), 0);
  $("home-stats").innerHTML = `
    <div class="stat"><div class="v">${week.length}</div><div class="k">Workouts</div></div>
    <div class="stat"><div class="v">${sets}</div><div class="k">Sets</div></div>
    <div class="stat"><div class="v">${Math.round(vol).toLocaleString()}</div><div class="k">Volume ${unit()}</div></div>`;

  /* Body weight */
  const bws = state.bodyweight;
  if (bws.length) {
    const lb = bws[bws.length - 1], pb = bws[bws.length - 2];
    let badge = "";
    if (pb) {
      const d = round1(lb.w - pb.w);
      badge = d < 0 ? `<span class="trend-up">▼ ${d}</span>`
            : d > 0 ? `<span class="trend-down">▲ +${d}</span>`
            : `<span class="trend-same">＝</span>`;
    }
    $("bw-content").innerHTML = `
      <div class="bw-big">${lb.w} ${unit()} ${badge}</div>
      <div class="li-sub">${fmtDate(lb.ts)}${bws.length > 1 ? ` · ${bws.length} entries` : ""}</div>`;
  } else {
    $("bw-content").innerHTML = `<div class="empty-note">Track your body weight over time ⚖️</div>`;
  }

  /* Progress per exercise */
  const pl = $("exercise-progress-list");
  pl.innerHTML = "";
  const trained = state.exercises
    .map(ex => ({ ex, sessions: sessionsFor(ex.id) }))
    .filter(x => x.sessions.length);
  if (!trained.length) {
    pl.innerHTML = `<div class="empty-note">Finish a workout to see progress here 📈</div>`;
  }
  trained
    .sort((a, b) => b.sessions[b.sessions.length - 1].w.endTs - a.sessions[a.sessions.length - 1].w.endTs)
    .forEach(({ ex, sessions }) => {
      const last = topSet(sessions[sessions.length - 1].entry.sets);
      const prev = sessions.length > 1 ? topSet(sessions[sessions.length - 2].entry.sets) : null;
      let trend = "";
      if (prev) {
        const d = last.weight - prev.weight;
        trend = d > 0 ? `<span class="trend-up">▲ +${round1(d)}</span>`
              : d < 0 ? `<span class="trend-down">▼ ${round1(d)}</span>`
              : last.reps > prev.reps ? `<span class="trend-up">▲ +${last.reps - prev.reps} reps</span>`
              : last.reps < prev.reps ? `<span class="trend-down">▼ ${last.reps - prev.reps} reps</span>`
              : `<span class="trend-same">＝</span>`;
      } else trend = `<span class="trend-same">NEW</span>`;
      const item = document.createElement("div");
      item.className = "list-item";
      item.innerHTML = `
        <div><div class="li-title">${esc(ex.name)}</div>
        <div class="li-sub">${sessions.length} session${sessions.length > 1 ? "s" : ""}</div></div>
        <div class="li-right">${last.weight}${unit()} × ${last.reps}<br>${trend}</div>`;
      item.onclick = () => openProgress(ex.id);
      pl.appendChild(item);
    });

  /* Recent workouts */
  const rw = $("recent-workouts");
  rw.innerHTML = "";
  const recent = [...state.workouts].sort((a, b) => b.endTs - a.endTs).slice(0, 5);
  if (!recent.length) rw.innerHTML = `<div class="empty-note">No workouts yet — hit Start! 💪</div>`;
  recent.forEach(w => {
    const ns = w.entries.reduce((a, e) => a + e.sets.length, 0);
    const nv = w.entries.reduce((a, e) => a + volume(e.sets), 0);
    const d = document.createElement("div");
    d.className = "list-item";
    d.innerHTML = `
      <div><div class="li-title">${fmtDate(w.endTs)}</div>
      <div class="li-sub">${w.entries.length} exercises · ${ns} sets</div></div>
      <div class="li-right">${fmtClock((w.endTs - w.startTs) / 1000)}<br>${Math.round(nv).toLocaleString()} ${unit()}</div>`;
    d.onclick = () => openWorkoutDetail(w);
    rw.appendChild(d);
  });
}
function round1(n) { return Math.round(n * 10) / 10; }
function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* =========================================================
   WORKOUT
========================================================= */
let clockTimer = null;
let lastFinished = null;

$("btn-start-workout").onclick = () => {
  if (state.active) return openWorkout();
  if (state.templates.length) {
    renderTemplatePicker();
    $("modal-template").classList.remove("hidden");
  } else startBlank();
};
function startBlank(entries = []) {
  state.active = { startTs: Date.now(), entries };
  save();
  openWorkout();
}

/* ----- Template picker ----- */
$("btn-blank-workout").onclick = () => { $("modal-template").classList.add("hidden"); startBlank(); };
$("btn-template-cancel").onclick = () => $("modal-template").classList.add("hidden");

function renderTemplatePicker() {
  const list = $("template-list");
  list.innerHTML = "";
  state.templates.forEach(t => {
    const names = t.exerciseIds.map(exName).join(" · ");
    const d = document.createElement("div");
    d.className = "list-item";
    d.innerHTML = `<div><div class="li-title">📋 ${esc(t.name)}</div>
      <div class="li-sub">${esc(names)}</div></div>
      <button class="set-del">✕</button>`;
    d.querySelector(".set-del").onclick = ev => {
      ev.stopPropagation();
      if (confirm(`Delete template "${t.name}"?`)) {
        state.templates = state.templates.filter(x => x.id !== t.id);
        save(); renderTemplatePicker();
      }
    };
    d.onclick = () => {
      $("modal-template").classList.add("hidden");
      startBlank(t.exerciseIds.map(id => ({ exerciseId: id, sets: [] })));
    };
    list.appendChild(d);
  });
}

$("btn-save-template").onclick = () => {
  if (!lastFinished) return;
  const name = prompt("Template name:", "My Routine");
  if (!name || !name.trim()) return;
  state.templates.push({ id: uid(), name: name.trim(), exerciseIds: lastFinished.entries.map(e => e.exerciseId) });
  save();
  celebrate(`💾 Template "${name.trim()}" saved!`);
};

$("btn-back-home").onclick = () => { renderHome(); show("view-home"); };
$("btn-summary-home").onclick = () => { renderHome(); show("view-home"); };

function openWorkout() {
  renderWorkout();
  show("view-workout");
  clearInterval(clockTimer);
  clockTimer = setInterval(() => {
    if (state.active) $("workout-clock").textContent = fmtClock((Date.now() - state.active.startTs) / 1000);
  }, 1000);
}

function renderWorkout() {
  if (!state.active) return;
  $("workout-title").textContent = "Workout — " + fmtDate(state.active.startTs);
  $("workout-clock").textContent = fmtClock((Date.now() - state.active.startTs) / 1000);
  const box = $("workout-entries");
  box.innerHTML = "";
  if (!state.active.entries.length) {
    box.innerHTML = `<div class="empty-note">Add your first machine 👇</div>`;
  }
  state.active.entries.forEach(en => {
    const card = document.createElement("div");
    card.className = "entry-card";
    const setsTxt = en.sets.length
      ? en.sets.map(s => `${s.weight}×${s.reps}`).join("  ·  ")
      : "no sets yet";
    card.innerHTML = `<div class="e-name">${esc(exName(en.exerciseId))}</div>
                      <div class="e-sets">${en.sets.length} sets — ${setsTxt}</div>`;
    card.onclick = () => openExercise(en.exerciseId);
    box.appendChild(card);
  });
}

$("btn-finish-workout").onclick = () => {
  const w = state.active;
  if (!w) return;
  const totalSets = w.entries.reduce((a, e) => a + e.sets.length, 0);
  if (!totalSets) {
    if (confirm("No sets logged. Discard this workout?")) {
      state.active = null; save(); renderHome(); show("view-home");
    }
    return;
  }
  w.endTs = Date.now();
  w.id = uid();
  w.entries = w.entries.filter(e => e.sets.length);
  stopRest();
  const summaryHTML = buildSummary(w);       // compare BEFORE pushing
  state.workouts.push(w);
  state.active = null;
  lastFinished = w;
  save();
  $("summary-card").innerHTML = summaryHTML;
  show("view-summary");
};

function buildSummary(w) {
  const ns = w.entries.reduce((a, e) => a + e.sets.length, 0);
  const nv = w.entries.reduce((a, e) => a + volume(e.sets), 0);
  let html = `
    <div class="stat-row" style="margin-bottom:14px">
      <div class="stat"><div class="v">${fmtClock((w.endTs - w.startTs) / 1000)}</div><div class="k">Time</div></div>
      <div class="stat"><div class="v">${ns}</div><div class="k">Sets</div></div>
      <div class="stat"><div class="v">${Math.round(nv).toLocaleString()}</div><div class="k">Volume ${unit()}</div></div>
    </div>`;
  w.entries.forEach(en => {
    const t = topSet(en.sets);
    const prev = lastEntryFor(en.exerciseId);   // active not pushed yet -> true previous
    let badge = `<span class="trend-same">NEW</span>`;
    if (prev) {
      const pt = topSet(prev.entry.sets);
      const d = t.weight - pt.weight;
      badge = d > 0 ? `<span class="trend-up">▲ +${round1(d)} ${unit()}</span>`
            : d < 0 ? `<span class="trend-down">▼ ${round1(d)} ${unit()}</span>`
            : t.reps > pt.reps ? `<span class="trend-up">▲ +${t.reps - pt.reps} reps</span>`
            : t.reps < pt.reps ? `<span class="trend-down">▼ ${pt.reps - t.reps} reps</span>`
            : `<span class="trend-same">＝ same</span>`;
    }
    html += `<div class="list-item">
      <div><div class="li-title">${esc(exName(en.exerciseId))}</div>
      <div class="li-sub">${en.sets.length} sets · best ${t.weight}${unit()} × ${t.reps}</div></div>
      <div class="li-right">${badge}</div></div>`;
  });
  return html;
}

/* =========================================================
   EXERCISE PICKER
========================================================= */
$("btn-add-exercise").onclick = () => {
  $("picker-search").value = "";
  renderPicker("");
  $("modal-picker").classList.remove("hidden");
  setTimeout(() => $("picker-search").focus(), 150);
};
$("btn-picker-cancel").onclick = () => $("modal-picker").classList.add("hidden");
$("picker-search").oninput = e => renderPicker(e.target.value);

function renderPicker(q) {
  const list = $("picker-list");
  list.innerHTML = "";
  const ql = q.trim().toLowerCase();
  const matches = state.exercises
    .filter(x => !ql || x.name.toLowerCase().includes(ql))
    .sort((a, b) => a.name.localeCompare(b.name));
  matches.forEach(x => {
    const last = lastEntryFor(x.id);
    const d = document.createElement("div");
    d.className = "list-item";
    d.innerHTML = `<div class="li-title">${esc(x.name)}</div>
      <div class="li-right">${last ? `${topSet(last.entry.sets).weight}${unit()} × ${topSet(last.entry.sets).reps}` : ""}</div>`;
    d.onclick = () => pickExercise(x.id);
    list.appendChild(d);
  });
  const createBtn = $("btn-picker-create");
  const exact = state.exercises.some(x => x.name.toLowerCase() === ql);
  if (ql && !exact) {
    createBtn.classList.remove("hidden");
    createBtn.textContent = `＋ Create "${q.trim()}"`;
    createBtn.onclick = () => {
      const ex = { id: uid(), name: q.trim() };
      state.exercises.push(ex);
      save();
      pickExercise(ex.id);
    };
  } else createBtn.classList.add("hidden");
}

function pickExercise(exId) {
  $("modal-picker").classList.add("hidden");
  if (!state.active.entries.some(e => e.exerciseId === exId)) {
    state.active.entries.push({ exerciseId: exId, sets: [] });
    save();
  }
  openExercise(exId);
}

/* =========================================================
   EXERCISE VIEW (logging + rest timer)
========================================================= */
let currentExId = null;
let editingIndex = null;

$("btn-back-workout").onclick = () => { renderWorkout(); show("view-workout"); };
$("btn-done-exercise").onclick = () => { stopRest(); renderWorkout(); show("view-workout"); };

function currentEntry() {
  return state.active ? state.active.entries.find(e => e.exerciseId === currentExId) : null;
}

function openExercise(exId) {
  currentExId = exId;
  $("exercise-title").textContent = exName(exId);
  const ex = state.exercises.find(x => x.id === exId);
  $("ex-notes").value = (ex && ex.notes) || "";
  renderExercise();
  show("view-exercise");
}

/* machine settings / notes autosave */
$("ex-notes").oninput = () => {
  const ex = state.exercises.find(x => x.id === currentExId);
  if (ex) { ex.notes = $("ex-notes").value; save(); }
};

function renderExercise() {
  const en = currentEntry();
  if (!en) return;
  const last = lastEntryFor(currentExId);

  /* last time card */
  const lt = $("lasttime-sets");
  lt.innerHTML = "";
  if (last) {
    $("lasttime-card").classList.remove("hidden");
    lt.innerHTML = `<div class="li-sub" style="margin-bottom:6px">${fmtDate(last.workout.endTs)}</div>`;
    last.entry.sets.forEach((s, i) => {
      const r = document.createElement("div");
      r.className = "set-row";
      r.innerHTML = `<div class="set-num">${i + 1}</div>
        <div class="set-main set-ghost">${s.weight} ${unit()} × ${s.reps}</div>`;
      lt.appendChild(r);
    });
  } else {
    $("lasttime-card").classList.remove("hidden");
    lt.innerHTML = `<div class="empty-note">First time on this machine — set the baseline! 🚀</div>`;
  }

  /* today's sets with comparison badges */
  const ts = $("today-sets");
  ts.innerHTML = "";
  if (!en.sets.length) ts.innerHTML = `<div class="empty-note">No sets yet. Do your set, then hit the button below.</div>`;
  en.sets.forEach((s, i) => {
    let badge = "";
    if (last && last.entry.sets[i]) {
      const p = last.entry.sets[i];
      const d = s.weight - p.weight;
      badge = d > 0 ? `<span class="set-badge trend-up">▲ +${round1(d)}</span>`
            : d < 0 ? `<span class="set-badge trend-down">▼ ${round1(d)}</span>`
            : s.reps > p.reps ? `<span class="set-badge trend-up">▲ +${s.reps - p.reps}r</span>`
            : s.reps < p.reps ? `<span class="set-badge trend-down">▼ ${p.reps - s.reps}r</span>`
            : `<span class="set-badge trend-same">＝</span>`;
    }
    const r = document.createElement("div");
    r.className = "set-row";
    r.innerHTML = `<div class="set-num">${i + 1}</div>
      <div class="set-main">${s.weight} ${unit()} × ${s.reps}</div>
      ${badge}
      <button class="set-del" data-i="${i}">✕</button>`;
    r.querySelector(".set-del").onclick = ev => {
      ev.stopPropagation();
      en.sets.splice(i, 1); save(); renderExercise();
    };
    r.onclick = () => openLogModal(i);   // tap to edit
    ts.appendChild(r);
  });
}

/* ----- Log set modal ----- */
$("btn-log-set").onclick = () => openLogModal(null);
$("btn-logset-cancel").onclick = () => $("modal-logset").classList.add("hidden");

function openLogModal(editIdx) {
  editingIndex = editIdx;
  const en = currentEntry();
  const last = lastEntryFor(currentExId);
  const setNo = editIdx !== null ? editIdx + 1 : en.sets.length + 1;
  $("logset-title").textContent = (editIdx !== null ? "Edit" : "Log") + ` Set ${setNo} — ${exName(currentExId)}`;

  let w = "", r = "";
  if (editIdx !== null) {
    w = en.sets[editIdx].weight; r = en.sets[editIdx].reps;
  } else if (en.sets.length) {                     // repeat today's last set
    w = en.sets[en.sets.length - 1].weight; r = en.sets[en.sets.length - 1].reps;
  } else if (last && last.entry.sets.length) {     // start from last session set 1
    w = last.entry.sets[0].weight; r = last.entry.sets[0].reps;
  }

  /* 💡 smart progressive-overload suggestion for set 1 */
  let suggested = null;
  if (editIdx === null && !en.sets.length && last) {
    const t = topSet(last.entry.sets);
    if (t.reps >= 10) {
      suggested = round1(t.weight + (unit() === "kg" ? 2.5 : 5));
      w = suggested;
    }
  }

  $("in-weight").value = w;
  $("in-reps").value = r;

  const hintSet = last && last.entry.sets[setNo - 1];
  $("logset-hint").textContent = suggested
    ? `💡 You hit ${topSet(last.entry.sets).reps} reps at ${topSet(last.entry.sets).weight} ${unit()} last time — time to try ${suggested} ${unit()}!`
    : hintSet
    ? `Last time, set ${setNo}: ${hintSet.weight} ${unit()} × ${hintSet.reps} — beat it! 🔥`
    : (last ? `Last time you did ${last.entry.sets.length} sets here.` : "First session on this machine.");
  document.querySelectorAll(".unit-label").forEach(x => x.textContent = unit());
  $("modal-logset").classList.remove("hidden");
}

document.querySelectorAll(".step-btn").forEach(b => {
  b.onclick = () => {
    const input = b.dataset.step === "weight" ? $("in-weight") : $("in-reps");
    const v = (parseFloat(input.value) || 0) + parseFloat(b.dataset.delta);
    input.value = Math.max(0, round1(v));
  };
});

$("btn-logset-save").onclick = () => {
  const en = currentEntry();
  const weight = parseFloat($("in-weight").value) || 0;
  const reps = parseInt($("in-reps").value, 10) || 0;
  if (!reps) { $("in-reps").focus(); return; }
  if (editingIndex !== null) {
    en.sets[editingIndex] = { ...en.sets[editingIndex], weight, reps };
  } else {
    const prevBest = allTimeBest(currentExId);
    en.sets.push({ weight, reps, ts: Date.now() });
    if (prevBest > 0 && weight > prevBest)
      celebrate(`🏆 NEW PR — ${weight} ${unit()} on ${exName(currentExId)}!`);
    startRest();                       // auto rest timer after a fresh set
  }
  save();
  $("modal-logset").classList.add("hidden");
  renderExercise();
};

/* =========================================================
   REST TIMER
========================================================= */
let restEndTs = null, restTotal = 0, restTick = null, restFired = false;
const RING_C = 2 * Math.PI * 54;

function startRest() {
  restTotal = state.settings.restSec;
  restEndTs = Date.now() + restTotal * 1000;
  restFired = false;
  $("rest-timer").classList.remove("hidden", "done");
  document.querySelector("#rest-timer .rest-label").textContent = "RESTING";
  clearInterval(restTick);
  restTick = setInterval(tickRest, 250);
  tickRest();
}
function tickRest() {
  if (!restEndTs) return;
  const left = (restEndTs - Date.now()) / 1000;
  $("rest-time").textContent = fmtClock(left);
  const ring = $("ring-fg");
  if (ring) {
    ring.style.strokeDasharray = RING_C;
    ring.style.strokeDashoffset = RING_C * (1 - Math.max(0, left) / restTotal);
  }
  if (left <= 0 && !restFired) {
    restFired = true;
    $("rest-timer").classList.add("done");
    document.querySelector("#rest-timer .rest-label").textContent = "REST OVER — GO! 💥";
    $("rest-time").textContent = "0:00";
    beep();
    clearInterval(restTick);
  }
}
function stopRest() {
  clearInterval(restTick);
  restEndTs = null;
  $("rest-timer").classList.add("hidden");
}
$("btn-skip-rest").onclick = stopRest;
document.querySelectorAll("[data-rest-adj]").forEach(b => {
  b.onclick = () => {
    if (!restEndTs) return;
    const d = parseInt(b.dataset.restAdj, 10);
    restEndTs += d * 1000;
    restTotal = Math.max(1, restTotal + d);
    if (restEndTs > Date.now()) {           // revive if it was done
      restFired = false;
      $("rest-timer").classList.remove("done");
      document.querySelector("#rest-timer .rest-label").textContent = "RESTING";
      clearInterval(restTick);
      restTick = setInterval(tickRest, 250);
    }
    tickRest();
  };
});

/* =========================================================
   SETTINGS
========================================================= */
$("btn-settings").onclick = () => { syncSettingsUI(); $("modal-settings").classList.remove("hidden"); };
$("btn-settings-close").onclick = () => $("modal-settings").classList.add("hidden");

function syncSettingsUI() {
  document.querySelectorAll("#rest-presets .chip").forEach(c =>
    c.classList.toggle("selected", +c.dataset.rest === state.settings.restSec));
  document.querySelectorAll("#unit-presets .chip").forEach(c =>
    c.classList.toggle("selected", c.dataset.unit === state.settings.unit));
  document.querySelectorAll("#alert-presets .chip").forEach(c =>
    c.classList.toggle("selected", (c.dataset.alert === "on") === state.settings.alerts));
}
document.querySelectorAll("#rest-presets .chip").forEach(c =>
  c.onclick = () => { state.settings.restSec = +c.dataset.rest; save(); syncSettingsUI(); });
document.querySelectorAll("#unit-presets .chip").forEach(c =>
  c.onclick = () => { state.settings.unit = c.dataset.unit; save(); syncSettingsUI(); renderHome(); });
document.querySelectorAll("#alert-presets .chip").forEach(c =>
  c.onclick = () => { state.settings.alerts = c.dataset.alert === "on"; save(); syncSettingsUI(); });

/* =========================================================
   PROGRESS MODAL (chart + history)
========================================================= */
$("btn-progress-close").onclick = () => $("modal-progress").classList.add("hidden");

function openProgress(exId) {
  const sessions = sessionsFor(exId);
  $("progress-title").textContent = "📈 " + exName(exId);

  /* all-time bests */
  const all = sessions.flatMap(s => s.entry.sets);
  if (all.length) {
    const bw = Math.max(...all.map(s => s.weight));
    const e1 = Math.max(...all.map(s => s.weight * (1 + s.reps / 30)));   // Epley est. 1RM
    const bv = Math.max(...sessions.map(s => volume(s.entry.sets)));
    $("progress-best").innerHTML = `
      <div class="stat"><div class="v">${bw}</div><div class="k">Best ${unit()}</div></div>
      <div class="stat"><div class="v">${round1(e1)}</div><div class="k">Est. 1RM</div></div>
      <div class="stat"><div class="v">${Math.round(bv).toLocaleString()}</div><div class="k">Best Volume</div></div>`;
  } else $("progress-best").innerHTML = "";

  drawChart(sessions.map(s => ({ ts: s.w.endTs, w: topSet(s.entry.sets).weight })));
  const hist = $("progress-history");
  hist.innerHTML = "";
  [...sessions].reverse().forEach(s => {
    const t = topSet(s.entry.sets);
    const d = document.createElement("div");
    d.className = "list-item";
    d.innerHTML = `<div><div class="li-title">${fmtDate(s.w.endTs)}</div>
      <div class="li-sub">${s.entry.sets.map(x => `${x.weight}×${x.reps}`).join("  ·  ")}</div></div>
      <div class="li-right">${t.weight}${unit()} × ${t.reps}</div>`;
    hist.appendChild(d);
  });
  $("modal-progress").classList.remove("hidden");
}

function drawChart(points) {
  const cv = $("progress-chart"), ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height, P = 34;
  ctx.clearRect(0, 0, W, H);
  ctx.font = "12px sans-serif";
  if (points.length < 2) {
    ctx.fillStyle = "#8b949e";
    ctx.textAlign = "center";
    ctx.fillText(points.length ? "Need 2+ sessions for a chart" : "No data yet", W / 2, H / 2);
    return;
  }
  const ws = points.map(p => p.w);
  let min = Math.min(...ws), max = Math.max(...ws);
  if (min === max) { min -= 5; max += 5; }
  const pad = (max - min) * 0.15; min -= pad; max += pad;
  const X = i => P + (i / (points.length - 1)) * (W - 2 * P);
  const Y = v => H - P - ((v - min) / (max - min)) * (H - 2 * P);

  ctx.strokeStyle = "rgba(120,150,200,.18)"; ctx.lineWidth = 1;
  [min, (min + max) / 2, max].forEach(v => {
    ctx.beginPath(); ctx.moveTo(P, Y(v)); ctx.lineTo(W - P, Y(v)); ctx.stroke();
    ctx.fillStyle = "#8fa0b8"; ctx.textAlign = "right";
    ctx.fillText(round1(v), P - 6, Y(v) + 4);
  });

  /* gradient area fill under the line */
  const grad = ctx.createLinearGradient(0, P, 0, H - P);
  grad.addColorStop(0, "rgba(56,189,248,.35)");
  grad.addColorStop(1, "rgba(139,92,246,0)");
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(X(i), Y(p.w)) : ctx.moveTo(X(0), Y(p.w)));
  ctx.lineTo(X(points.length - 1), H - P);
  ctx.lineTo(X(0), H - P);
  ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();

  ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2.5; ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(X(i), Y(p.w)) : ctx.moveTo(X(0), Y(p.w)));
  ctx.stroke();

  points.forEach((p, i) => {
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath(); ctx.arc(X(i), Y(p.w), 4.5, 0, 7); ctx.fill();
    ctx.fillStyle = "#eef4fb"; ctx.textAlign = "center";
    ctx.fillText(p.w, X(i), Y(p.w) - 10);
  });
  ctx.fillStyle = "#8fa0b8"; ctx.textAlign = "center";
  ctx.fillText(fmtDate(points[0].ts), X(0) + 10, H - 10);
  ctx.fillText(fmtDate(points[points.length - 1].ts), X(points.length - 1) - 10, H - 10);
}

/* ---------- Close modals on backdrop tap ---------- */
document.querySelectorAll(".modal-backdrop").forEach(mb => {
  mb.addEventListener("click", e => { if (e.target === mb) mb.classList.add("hidden"); });
});

/* =========================================================
   WORKOUT DETAIL (history)
========================================================= */
let detailWorkoutId = null;
$("btn-wdetail-close").onclick = () => $("modal-wdetail").classList.add("hidden");

function openWorkoutDetail(w) {
  detailWorkoutId = w.id;
  $("wdetail-title").textContent = `📅 ${fmtDate(w.endTs)}`;
  const ns = w.entries.reduce((a, e) => a + e.sets.length, 0);
  const nv = w.entries.reduce((a, e) => a + volume(e.sets), 0);
  let html = `
    <div class="stat-row" style="margin-bottom:14px">
      <div class="stat"><div class="v">${fmtClock((w.endTs - w.startTs) / 1000)}</div><div class="k">Time</div></div>
      <div class="stat"><div class="v">${ns}</div><div class="k">Sets</div></div>
      <div class="stat"><div class="v">${Math.round(nv).toLocaleString()}</div><div class="k">Volume ${unit()}</div></div>
    </div>`;
  w.entries.forEach(en => {
    html += `<div class="list-item">
      <div><div class="li-title">${esc(exName(en.exerciseId))}</div>
      <div class="li-sub">${en.sets.map(s => `${s.weight}×${s.reps}`).join("  ·  ")}</div></div>
      <div class="li-right">${en.sets.length} sets</div></div>`;
  });
  $("wdetail-body").innerHTML = html;
  $("modal-wdetail").classList.remove("hidden");
}

$("btn-wdetail-delete").onclick = () => {
  if (!detailWorkoutId) return;
  if (!confirm("Delete this workout permanently?")) return;
  state.workouts = state.workouts.filter(w => w.id !== detailWorkoutId);
  save();
  $("modal-wdetail").classList.add("hidden");
  renderHome();
};

/* =========================================================
   BODY WEIGHT
========================================================= */
$("btn-log-bw").onclick = () => {
  const lb = state.bodyweight[state.bodyweight.length - 1];
  $("in-bw").value = lb ? lb.w : "";
  document.querySelectorAll(".unit-label").forEach(x => x.textContent = unit());
  $("modal-bw").classList.remove("hidden");
};
$("bw-minus").onclick = () => { $("in-bw").value = Math.max(0, round1((parseFloat($("in-bw").value) || 0) - 0.5)); };
$("bw-plus").onclick = () => { $("in-bw").value = round1((parseFloat($("in-bw").value) || 0) + 0.5); };
$("btn-bw-cancel").onclick = () => $("modal-bw").classList.add("hidden");
$("btn-bw-save").onclick = () => {
  const w = parseFloat($("in-bw").value);
  if (!w) { $("in-bw").focus(); return; }
  state.bodyweight.push({ ts: Date.now(), w: round1(w) });
  save();
  $("modal-bw").classList.add("hidden");
  renderHome();
};

/* =========================================================
   BACKUP: EXPORT / IMPORT
========================================================= */
$("btn-export").onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `gym-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
$("btn-import").onclick = () => $("import-file").click();
$("import-file").onchange = e => {
  const f = e.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const data = JSON.parse(rd.result);
      if (!data.settings || !Array.isArray(data.exercises)) throw new Error();
      if (!confirm("Replace ALL current data with this backup?")) return;
      state = migrate(data);
      save();
      $("modal-settings").classList.add("hidden");
      renderHome();
      show("view-home");
    } catch { alert("Invalid backup file 😕"); }
  };
  rd.readAsText(f);
  e.target.value = "";
};

/* ---------- PWA ---------- */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

/* ---------- Boot ---------- */
renderHome();
if (state.active) openWorkout();   // resume in-progress workout after refresh
