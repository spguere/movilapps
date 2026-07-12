// ===================== Gym Tracker — 100% en el dispositivo =====================
// Los datos se guardan en el propio navegador (localStorage). No hay servidor.
const $ = (sel) => document.querySelector(sel);
const view = $("#view");
const titleEl = $("#title");
const backBtn = $("#backBtn");
const addBtn = $("#addBtn");

const state = { tab: "sessions", sessionId: null, monthKey: null };

// ---------------------------------------------------------------------------
// ALMACÉN LOCAL (sustituye al servidor Python; misma "API" para el resto del código)
// ---------------------------------------------------------------------------
const DB_KEY = "gymtracker_db_v1";
const DEFAULT_EXERCISES = [
  ["Press banca", "Pecho"], ["Press inclinado con mancuernas", "Pecho"], ["Aperturas en polea", "Pecho"],
  ["Dominadas", "Espalda"], ["Remo con barra", "Espalda"], ["Jalón al pecho", "Espalda"],
  ["Sentadilla", "Pierna"], ["Prensa", "Pierna"], ["Peso muerto", "Pierna"],
  ["Curl femoral", "Pierna"], ["Extensión de cuádriceps", "Pierna"],
  ["Press militar", "Hombro"], ["Elevaciones laterales", "Hombro"],
  ["Curl de bíceps con barra", "Bíceps"], ["Curl martillo", "Bíceps"],
  ["Extensión de tríceps en polea", "Tríceps"], ["Fondos", "Tríceps"],
];

function loadDB() {
  let db = null;
  try { db = JSON.parse(localStorage.getItem(DB_KEY)); } catch (e) { db = null; }
  if (!db || !db.exercises) {
    db = { version: 1, seq: 0, exercises: [], sessions: [], session_exercises: [], work_sets: [] };
    DEFAULT_EXERCISES.forEach(([name, g]) => db.exercises.push({ id: ++db.seq, name, muscle_group: g }));
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }
  return db;
}
function saveDB() { localStorage.setItem(DB_KEY, JSON.stringify(DB)); }
let DB = loadDB();
function nextId() { DB.seq = (DB.seq || 0) + 1; return DB.seq; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function toInt(v) { const n = parseInt(v); return isNaN(n) ? null : n; }
function toFloat(v) { const n = parseFloat(v); return isNaN(n) ? null : n; }
function roundHalf(x) { return Math.round(x * 2) / 2; }
function nowIso() { return new Date().toISOString().slice(0, 19); }

function setsFor(seId) {
  return clone(DB.work_sets.filter((w) => w.session_exercise_id === seId))
    .sort((a, b) => (a.set_number - b.set_number) || (a.id - b.id));
}
function renumber(seId) {
  DB.work_sets.filter((w) => w.session_exercise_id === seId)
    .sort((a, b) => (a.set_number - b.set_number) || (a.id - b.id))
    .forEach((w, i) => { w.set_number = i + 1; });
}

const store = {
  listExercises() {
    return clone(DB.exercises).sort((a, b) =>
      (a.muscle_group || "").localeCompare(b.muscle_group || "") || a.name.localeCompare(b.name));
  },
  createExercise(d) {
    const name = (d.name || "").trim();
    if (!name) throw new Error("El nombre del ejercicio es obligatorio");
    if (DB.exercises.some((e) => e.name.toLowerCase() === name.toLowerCase()))
      throw new Error("Ya existe un ejercicio con ese nombre");
    const ex = { id: nextId(), name, muscle_group: (d.muscle_group || "").trim() || null };
    DB.exercises.push(ex); saveDB(); return clone(ex);
  },
  deleteExercise(id) {
    const seIds = DB.session_exercises.filter((se) => se.exercise_id === id).map((se) => se.id);
    DB.exercises = DB.exercises.filter((e) => e.id !== id);
    DB.session_exercises = DB.session_exercises.filter((se) => se.exercise_id !== id);
    DB.work_sets = DB.work_sets.filter((w) => !seIds.includes(w.session_exercise_id));
    saveDB(); return { ok: true };
  },
  listSessions() {
    return clone(DB.sessions).map((s) => {
      const seIds = DB.session_exercises.filter((se) => se.session_id === s.id).map((x) => x.id);
      const sets = DB.work_sets.filter((w) => seIds.includes(w.session_exercise_id));
      s.exercise_count = seIds.length;
      s.total_sets = sets.length;
      s.done_sets = sets.filter((w) => w.done).length;
      return s;
    }).sort((a, b) => a.date !== b.date ? (a.date < b.date ? 1 : -1) : b.id - a.id);
  },
  createSession(d) {
    const date = (d.date || "").trim() || new Date().toISOString().slice(0, 10);
    const name = (d.name || "").trim() || null;
    const s = { id: nextId(), date, name, created_at: nowIso() };
    DB.sessions.push(s); saveDB(); return { id: s.id, date, name };
  },
  getSession(sid) {
    const s = DB.sessions.find((x) => x.id === sid);
    if (!s) throw new Error("Entreno no encontrado");
    const r = clone(s);
    r.exercises = DB.session_exercises.filter((se) => se.session_id === sid)
      .sort((a, b) => (a.position - b.position) || (a.id - b.id))
      .map((se) => {
        const d = clone(se);
        const ex = DB.exercises.find((e) => e.id === se.exercise_id);
        d.exercise_name = ex ? ex.name : "(borrado)";
        d.muscle_group = ex ? ex.muscle_group : null;
        d.sets = setsFor(se.id);
        return d;
      });
    return r;
  },
  deleteSession(sid) {
    const seIds = DB.session_exercises.filter((se) => se.session_id === sid).map((se) => se.id);
    DB.work_sets = DB.work_sets.filter((w) => !seIds.includes(w.session_exercise_id));
    DB.session_exercises = DB.session_exercises.filter((se) => se.session_id !== sid);
    DB.sessions = DB.sessions.filter((s) => s.id !== sid);
    saveDB(); return { ok: true };
  },
  addSessionExercise(sid, d) {
    const exercise_id = toInt(d.exercise_id);
    if (!exercise_id) throw new Error("Falta el ejercicio");
    if (!DB.sessions.find((s) => s.id === sid)) throw new Error("Entreno no encontrado");
    let planned = toInt(d.planned_sets) || 3; planned = Math.max(1, Math.min(planned, 20));
    const tr = toInt(d.target_reps), tw = toFloat(d.target_weight);
    const pos = DB.session_exercises.filter((se) => se.session_id === sid)
      .reduce((m, se) => Math.max(m, se.position || 0), 0) + 1;
    const se = { id: nextId(), session_id: sid, exercise_id, position: pos, target_reps: tr, target_weight: tw };
    DB.session_exercises.push(se);
    for (let n = 1; n <= planned; n++)
      DB.work_sets.push({ id: nextId(), session_exercise_id: se.id, set_number: n, target_reps: tr, target_weight: tw, reps: null, weight: null, comment: null, done: 0 });
    saveDB();
    const r = clone(se); r.sets = setsFor(se.id); return r;
  },
  updateSessionExercise(seId, d) {
    const se = DB.session_exercises.find((x) => x.id === seId);
    if (!se) throw new Error("Ejercicio del entreno no encontrado");
    const tr = toInt(d.target_reps), tw = toFloat(d.target_weight);
    se.target_reps = tr; se.target_weight = tw;
    DB.work_sets.filter((w) => w.session_exercise_id === seId && !w.done)
      .forEach((w) => { w.target_reps = tr; w.target_weight = tw; });
    if (d.planned_sets !== undefined && d.planned_sets !== null) {
      let want = toInt(d.planned_sets) || 0; want = Math.max(0, Math.min(want, 30));
      const cur = DB.work_sets.filter((w) => w.session_exercise_id === seId);
      if (want > cur.length) {
        let maxn = cur.reduce((m, w) => Math.max(m, w.set_number || 0), 0);
        for (let n = cur.length; n < want; n++) {
          maxn++;
          DB.work_sets.push({ id: nextId(), session_exercise_id: seId, set_number: maxn, target_reps: tr, target_weight: tw, reps: null, weight: null, comment: null, done: 0 });
        }
      } else if (want < cur.length) {
        const remove = cur.slice().sort((a, b) => (a.done - b.done) || (b.set_number - a.set_number))
          .slice(0, cur.length - want).map((w) => w.id);
        DB.work_sets = DB.work_sets.filter((w) => !remove.includes(w.id));
        renumber(seId);
      }
    }
    saveDB();
    const r = clone(se); r.sets = setsFor(seId); return r;
  },
  deleteSessionExercise(seId) {
    DB.work_sets = DB.work_sets.filter((w) => w.session_exercise_id !== seId);
    DB.session_exercises = DB.session_exercises.filter((se) => se.id !== seId);
    saveDB(); return { ok: true };
  },
  addSet(seId, d) {
    const se = DB.session_exercises.find((x) => x.id === seId);
    if (!se) throw new Error("Ejercicio del entreno no encontrado");
    const n = DB.work_sets.filter((w) => w.session_exercise_id === seId)
      .reduce((m, w) => Math.max(m, w.set_number || 0), 0) + 1;
    const ws = { id: nextId(), session_exercise_id: seId, set_number: n, target_reps: se.target_reps, target_weight: se.target_weight, reps: toInt(d.reps), weight: toFloat(d.weight), comment: (d.comment || "").trim() || null, done: d.done ? 1 : 0 };
    DB.work_sets.push(ws); saveDB(); return clone(ws);
  },
  updateSet(setId, d) {
    const w = DB.work_sets.find((x) => x.id === setId);
    if (!w) throw new Error("Serie no encontrada");
    if ("reps" in d) w.reps = toInt(d.reps);
    if ("weight" in d) w.weight = toFloat(d.weight);
    if ("comment" in d) w.comment = (d.comment || "").trim() || null;
    if ("done" in d) w.done = d.done ? 1 : 0;
    if ("target_reps" in d) w.target_reps = toInt(d.target_reps);
    if ("target_weight" in d) w.target_weight = toFloat(d.target_weight);
    saveDB(); return clone(w);
  },
  deleteSet(setId) {
    const w = DB.work_sets.find((x) => x.id === setId);
    DB.work_sets = DB.work_sets.filter((x) => x.id !== setId);
    if (w) renumber(w.session_exercise_id);
    saveDB(); return { ok: true };
  },
  exerciseHistory(eid) {
    const exercise = DB.exercises.find((e) => e.id === eid);
    if (!exercise) throw new Error("Ejercicio no encontrado");
    const seById = {};
    DB.session_exercises.filter((se) => se.exercise_id === eid).forEach((se) => { seById[se.id] = se; });
    let rows = DB.work_sets.filter((w) => w.done && seById[w.session_exercise_id])
      .map((w) => {
        const se = seById[w.session_exercise_id];
        const s = DB.sessions.find((x) => x.id === se.session_id);
        return { ...w, session_id: s.id, session_date: s.date, session_name: s.name };
      });
    rows.sort((a, b) => a.session_date !== b.session_date ? (a.session_date < b.session_date ? 1 : -1)
      : a.session_id !== b.session_id ? b.session_id - a.session_id : a.set_number - b.set_number);
    const bySession = [], index = {};
    let best = null, est = null;
    rows.forEach((row) => {
      if (row.weight != null) best = best == null ? row.weight : Math.max(best, row.weight);
      if (row.weight && row.reps && row.reps >= 1 && row.reps <= 15) {
        const e = row.weight * (1 + row.reps / 30); est = est == null ? e : Math.max(est, e);
      }
      if (!(row.session_id in index)) {
        index[row.session_id] = bySession.length;
        bySession.push({ session_id: row.session_id, date: row.session_date, session_name: row.session_name, sets: [] });
      }
      bySession[index[row.session_id]].sets.push({ set_number: row.set_number, reps: row.reps, weight: row.weight, comment: row.comment });
    });
    let lastWeight = null, lastComment = null, lastCommentDate = null;
    if (bySession.length) {
      for (const s of bySession[0].sets) if (s.weight != null) { lastWeight = s.weight; break; }
      for (const sess of bySession) {
        const c = sess.sets.filter((x) => x.comment);
        if (c.length) { lastComment = c[c.length - 1].comment; lastCommentDate = sess.date; break; }
      }
    }
    const rep_table = [];
    if (est) [1, 3, 5, 6, 8, 10, 12, 15].forEach((r) => rep_table.push({ reps: r, weight: roundHalf(est / (1 + r / 30)) }));
    return {
      exercise: clone(exercise), best_weight: best, est_1rm: est ? roundHalf(est) : null,
      last_weight: lastWeight, last_comment: lastComment, last_comment_date: lastCommentDate,
      rep_table, history: bySession,
    };
  },
};

// "api" con la misma firma de antes, pero resuelto en local (sin red).
async function api(path, method = "GET", body) {
  path = path.split("?")[0];
  let m;
  if (method === "GET") {
    if (path === "/api/exercises") return store.listExercises();
    if ((m = path.match(/^\/api\/exercises\/(\d+)\/history$/))) return store.exerciseHistory(+m[1]);
    if (path === "/api/sessions") return store.listSessions();
    if ((m = path.match(/^\/api\/sessions\/(\d+)$/))) return store.getSession(+m[1]);
  } else if (method === "POST") {
    if (path === "/api/exercises") return store.createExercise(body || {});
    if (path === "/api/sessions") return store.createSession(body || {});
    if ((m = path.match(/^\/api\/sessions\/(\d+)\/exercises$/))) return store.addSessionExercise(+m[1], body || {});
    if ((m = path.match(/^\/api\/session-exercises\/(\d+)\/sets$/))) return store.addSet(+m[1], body || {});
  } else if (method === "PATCH") {
    if ((m = path.match(/^\/api\/session-exercises\/(\d+)$/))) return store.updateSessionExercise(+m[1], body || {});
    if ((m = path.match(/^\/api\/sets\/(\d+)$/))) return store.updateSet(+m[1], body || {});
  } else if (method === "DELETE") {
    if ((m = path.match(/^\/api\/sessions\/(\d+)$/))) return store.deleteSession(+m[1]);
    if ((m = path.match(/^\/api\/session-exercises\/(\d+)$/))) return store.deleteSessionExercise(+m[1]);
    if ((m = path.match(/^\/api\/sets\/(\d+)$/))) return store.deleteSet(+m[1]);
    if ((m = path.match(/^\/api\/exercises\/(\d+)$/))) return store.deleteExercise(+m[1]);
  }
  throw new Error("Ruta no soportada");
}

// ---------------------------------------------------------------------------
// Copias de seguridad (exportar / importar)
// ---------------------------------------------------------------------------
function exportData() {
  const blob = new Blob([JSON.stringify(DB, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `gym-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Copia exportada ⬇️");
}
function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data.exercises || !data.sessions) throw new Error("archivo no válido");
      DB = data;
      if (DB.seq == null) {
        DB.seq = Math.max(0, ...DB.exercises.map((x) => x.id), ...DB.sessions.map((x) => x.id),
          ...DB.session_exercises.map((x) => x.id), ...DB.work_sets.map((x) => x.id));
      }
      saveDB(); toast("Datos importados ✅"); render();
    } catch (e) { toast("Error al importar: " + e.message); }
  };
  reader.readAsText(file);
}

// ---------------------------------------------------------------------------
// Helpers de UI
// ---------------------------------------------------------------------------
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.add("hidden"), 2200);
}
function esc(s) {
  return (s == null ? "" : String(s)).replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  const meses = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  return `${parseInt(d)} ${meses[parseInt(m) - 1]} ${y}`;
}
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function num(v) { return v == null ? "" : v; }
function wr(weight, reps) {
  const w = weight != null ? `${weight} kg` : "";
  const r = reps != null ? `${reps} reps` : "";
  return [w, r].filter(Boolean).join(" × ") || "—";
}
function openModal(html) { $("#modal-content").innerHTML = html; $("#modal").classList.remove("hidden"); }
function closeModal() { $("#modal").classList.add("hidden"); $("#modal-content").innerHTML = ""; }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
window.closeModal = closeModal;

// ===================== Router =====================
function render() {
  backBtn.classList.toggle("hidden", !state.sessionId);
  if (state.sessionId) return renderSessionDetail(state.sessionId);
  if (state.tab === "sessions") { titleEl.textContent = "Entrenos"; addBtn.classList.remove("hidden"); return renderSessions(); }
  if (state.tab === "exercises") { titleEl.textContent = "Ejercicios"; addBtn.classList.remove("hidden"); return renderExercises(); }
  if (state.tab === "progress") { titleEl.textContent = "Progreso"; addBtn.classList.add("hidden"); return renderProgress(); }
  if (state.tab === "settings") { titleEl.textContent = "Ajustes"; addBtn.classList.add("hidden"); return renderSettings(); }
}
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.tab = btn.dataset.tab; state.sessionId = null; render();
  });
});
backBtn.addEventListener("click", () => { state.sessionId = null; render(); });
addBtn.addEventListener("click", () => {
  if (state.tab === "sessions") newSessionModal();
  else if (state.tab === "exercises") newExerciseModal();
});

// ===================== Entrenos (agrupados por mes) =====================
const MESES = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio",
               "Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
function monthLabel(key) { const [y, m] = key.split("-").map(Number); return `${MESES[m - 1]} ${y}`; }
function shiftMonth(key, delta) {
  let [y, m] = key.split("-").map(Number);
  m += delta; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, "0")}`;
}

async function renderSessions() {
  view.innerHTML = `<p class="empty">Cargando…</p>`;
  const sessions = await api("/api/sessions");
  if (!state.monthKey) state.monthKey = sessions.length ? sessions[0].date.slice(0, 7) : today().slice(0, 7);
  const monthSessions = sessions.filter((s) => s.date.slice(0, 7) === state.monthKey);

  const completedDays = new Set(), inProgressDays = new Set();
  monthSessions.forEach((s) => {
    if (s.total_sets > 0 && s.done_sets === s.total_sets) completedDays.add(s.date);
    else if (s.done_sets > 0) inProgressDays.add(s.date);
  });
  inProgressDays.forEach((d) => { if (completedDays.has(d)) inProgressDays.delete(d); });
  const nc = completedDays.size, np = inProgressDays.size;
  const sub = `✅ ${nc} día${nc === 1 ? "" : "s"} completado${nc === 1 ? "" : "s"}` +
    (np ? ` · 🔸 ${np} en curso` : "");

  const nav = `
    <div class="month-nav">
      <button class="mn-arrow" id="mn-prev">‹</button>
      <div class="mn-center"><div class="mn-title">${monthLabel(state.monthKey)}</div><div class="mn-sub">${sub}</div></div>
      <button class="mn-arrow" id="mn-next">›</button>
    </div>`;

  let list;
  if (!monthSessions.length) {
    list = `<div class="empty"><div class="big">🗓</div>
      <p>No hay entrenos en ${monthLabel(state.monthKey)}.<br>Usa las flechas o pulsa <b>＋</b> para crear uno.</p></div>`;
  } else {
    list = monthSessions.map((s) => {
      const prog = s.total_sets ? `${s.done_sets}/${s.total_sets} series` : "sin series";
      const estado = s.total_sets && s.done_sets === s.total_sets ? "✅" : s.done_sets > 0 ? "🔸" : "🗓";
      return `
      <div class="card tap" data-open="${s.id}">
        <div class="card-row">
          <div><h3>${estado} ${esc(s.name || "Entreno")}</h3><div class="meta">${fmtDate(s.date)}</div></div>
          <div style="text-align:right"><span class="pill accent">${s.exercise_count} ej.</span><span class="pill">${prog}</span></div>
        </div>
      </div>`;
    }).join("");
  }

  view.innerHTML = nav + list;
  $("#mn-prev").addEventListener("click", () => { state.monthKey = shiftMonth(state.monthKey, -1); render(); });
  $("#mn-next").addEventListener("click", () => { state.monthKey = shiftMonth(state.monthKey, +1); render(); });
  view.querySelectorAll("[data-open]").forEach((el) =>
    el.addEventListener("click", () => { state.sessionId = +el.dataset.open; render(); }));
}

function newSessionModal() {
  openModal(`
    <h2>Nuevo entreno</h2>
    <label>Nombre (opcional)</label>
    <input id="s-name" placeholder="Ej: Día de pierna" autofocus>
    <label>Fecha</label>
    <input id="s-date" type="date" value="${today()}">
    <div class="mt"><button class="btn" id="s-save">Crear entreno</button></div>
    <div class="mt"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>
  `);
  $("#s-save").addEventListener("click", async () => {
    try {
      const s = await api("/api/sessions", "POST", { name: $("#s-name").value, date: $("#s-date").value || today() });
      state.monthKey = s.date.slice(0, 7);
      closeModal(); state.sessionId = s.id; render();
    } catch (e) { toast(e.message); }
  });
}

// ===================== Detalle de entreno (plan + ejecución) =====================
async function renderSessionDetail(sid) {
  addBtn.classList.add("hidden");
  view.innerHTML = `<p class="empty">Cargando…</p>`;
  const s = await api(`/api/sessions/${sid}`);
  titleEl.textContent = s.name || fmtDate(s.date);

  const blocks = s.exercises.map((ex) => {
    const done = ex.sets.filter((x) => x.done).length;
    const planTxt = `Objetivo: ${ex.sets.length} × ${ex.target_reps != null ? ex.target_reps + " reps" : "—"}` +
      (ex.target_weight != null ? ` @ ${ex.target_weight} kg` : "");
    const setLines = ex.sets.map((set) => {
      const target = `obj: ${set.target_reps != null ? set.target_reps : "—"}${set.target_weight != null ? " × " + set.target_weight + "kg" : ""}`;
      const real = set.done
        ? `<div class="set-real">✅ ${wr(set.weight, set.reps)}${set.comment ? ` <span class="cmt">💬 ${esc(set.comment)}</span>` : ""}</div>`
        : `<div class="set-target">${target}</div>`;
      return `
        <div class="set-line tap ${set.done ? "is-done" : ""}" data-set='${set.id}|${ex.id}'>
          <span class="set-num">${set.set_number}</span>
          <div class="set-data">${real}</div>
          <span class="set-go">${set.done ? "✎" : "▶"}</span>
        </div>`;
    }).join("");
    return `
      <div class="card ex-block">
        <div class="ex-head">
          <div><h3>${esc(ex.exercise_name)}</h3><div class="meta">${planTxt} · ${done}/${ex.sets.length} hechas</div></div>
          <button class="icon-btn small-menu" data-menu="${ex.id}">⋯</button>
        </div>
        ${setLines}
        <div class="mt"><button class="btn secondary small" data-addset="${ex.id}">＋ Añadir serie</button></div>
      </div>`;
  }).join("");

  view.innerHTML = `
    <div class="meta" style="margin-bottom:12px">${fmtDate(s.date)}</div>
    ${s.exercises.length ? blocks : `<div class="empty"><div class="big">🏋️</div><p>Planifica tu entreno:<br>añade ejercicios con sus series y objetivos.</p></div>`}
    <button class="btn mt" id="add-ex">＋ Añadir ejercicio</button>
    <button class="btn danger mt" id="del-session">🗑 Borrar este entreno</button>
  `;

  $("#add-ex").addEventListener("click", () => pickExerciseModal(sid));
  $("#del-session").addEventListener("click", async () => {
    if (!confirm("¿Borrar este entreno y todo su contenido?")) return;
    await api(`/api/sessions/${sid}`, "DELETE");
    state.sessionId = null; render();
  });
  view.querySelectorAll("[data-set]").forEach((el) =>
    el.addEventListener("click", () => {
      const [setId, seId] = el.dataset.set.split("|");
      const ex = s.exercises.find((e) => String(e.id) === seId);
      const set = ex.sets.find((x) => String(x.id) === setId);
      completeSetModal(set, ex.exercise_name);
    }));
  view.querySelectorAll("[data-addset]").forEach((el) =>
    el.addEventListener("click", async () => { await api(`/api/session-exercises/${el.dataset.addset}/sets`, "POST", {}); render(); }));
  view.querySelectorAll("[data-menu]").forEach((el) =>
    el.addEventListener("click", () => exerciseMenuModal(s.exercises.find((e) => String(e.id) === el.dataset.menu))));
}

async function pickExerciseModal(sid) {
  const exercises = await api("/api/exercises");
  const groups = {};
  exercises.forEach((e) => { (groups[e.muscle_group || "Otros"] ||= []).push(e); });
  const opts = Object.entries(groups).map(([g, list]) =>
    `<optgroup label="${esc(g)}">${list.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join("")}</optgroup>`).join("");
  openModal(`
    <h2>Añadir ejercicio</h2>
    <label>Ejercicio</label>
    <select id="ex-pick">${opts}</select>
    <div class="mt"><button class="btn" id="ex-go">Configurar objetivos →</button></div>
    <div class="mt"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>
  `);
  $("#ex-go").addEventListener("click", () => {
    const sel = $("#ex-pick");
    planExerciseModal(sid, +sel.value, sel.options[sel.selectedIndex].text);
  });
}

async function planExerciseModal(sid, exerciseId, name) {
  openModal(`<p class="empty">Cargando histórico…</p>`);
  const h = await api(`/api/exercises/${exerciseId}/history`);
  const suggestion = h.last_weight != null ? h.last_weight : (h.rep_table[5] ? h.rep_table[5].weight : "");
  openModal(`
    <h2>${esc(name)}</h2>
    ${historyBlock(h, true)}
    <div class="section-title mt">Planifica</div>
    <div class="row-2">
      <div><label>Nº de series</label><input id="p-sets" type="number" inputmode="numeric" value="3"></div>
      <div><label>Reps objetivo</label><input id="p-reps" type="number" inputmode="numeric" value="${h.history[0]?.sets[0]?.reps ?? 10}"></div>
    </div>
    <label>Peso objetivo (kg)</label>
    <input id="p-weight" type="number" inputmode="decimal" step="0.5" value="${num(suggestion)}" placeholder="0">
    <div class="mt"><button class="btn" id="p-save">Añadir al entreno</button></div>
    <div class="mt"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>
  `);
  bindRepTable();
  $("#p-save").addEventListener("click", async () => {
    try {
      await api(`/api/sessions/${sid}/exercises`, "POST", {
        exercise_id: exerciseId, planned_sets: $("#p-sets").value,
        target_reps: $("#p-reps").value, target_weight: $("#p-weight").value,
      });
      closeModal(); toast("Ejercicio planificado 📝"); render();
    } catch (e) { toast(e.message); }
  });
}

function historyBlock(h, compact) {
  let html = "";
  const badges = [];
  if (h.best_weight != null) badges.push(`<span class="pill accent">🏆 Máx: ${h.best_weight} kg</span>`);
  if (h.est_1rm != null) badges.push(`<span class="pill">1RM est.: ${h.est_1rm} kg</span>`);
  if (h.last_weight != null) badges.push(`<span class="pill">Última: ${h.last_weight} kg</span>`);
  if (badges.length) html += `<div class="mt">${badges.join(" ")}</div>`;

  if (h.last_comment) {
    html += `<div class="last-comment mt">
      <div class="lc-label">💬 Último comentario · ${fmtDate(h.last_comment_date)}</div>
      <div class="lc-text">"${esc(h.last_comment)}"</div></div>`;
  }

  if (h.rep_table && h.rep_table.length) {
    html += `<div class="section-title mt">Tabla de pesos estimados <span class="hint">(toca una fila para usarla)</span></div>
      <table class="rep-table"><thead><tr><th>Reps</th><th>Peso aprox.</th></tr></thead><tbody>` +
      h.rep_table.map((r) => `<tr class="rep-row" data-reps="${r.reps}" data-weight="${r.weight}"><td>${r.reps}</td><td>${r.weight} kg</td></tr>`).join("") +
      `</tbody></table>`;
  }
  if (h.history && h.history.length) {
    const recent = compact ? h.history.slice(0, 2) : h.history;
    html += `<div class="section-title mt">Histórico</div>` + recent.map((s) => `
      <div class="hist-session">
        <div class="hist-date">${fmtDate(s.date)}${s.session_name ? " · " + esc(s.session_name) : ""}</div>
        ${s.sets.map((x) => `<div class="hist-set">Serie ${x.set_number}: <b>${wr(x.weight, x.reps)}</b>${x.comment ? ` <span class="cmt">💬 ${esc(x.comment)}</span>` : ""}</div>`).join("")}
      </div>`).join("");
    if (compact && h.history.length > 2) html += `<div class="meta">…y ${h.history.length - 2} entreno(s) más</div>`;
  } else {
    html += `<div class="meta mt">Sin registros previos de este ejercicio.</div>`;
  }
  return html;
}

function bindRepTable() {
  document.querySelectorAll(".rep-row").forEach((row) =>
    row.addEventListener("click", () => {
      if ($("#p-reps")) $("#p-reps").value = row.dataset.reps;
      if ($("#p-weight")) $("#p-weight").value = row.dataset.weight;
      toast(`Objetivo: ${row.dataset.reps} reps × ${row.dataset.weight} kg`);
    }));
}

function exerciseMenuModal(ex) {
  openModal(`
    <h2>${esc(ex.exercise_name)}</h2>
    <div class="section-title">Editar plan</div>
    <div class="row-2">
      <div><label>Nº de series</label><input id="e-sets" type="number" inputmode="numeric" value="${ex.sets.length}"></div>
      <div><label>Reps objetivo</label><input id="e-reps" type="number" inputmode="numeric" value="${num(ex.target_reps)}"></div>
    </div>
    <label>Peso objetivo (kg)</label>
    <input id="e-weight" type="number" inputmode="decimal" step="0.5" value="${num(ex.target_weight)}">
    <div class="mt"><button class="btn" id="e-save">Guardar plan</button></div>
    <div class="mt"><button class="btn ghost" id="e-hist">📈 Ver evolución</button></div>
    <div class="mt"><button class="btn danger" id="e-del">🗑 Quitar del entreno</button></div>
    <div class="mt"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>
  `);
  $("#e-save").addEventListener("click", async () => {
    try {
      await api(`/api/session-exercises/${ex.id}`, "PATCH", {
        planned_sets: $("#e-sets").value, target_reps: $("#e-reps").value, target_weight: $("#e-weight").value,
      });
      closeModal(); toast("Plan actualizado"); render();
    } catch (e) { toast(e.message); }
  });
  $("#e-hist").addEventListener("click", () => showHistory(ex.exercise_id));
  $("#e-del").addEventListener("click", async () => {
    if (!confirm("¿Quitar este ejercicio del entreno?")) return;
    await api(`/api/session-exercises/${ex.id}`, "DELETE");
    closeModal(); render();
  });
}

function completeSetModal(set, name) {
  const wVal = set.weight != null ? set.weight : (set.target_weight != null ? set.target_weight : "");
  const rVal = set.reps != null ? set.reps : (set.target_reps != null ? set.target_reps : "");
  openModal(`
    <h2>${esc(name)} · Serie ${set.set_number}</h2>
    <p class="meta">Objetivo: ${set.target_reps != null ? set.target_reps + " reps" : "—"}${set.target_weight != null ? " × " + set.target_weight + " kg" : ""}</p>
    <div class="row-2">
      <div><label>Peso real (kg)</label><input id="c-w" type="number" inputmode="decimal" step="0.5" value="${num(wVal)}"></div>
      <div><label>Reps reales</label><input id="c-r" type="number" inputmode="numeric" value="${num(rVal)}"></div>
    </div>
    <label>Sensaciones / comentario</label>
    <textarea id="c-c" placeholder="Ej: me sobró una rep, subir peso">${esc(set.comment || "")}</textarea>
    <div class="mt"><button class="btn" id="c-done">${set.done ? "Guardar cambios" : "✅ Completar serie"}</button></div>
    <div class="mt"><button class="btn ghost small" id="c-hist">📈 Ver evolución</button></div>
    <div class="mt"><button class="btn danger" id="c-del">🗑 Eliminar esta serie</button></div>
  `);
  $("#c-w").focus();
  $("#c-done").addEventListener("click", async () => {
    try {
      await api(`/api/sets/${set.id}`, "PATCH", { weight: $("#c-w").value, reps: $("#c-r").value, comment: $("#c-c").value, done: true });
      closeModal(); toast("Serie completada 💪"); render();
    } catch (e) { toast(e.message); }
  });
  $("#c-hist").addEventListener("click", async () => {
    const s = await api(`/api/sessions/${state.sessionId}`);
    for (const ex of s.exercises) if (ex.sets.some((x) => x.id === set.id)) return showHistory(ex.exercise_id);
  });
  $("#c-del").addEventListener("click", async () => {
    if (!confirm("¿Eliminar esta serie?")) return;
    await api(`/api/sets/${set.id}`, "DELETE");
    closeModal(); render();
  });
}

// ===================== Ejercicios (catálogo) =====================
async function renderExercises() {
  view.innerHTML = `<p class="empty">Cargando…</p>`;
  const exercises = await api("/api/exercises");
  const groups = {};
  exercises.forEach((e) => { (groups[e.muscle_group || "Otros"] ||= []).push(e); });
  view.innerHTML = Object.entries(groups).map(([g, list]) => `
    <div class="section-title">${esc(g)}</div>
    ${list.map((e) => `
      <div class="card">
        <div class="card-row">
          <div><h3 style="font-size:16px">${esc(e.name)}</h3></div>
          <div><button class="btn ghost small" data-hist="${e.id}">📈</button><button class="btn danger small" data-delex="${e.id}">🗑</button></div>
        </div>
      </div>`).join("")}
  `).join("");
  view.querySelectorAll("[data-hist]").forEach((el) => el.addEventListener("click", () => showHistory(+el.dataset.hist)));
  view.querySelectorAll("[data-delex]").forEach((el) =>
    el.addEventListener("click", async () => {
      if (!confirm("¿Borrar este ejercicio? Se borrará también su histórico.")) return;
      await api(`/api/exercises/${el.dataset.delex}`, "DELETE"); render();
    }));
}

function newExerciseModal() {
  openModal(`
    <h2>Nuevo ejercicio</h2>
    <label>Nombre</label>
    <input id="ex-name" placeholder="Ej: Hip thrust" autofocus>
    <label>Grupo muscular</label>
    <input id="ex-group" placeholder="Ej: Glúteo" list="groups">
    <datalist id="groups">
      <option>Pecho</option><option>Espalda</option><option>Pierna</option>
      <option>Hombro</option><option>Bíceps</option><option>Tríceps</option>
      <option>Glúteo</option><option>Abdomen</option><option>Cardio</option>
    </datalist>
    <div class="mt"><button class="btn" id="ex-save">Guardar</button></div>
    <div class="mt"><button class="btn secondary" onclick="closeModal()">Cancelar</button></div>
  `);
  $("#ex-save").addEventListener("click", async () => {
    try {
      await api("/api/exercises", "POST", { name: $("#ex-name").value, muscle_group: $("#ex-group").value });
      closeModal(); toast("Ejercicio añadido"); render();
    } catch (e) { toast(e.message); }
  });
}

// ===================== Progreso =====================
async function renderProgress() {
  view.innerHTML = `<p class="empty">Cargando…</p>`;
  const exercises = await api("/api/exercises");
  view.innerHTML = `
    <p class="meta" style="margin-bottom:12px">Elige un ejercicio para ver tu evolución y la tabla de pesos estimados.</p>
    ${exercises.map((e) => `
      <div class="card tap" data-hist="${e.id}">
        <div class="card-row">
          <div><h3 style="font-size:16px">${esc(e.name)}</h3><div class="meta">${esc(e.muscle_group || "")}</div></div>
          <span style="color:var(--accent);font-size:22px">›</span>
        </div>
      </div>`).join("")}
  `;
  view.querySelectorAll("[data-hist]").forEach((el) => el.addEventListener("click", () => showHistory(+el.dataset.hist)));
}

async function showHistory(exerciseId) {
  openModal(`<p class="empty">Cargando…</p>`);
  const h = await api(`/api/exercises/${exerciseId}/history`);
  openModal(`
    <h2>${esc(h.exercise.name)}</h2>
    <p class="meta">${esc(h.exercise.muscle_group || "")}</p>
    ${historyBlock(h, false)}
    <div class="mt"><button class="btn secondary" onclick="closeModal()">Cerrar</button></div>
  `);
}

// ===================== Ajustes =====================
async function renderSettings() {
  const sessions = await api("/api/sessions");
  const exCount = (await api("/api/exercises")).length;
  view.innerHTML = `
    <div class="card">
      <h3 style="font-size:16px">📦 Tus datos</h3>
      <div class="meta mt">Se guardan <b>en este dispositivo</b> (${sessions.length} entrenos, ${exCount} ejercicios).<br>No se envían a ningún servidor ni a internet.</div>
    </div>
    <div class="section-title">Copia de seguridad</div>
    <button class="btn" id="exp">⬇️ Exportar datos (guardar copia)</button>
    <button class="btn secondary mt" id="imp-btn">⬆️ Importar datos (restaurar copia)</button>
    <input type="file" id="imp" accept="application/json,.json" class="hidden">
    <div class="meta mt">Exporta de vez en cuando y guarda el archivo en Archivos/iCloud. Al importar se <b>reemplazan</b> todos los datos actuales.</div>
    <div class="section-title mt">Zona peligrosa</div>
    <button class="btn danger" id="wipe">🗑 Borrar todos mis datos</button>
    <div class="meta mt" style="text-align:center">Gym Tracker · funciona sin conexión</div>
  `;
  $("#exp").onclick = exportData;
  $("#imp-btn").onclick = () => $("#imp").click();
  $("#imp").onchange = (e) => {
    if (e.target.files[0] && confirm("Esto reemplazará TODOS tus datos actuales por los del archivo. ¿Continuar?"))
      importData(e.target.files[0]);
    e.target.value = "";
  };
  $("#wipe").onclick = () => {
    if (confirm("¿Borrar TODOS los entrenos y empezar de cero? (se mantiene el catálogo de ejercicios por defecto)")) {
      localStorage.removeItem(DB_KEY); DB = loadDB(); state.monthKey = null; toast("Datos borrados"); render();
    }
  };
}

render();
