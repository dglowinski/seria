// Workout session state machine. Pure functions: each takes a session and
// returns a new one, so the UI can save after every step and a reload picks up
// exactly where the user left off.
//
//   ready -> active -> rest -> active ... -> (optional) -> summary
//
// Two exercises marked as a pair are done in turns: after a set of one, a short
// rest, then a set of the other, until one of them runs out of sets.
//
// One tap finishes a set: it is saved as planned and the rest starts. The set
// can be nudged before the tap or during the rest, or undone. "rest" stores the
// time it ends, not a countdown, so coming back to the tab shows the right time
// left, and the next set can start by itself from that moment. "optional" is
// the step after the last planned set, when the session has optional extras on
// offer: add one, or finish.

import { TIME, PROGRESSION, TARGET_RIR, ACTIVITIES } from './rules.js';
import { fmtLoadShort, dayOptional, pairRestSec } from './planner.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const touch = (s, now) => { s.updatedAt = now; return s; };

/**
 * @param {object} plan
 * @param {string} dayId the session of the cycle to do
 * @param {number} [now]
 * @param {{easePct?: number, why?: string}} [opts] easePct: lighter loads today, after a long break
 */
export function startSession(plan, dayId, now = Date.now(), opts = {}) {
  const day = plan.days.find((d) => d.id === dayId);
  if (!day) throw new Error('That session is not in the plan.');
  const ease = Math.min(Math.max(Number(opts.easePct) || 0, 0), 30);
  return {
    id: `s-${now.toString(36)}`,
    dayId, title: day.title, run: plan.queue?.run || 1,
    restAfter: Number.isFinite(day.restAfter) ? day.restAfter : null, // the rest planned after this one
    easePct: ease, why: opts.why || '',
    planId: plan.id, planVersion: plan.version, rulesVersion: plan.rulesVersion,
    budgetMin: plan.minutes, estMinutes: day.estMinutes,
    startedAt: now, endedAt: null, updatedAt: now, status: 'active',
    exercises: day.exercises.map((ex) => sessionExercise(ex, ease)),
    optional: dayOptional(day).map(clone), // on offer for the end of this workout; one that is taken joins `exercises`
    cursor: { ex: 0, set: 0 },
    phase: 'ready',
    setStartedAt: null,
    rest: null,
    draft: null,
    hint: null,
    last: null, // the set finished last, for adjusting or undoing it during the rest
    lastSetEndedAt: null,
    log: [[0, 'start', dayId]],
  };
}

function sessionExercise(ex, ease = 0) {
  const load = ex.load ? ex.load.value : null;
  const step = ex.load?.step ?? PROGRESSION.defaultStep[ex.loadType] ?? 2.5;
  // Easing back in: the plan keeps its numbers, today's targets are lighter, rounded to what can be loaded.
  const eased = load != null && ease > 0 && ex.loadType !== 'bodyweight'
    ? Math.max(0, Math.round((Math.round((load * (1 - ease / 100)) / step) * step) * 100) / 100) : load;
  return {
    key: ex.key, exerciseId: ex.exerciseId, name: ex.name, pattern: ex.pattern, tier: ex.tier,
    equipment: ex.equipment, zone: ex.zone, loadType: ex.loadType,
    repLo: ex.repLo, repHi: ex.repHi, restSec: ex.restSec,
    step,
    swappedFrom: null,
    ...(ex.optional ? { optional: true } : {}),
    ...(ex.pair ? { pair: ex.pair } : {}),
    sets: Array.from({ length: ex.sets }, () => ({
      planned: { reps: ex.reps, load },
      target: { reps: ex.reps, load: eased },
      actual: null,
      status: 'pending',
      note: eased !== load ? `Eased by ${ease}% after a break` : null,
    })),
  };
}

export function current(s) {
  const ex = s.exercises[s.cursor.ex] || null;
  return { ex, set: ex ? ex.sets[s.cursor.set] : null, exIdx: s.cursor.ex, setIdx: s.cursor.set };
}

// ---------------------------------------------------------------- the log
// Every tap and every change is written down with its time, in seconds from
// the start of the workout: when a set began and ended, how long rests really
// took, what was adjusted, skipped, swapped or corrected. Nothing reads all of
// it yet; it is kept so the detail is there when it is wanted.

function ev(s, now, type, ...data) {
  (s.log = s.log || []).push([Math.round((now - s.startedAt) / 100) / 10, type, ...data]);
}

/** Note something that happened outside the workout steps, such as the screen going off. */
export function logEvent(session, type, data = [], now = Date.now()) {
  const s = clone(session);
  ev(s, now, type, ...data);
  return touch(s, now);
}

export function restLeftMs(s, now = Date.now()) {
  return s.rest ? Math.max(0, s.rest.endsAt - now) : 0;
}

/** True when the next set has no weight yet and the user must pick one. */
export function needsWeight(s) {
  const { ex, set } = current(s);
  return !!ex && !!set && ex.loadType !== 'bodyweight' && set.target.load == null;
}

export function setStartingWeight(session, value, step, now = Date.now()) {
  const s = clone(session);
  const { ex } = current(s);
  ex.step = step || ex.step;
  for (const st of ex.sets) if (st.status === 'pending') st.target.load = value;
  ev(s, now, 'weight', ex.key, value, ex.step);
  return touch(s, now);
}

/**
 * Set by hand, before a set: the weight for the sets still to come of the
 * exercise on screen, and the smallest step its equipment allows. Sets already
 * done keep what was lifted. A suggestion on screen for these sets gives way.
 */
export function setLoadAhead(session, value, step, now = Date.now()) {
  const s = clone(session);
  const { ex } = current(s);
  if (!ex) return session;
  if (Number(step) > 0) ex.step = Number(step);
  if (s.hint?.changes?.some((c) => c.exerciseKey === ex.key)) s.hint = null;
  if (value != null && Number.isFinite(Number(value))) {
    const v = Math.max(0, Math.round(Number(value) * 100) / 100);
    for (const st of ex.sets) if (st.status === 'pending') { st.target.load = v; st.note = null; }
    if (s.draft) s.draft.load = v;
  }
  ev(s, now, 'weight_ahead', ex.key, value ?? null, ex.step);
  return touch(s, now);
}

/** The smallest step of an exercise, changed while its workout runs. The workout writes it back with every set saved. */
export function setStep(session, exerciseId, step, now = Date.now()) {
  const stp = Number(step);
  if (!(stp > 0) || !session.exercises.some((ex) => ex.exerciseId === exerciseId && ex.step !== stp)) return session;
  const s = clone(session);
  for (const ex of s.exercises) if (ex.exerciseId === exerciseId) ex.step = stp;
  ev(s, now, 'step', exerciseId, stp);
  return touch(s, now);
}

/**
 * Start the set. `auto` marks a set that began by itself when the rest ran out.
 * The set remembers when it started and how long the rest before it really was.
 */
export function beginSet(session, now = Date.now(), { auto = false } = {}) {
  if (session.phase === 'optional') return session; // every set is done; only an extra or the end can follow
  if (needsWeight(session)) throw new Error('Pick a starting weight first.');
  const s = clone(session);
  const { set, exIdx, setIdx } = current(s);
  s.phase = 'active';
  s.setStartedAt = now;
  // The rest that led up to this set, as planned: a full one, or the short one inside a pair.
  if (s.rest && !s.rest.betweenExercises) set.restPlannedSec = s.rest.plannedSec;
  s.rest = null;
  set.startedAt = now;
  set.auto = auto;
  set.restBeforeSec = s.lastSetEndedAt ? Math.max(0, Math.round((now - s.lastSetEndedAt) / 1000)) : null;
  s.draft = { reps: set.target.reps, load: set.target.load, rir: null };
  ev(s, now, 'set_start', exIdx, setIdx, auto ? 'auto' : 'tap', set.restBeforeSec);
  return touch(s, now);
}

/** "Start now": the set began by itself, but the user is only starting it now. */
export function restartSet(session, now = Date.now()) {
  if (session.phase !== 'active') return session;
  const s = clone(session);
  const { set, exIdx, setIdx } = current(s);
  s.setStartedAt = now;
  set.startedAt = now;
  set.auto = false;
  set.restBeforeSec = s.lastSetEndedAt ? Math.max(0, Math.round((now - s.lastSetEndedAt) / 1000)) : null;
  ev(s, now, 'set_restart', exIdx, setIdx, set.restBeforeSec);
  return touch(s, now);
}

/** Not doing the set after all: go back without recording anything. */
export function cancelSet(session, now = Date.now()) {
  const s = clone(session);
  const { exIdx, setIdx } = current(s);
  s.phase = 'ready';
  s.setStartedAt = null;
  s.draft = null;
  ev(s, now, 'set_cancel', exIdx, setIdx);
  return touch(s, now);
}

const cleanReps = (v) => Math.min(Math.max(Math.round(v), 0), 99);
const cleanLoad = (v) => Math.max(Math.round(v * 100) / 100, 0);

/** Change what will be recorded for the set in progress: reps, weight, reps in reserve. */
export function editDraft(session, patch, now = Date.now()) {
  const s = clone(session);
  const before = { ...s.draft };
  s.draft = { ...s.draft, ...patch };
  if (s.draft.reps != null) s.draft.reps = cleanReps(s.draft.reps);
  if (s.draft.load != null) s.draft.load = cleanLoad(s.draft.load);
  for (const k of Object.keys(patch)) if (before[k] !== s.draft[k]) ev(s, now, 'adjust', s.cursor.ex, s.cursor.set, k, before[k] ?? null, s.draft[k] ?? null, 'before_finish');
  return touch(s, now);
}

/**
 * "Finish set": one tap. The set is saved as planned (or as adjusted while it
 * ran) and the rest starts. After the last set of the workout, it ends.
 */
export function finishSet(session, now = Date.now()) {
  if (session.phase === 'optional') return session;
  const s = clone(session);
  const { ex, set, exIdx, setIdx } = current(s);
  const d = s.draft || { reps: set.target.reps, load: set.target.load, rir: null };
  set.actual = {
    reps: d.reps,
    load: d.load,
    rir: d.rir ?? null,
    at: now,
    seconds: s.setStartedAt ? Math.max(0, Math.round((now - s.setStartedAt) / 1000)) : null,
  };
  set.status = 'done';
  s.last = { key: ex.key, set: setIdx, startedAt: s.setStartedAt, endedBefore: s.lastSetEndedAt ?? null };
  s.lastSetEndedAt = now;
  s.draft = null;
  s.setStartedAt = null;
  s.hint = null; // a change made after the set before stays in the targets; its card goes
  s.hintUndone = false;
  ev(s, now, 'set_finish', exIdx, setIdx, d.reps, d.load, set.actual.seconds);
  // A weight changed by hand carries to the sets still to come.
  if (d.load != null && d.load !== set.target.load) {
    for (const st of ex.sets) if (st.status === 'pending') st.target.load = d.load;
  }
  if (!advance(s)) return wrapUp(s, now);
  const next = s.exercises[s.cursor.ex];
  const swap = next.key !== ex.key && !!ex.pair && next.pair === ex.pair; // the other exercise of the pair is up
  const moving = next.key !== ex.key && !swap; // on to another station
  const restSec = swap ? pairRestSec(ex, next) : moving ? TIME.transitionSec : ex.restSec;
  s.phase = 'rest';
  s.rest = { startedAt: now, endsAt: now + restSec * 1000, plannedSec: restSec, betweenExercises: moving, ...(swap ? { swap: true } : {}) };
  ev(s, now, 'rest_start', restSec, swap ? 'other_of_pair' : moving ? 'next_exercise' : 'next_set');
  return touch(s, now);
}

/** The set finished last, while the workout is still running, or null. */
export function lastSet(s) {
  if (!s.last || s.status !== 'active') return null;
  const exIdx = s.exercises.findIndex((x) => x.key === s.last.key);
  const st = exIdx >= 0 ? s.exercises[exIdx].sets[s.last.set] : null;
  return st && st.status === 'done' ? { ex: s.exercises[exIdx], set: st, exIdx, setIdx: s.last.set } : null;
}

/** During the rest: correct the set just finished. A new weight carries to the sets still to come. */
export function adjustLast(session, patch, now = Date.now()) {
  const s = clone(session);
  const L = lastSet(s);
  if (!L) return session;
  revertHint(s); // a change made from the old numbers no longer holds; it is worked out again
  s.hintUndone = false;
  const a = L.set.actual;
  const before = { reps: a.reps, load: a.load, rir: a.rir };
  if (patch.reps != null) a.reps = cleanReps(patch.reps);
  if (patch.load != null) a.load = cleanLoad(patch.load);
  if ('rir' in patch) a.rir = patch.rir ?? null;
  for (const k of Object.keys(patch)) if (before[k] !== a[k]) ev(s, now, 'adjust', L.exIdx, L.setIdx, k, before[k] ?? null, a[k] ?? null, 'after_finish');
  if (patch.load != null && a.load !== before.load) for (const st of L.ex.sets) if (st.status === 'pending') st.target.load = a.load;
  return touch(s, now);
}

/** Finished by mistake: the set is open again, its clock still running from when it started. */
export function undoFinish(session, now = Date.now()) {
  const s = clone(session);
  const L = lastSet(s);
  if (!L || s.phase === 'active') return session;
  revertHint(s);
  s.hintUndone = false;
  const a = L.set.actual;
  L.set.actual = null;
  L.set.status = 'pending';
  s.cursor = { ex: L.exIdx, set: L.setIdx };
  s.phase = 'active';
  s.setStartedAt = s.last.startedAt || now;
  s.lastSetEndedAt = s.last.endedBefore;
  s.rest = null;
  s.draft = { reps: a.reps, load: a.load, rir: a.rir ?? null };
  s.last = null;
  ev(s, now, 'undo', L.exIdx, L.setIdx);
  return touch(s, now);
}

const firstPending = (ex) => ex.sets.findIndex((st) => st.status === 'pending');

/** The other exercise of a pair. `live`: only when it still has sets to do. Returns its position, or -1. */
export function mateIdx(s, exIdx = s.cursor.ex, live = true) {
  const ex = s.exercises[exIdx];
  if (!ex?.pair) return -1;
  return s.exercises.findIndex((x, i) => i !== exIdx && x.pair === ex.pair && (!live || firstPending(x) >= 0));
}

function advance(s) {
  // In a pair the two take turns while both have sets left.
  const mate = mateIdx(s);
  if (mate >= 0) { s.cursor = { ex: mate, set: firstPending(s.exercises[mate]) }; return true; }
  for (let e = s.cursor.ex; e < s.exercises.length; e++) {
    const idx = s.exercises[e].sets.findIndex((st) => st.status === 'pending');
    if (idx >= 0) { s.cursor = { ex: e, set: idx }; return true; }
  }
  for (let e = 0; e < s.cursor.ex; e++) {
    const idx = s.exercises[e].sets.findIndex((st) => st.status === 'pending');
    if (idx >= 0) { s.cursor = { ex: e, set: idx }; return true; }
  }
  return false;
}

export function skipSet(session, now = Date.now()) {
  const s = clone(session);
  const { ex, set, exIdx, setIdx } = current(s);
  ev(s, now, 'skip_set', exIdx, setIdx);
  // A set added by hand that is not done after all simply goes: nothing planned was missed.
  // If it was the only thing left, the workout is back on its last step, where it was added.
  if (set.extra) {
    ex.sets.splice(setIdx, 1);
    if (!s.exercises.some((x) => x.sets.some((st) => st.status === 'pending'))) { s.draft = null; s.setStartedAt = null; s.hint = null; return wrapUp(s, now); }
    return afterSkip(s, now);
  }
  set.status = 'skipped';
  return afterSkip(s, now);
}

/** Drop the exercise for today: its remaining sets are saved as skipped. */
export function dropExercise(session, now = Date.now()) {
  const s = clone(session);
  const { ex } = current(s);
  ex.sets = ex.sets.filter((st) => !(st.extra && st.status === 'pending'));
  for (const st of ex.sets) if (st.status === 'pending') st.status = 'skipped';
  ex.dropped = true;
  ev(s, now, 'drop', ex.key);
  return afterSkip(s, now);
}
export const skipExercise = dropExercise;

/** Are there other exercises with sets still to do? */
export const hasOthers = (s) => s.exercises.some((x, i) => i !== s.cursor.ex && x.sets.some((st) => st.status === 'pending'));

/**
 * Machine busy, or not now: the exercise goes to the back of the workout and
 * the next one comes up. It returns when the others are done.
 */
export function postponeExercise(session, now = Date.now()) {
  if (!hasOthers(session)) return session;
  const s = clone(session);
  const at = s.cursor.ex;
  const mate = s.exercises[mateIdx(s, at, false)] || null;
  const [ex] = s.exercises.splice(at, 1);
  ex.postponed = (ex.postponed || 0) + 1;
  s.exercises.push(ex);
  s.cursor = { ex: Math.min(at, s.exercises.length - 1), set: 0 };
  // Put off, it is no longer done in turns: its partner carries on alone, and comes first if it has sets left.
  if (mate) {
    delete mate.pair; delete ex.pair;
    if (firstPending(mate) >= 0) s.cursor = { ex: s.exercises.indexOf(mate), set: firstPending(mate) };
  }
  ev(s, now, 'later', ex.key);
  return afterSkip(s, now);
}

/**
 * Split the pair the current exercise is in, for today: the two are done one
 * after the other, each with its own rests. For when one station is taken.
 */
export function unpair(session, now = Date.now()) {
  const at = mateIdx(session, session.cursor.ex, false);
  if (at < 0) return session;
  const s = clone(session);
  const { ex } = current(s);
  const mate = s.exercises[at];
  delete ex.pair; delete mate.pair;
  // The one that comes first in the workout is finished first.
  if (at < s.cursor.ex && firstPending(mate) >= 0 && s.phase !== 'active') {
    s.cursor = { ex: at, set: firstPending(mate) };
    s.draft = null; s.hint = null;
  }
  if (s.rest) delete s.rest.swap;
  ev(s, now, 'unpair', ex.key, mate.key);
  return touch(s, now);
}

/** Move to another exercise that still has sets to do. A set in progress is put down first. */
export function goToExercise(session, exIdx, now = Date.now()) {
  const target = session.exercises[exIdx];
  const idx = target ? target.sets.findIndex((st) => st.status === 'pending') : -1;
  if (idx < 0) return session;
  const s = clone(session);
  s.cursor = { ex: exIdx, set: idx };
  s.draft = null;
  s.setStartedAt = null;
  s.hint = null;
  if (s.phase !== 'rest') s.phase = 'ready';
  ev(s, now, 'jump', s.exercises[exIdx].key);
  return touch(s, now);
}

function afterSkip(s, now) {
  s.draft = null;
  s.setStartedAt = null;
  s.hint = null;
  if (!advance(s)) return endSession(s, now);
  if (s.phase !== 'rest') s.phase = 'ready';
  return touch(s, now);
}

export function addRest(session, seconds, now = Date.now()) {
  const s = clone(session);
  if (!s.rest) return s;
  s.rest.endsAt = Math.max(s.rest.endsAt, now) + seconds * 1000;
  ev(s, now, 'rest_extend', seconds);
  return touch(s, now);
}

export function skipRest(session, now = Date.now()) {
  const s = clone(session);
  s.rest = null;
  s.phase = 'ready';
  ev(s, now, 'rest_skip');
  return touch(s, now);
}

/**
 * Swap the current exercise for another one, for this session only.
 * `sub` is a plan-style exercise entry for the substitute (name, loadType...).
 */
export function substitute(session, sub, now = Date.now()) {
  const s = clone(session);
  const { ex } = current(s);
  const from = ex.swappedFrom || { exerciseId: ex.exerciseId, name: ex.name };
  ev(s, now, 'swap', ex.exerciseId, sub.exerciseId);
  Object.assign(ex, {
    exerciseId: sub.exerciseId, name: sub.name, pattern: sub.pattern, equipment: sub.equipment,
    zone: sub.zone, loadType: sub.loadType, step: sub.step, swappedFrom: from,
  });
  for (const st of ex.sets) {
    if (st.status !== 'pending') continue;
    st.target.load = sub.loadType === 'bodyweight' ? (sub.load ?? 0) : (sub.load ?? null);
    st.note = `Swapped in for ${from.name}`;
  }
  s.hint = null;
  if (s.phase === 'active') { s.phase = 'ready'; s.setStartedAt = null; s.draft = null; }
  return touch(s, now);
}

/** Fix a set that was saved wrongly, during the session or later from History. */
export function editSet(session, exIdx, setIdx, actual, now = Date.now()) {
  const s = clone(session);
  const st = s.exercises[exIdx]?.sets[setIdx];
  if (!st) return s;
  const before = st.actual ? [st.actual.reps, st.actual.load, st.actual.rir ?? null] : null;
  st.actual = {
    ...(st.actual || { at: now, seconds: null }),
    reps: cleanReps(actual.reps),
    load: actual.load == null ? null : Math.max(actual.load, 0),
    rir: actual.rir ?? null,
    edited: true,
  };
  ev(s, now, 'edit', exIdx, setIdx, before, [st.actual.reps, st.actual.load, st.actual.rir]);
  if (st.status !== 'done') {
    st.status = 'done';
    // On the last step, with optional extras on offer, the workout stays open: only the user ends it there.
    if (s.status === 'active' && s.phase !== 'optional' && !advanceIfCursorDone(s)) return endSession(s, now);
  }
  return touch(s, now);
}

function advanceIfCursorDone(s) {
  const { set } = current(s);
  if (set && set.status === 'pending') return true;
  return advance(s);
}

export function endSession(session, now = Date.now()) {
  const s = session.status === 'active' ? clone(session) : session;
  for (const ex of s.exercises) {
    ex.sets = ex.sets.filter((st) => !(st.extra && st.status === 'pending')); // a set added by hand and not done leaves no trace
    for (const st of ex.sets) if (st.status === 'pending') st.status = 'skipped';
  }
  // An optional extra or an exercise added by hand that was never started leaves no trace either: not doing it is not a miss.
  s.exercises = s.exercises.filter((ex) => !((ex.optional || ex.added) && !ex.sets.some((st) => st.status === 'done')));
  s.status = 'done';
  s.endedAt = s.endedAt || now;
  s.phase = 'summary';
  s.rest = null;
  s.draft = null;
  s.setStartedAt = null;
  s.hint = null;
  s.last = null;
  ev(s, now, 'end');
  return touch(s, now);
}

// ---------------------------------------------------------------- optional extras

/** The session's optional exercises that are still on offer: not in the workout yet. */
export function optionalLeft(s) {
  if (s.status !== 'active') return [];
  return (s.optional || []).filter((o) => !s.exercises.some((x) => x.key === o.key || x.exerciseId === o.exerciseId || x.swappedFrom?.exerciseId === o.exerciseId));
}

// The planned sets are through. With optional extras still on offer the workout
// stays open on that step: add one, or finish. With none, it ends.
function wrapUp(s, now) {
  if (!optionalLeft(s).length) return endSession(s, now);
  s.phase = 'optional';
  s.rest = null;
  ev(s, now, 'optional_offer');
  return touch(s, now);
}

/**
 * Take one of the optional extras. It joins the end of the workout as an
 * exercise of its own. Taken after the planned sets are done, it comes up at
 * once; taken earlier, it waits its turn at the end.
 */
export function addOptional(session, key, now = Date.now()) {
  const o = optionalLeft(session).find((x) => x.key === key);
  if (!o) return session;
  const s = clone(session);
  s.exercises.push(sessionExercise(o, s.easePct || 0));
  ev(s, now, 'optional_add', o.key);
  if (s.phase === 'optional') {
    s.cursor = { ex: s.exercises.length - 1, set: 0 };
    s.phase = 'ready';
    s.rest = null;
    s.draft = null;
    s.setStartedAt = null;
  }
  return touch(s, now);
}

/**
 * Do one of the optional extras right now, in place of the exercise that is
 * up: its station is taken. The extra comes up at once, and the exercise it
 * pushed aside is next after it.
 */
export function optionalNow(session, key, now = Date.now()) {
  const o = optionalLeft(session).find((x) => x.key === key);
  if (!o || session.phase === 'active' || session.phase === 'optional') return session;
  const s = clone(session);
  const at = s.cursor.ex;
  const cur = s.exercises[at];
  // Put off, it is no longer done in turns.
  const mate = s.exercises[mateIdx(s, at, false)] || null;
  if (mate) { delete mate.pair; delete cur.pair; }
  cur.postponed = (cur.postponed || 0) + 1;
  s.exercises.splice(at, 0, sessionExercise(o, s.easePct || 0));
  s.cursor = { ex: at, set: 0 };
  s.draft = null;
  s.setStartedAt = null;
  s.hint = null;
  if (s.rest) delete s.rest.swap;
  if (s.phase !== 'rest') s.phase = 'ready';
  ev(s, now, 'optional_add', o.key);
  ev(s, now, 'later', cur.key);
  return touch(s, now);
}

// ---------------------------------------------------------------- added by hand

// With every set done the workout waits on its last step; something added there comes up at once.
function comeUp(s, exIdx, setIdx) {
  s.cursor = { ex: exIdx, set: setIdx };
  s.phase = 'ready';
  s.rest = null;
  s.draft = null;
  s.setStartedAt = null;
  s.hint = null;
}

/**
 * One more set of an exercise, added by hand. It aims for what the last set of
 * that exercise aimed for, at the weight last lifted. It is extra work: it goes
 * on record, but it is never held against the plan, and it is gone again if it
 * is not done. With `go` the workout moves to that set now, unless a set is running.
 */
export function addSet(session, exIdx = session.cursor.ex, now = Date.now(), { go = false } = {}) {
  if (session.status !== 'active' || !session.exercises[exIdx]) return session;
  const s = clone(session);
  const ex = s.exercises[exIdx];
  const last = ex.sets[ex.sets.length - 1];
  const lifted = [...ex.sets].reverse().find((st) => st.status === 'done' && st.actual?.load != null)?.actual.load;
  const target = { reps: last.target.reps, load: lifted ?? last.target.load };
  ex.sets.push({ planned: { ...target }, target, actual: null, status: 'pending', note: 'Added by hand', extra: true });
  delete ex.dropped;
  ev(s, now, 'set_add', ex.key);
  const idx = ex.sets.findIndex((st) => st.status === 'pending');
  if (s.phase === 'optional' || (go && s.phase !== 'active' && s.cursor.ex !== exIdx)) {
    const resting = s.phase === 'rest' && session.rest;
    comeUp(s, exIdx, idx);
    // A rest that was running still counts, now as the rest between two sets of this exercise.
    if (resting) {
      const from = session.rest.startedAt;
      s.phase = 'rest';
      s.rest = { startedAt: from, endsAt: Math.max(from + ex.restSec * 1000, now), plannedSec: ex.restSec, betweenExercises: false };
    }
  }
  return touch(s, now);
}

/**
 * An exercise added by hand during the workout. It joins the end as an
 * exercise of its own; with every set done it comes up at once. `entry` is a
 * plan-style exercise: name, sets, reps, range, rest, weight.
 */
export function addExercise(session, entry, now = Date.now()) {
  if (session.status !== 'active' || !entry?.exerciseId) return session;
  if (session.exercises.some((x) => x.exerciseId === entry.exerciseId && x.sets.some((st) => st.status === 'pending'))) return session;
  const s = clone(session);
  let n = 1;
  while (s.exercises.some((x) => x.key === `x${n}`)) n++;
  const ex = sessionExercise({ ...entry, key: `x${n}`, optional: false, pair: null }, s.easePct || 0);
  ex.added = true;
  s.exercises.push(ex);
  ev(s, now, 'exercise_add', ex.key);
  if (s.phase === 'optional') comeUp(s, s.exercises.length - 1, 0);
  return touch(s, now);
}

// ---------------------------------------------------------------- effort

/**
 * What to aim for on this set, in words: stop at the target, or push on.
 * Sets before the last stop with reps in reserve; the last set of an exercise
 * may go past the target (rule EFF-1).
 */
export function effortCue(ex, setIdx, level = 'intermediate') {
  const target = ex.sets[setIdx]?.target.reps;
  const isLast = !ex.sets.some((st, i) => i > setIdx && st.status === 'pending');
  const [lo, hi] = TARGET_RIR[level] || TARGET_RIR.intermediate;
  if (!isLast) {
    return { push: false, title: `Stop at ${target}`, text: `Do ${target} good reps and stop there, even if more are in you. Leave ${lo}-${hi} in the tank; the last set is the one to push.` };
  }
  const short = ex.tier === 'main' && level === 'novice' ? 2 : 1;
  return {
    push: true,
    title: `Last set: ${target} or more`,
    text: `Keep going past ${target} while the reps stay clean, and stop ${short} short of failure. Add the extra reps with +1: they show when you are ready for more weight.`,
  };
}

/** How long the rests really were, against what was planned (between sets of one exercise). */
export function restStats(s) {
  let planned = 0; let actual = 0; let n = 0;
  for (const ex of s.exercises) {
    ex.sets.forEach((st, i) => {
      if (st.status !== 'done' || !Number.isFinite(st.restBeforeSec)) return;
      // In a pair the rest before a set is the short one after the other exercise's set.
      if (ex.pair && Number.isFinite(st.restPlannedSec)) { planned += st.restPlannedSec; actual += st.restBeforeSec; n++; return; }
      if (i === 0 || ex.sets[i - 1].status !== 'done') return;
      planned += ex.restSec; actual += st.restBeforeSec; n++;
    });
  }
  return n ? { count: n, planned: Math.round(planned / n), actual: Math.round(actual / n) } : null;
}

// ---------------------------------------------------------------- hints

/** A suggestion only counts while it still points at sets that are not done. */
export function hintApplies(session, hint) {
  if (!hint || session.status !== 'active') return false;
  return hint.changes.some((c) => pendingTargets(session, c).length > 0);
}

function pendingTargets(session, change) {
  const ex = session.exercises.find((x) => x.key === change.exerciseKey);
  if (!ex) return [];
  const wanted = change.setIndexes;
  return ex.sets.map((st, i) => ({ st, i })).filter(({ st, i }) => st.status === 'pending' && (!wanted || wanted.includes(i)));
}

/**
 * Put a change into effect for the sets still to come. It is made at once and
 * stays on screen with its reason and an Undo; a newer one replaces it.
 */
export function applyHint(session, hint, now = Date.now()) {
  const s = clone(session);
  revertHint(s);
  const undo = [];
  for (const c of hint.changes) {
    const ex = s.exercises.find((x) => x.key === c.exerciseKey);
    if (!ex) continue;
    const wanted = c.setIndexes;
    ex.sets.forEach((st, i) => {
      if (st.status !== 'pending' || (wanted && !wanted.includes(i))) return;
      if (c.field !== 'load' && c.field !== 'reps') return;
      undo.push({ key: ex.key, i, load: st.target.load, reps: st.target.reps, note: st.note ?? null });
      if (c.field === 'load') st.target.load = c.value;
      if (c.field === 'reps') st.target.reps = c.value;
      st.note = c.reason;
    });
    if (c.field === 'rest') { undo.push({ key: ex.key, restSec: ex.restSec }); ex.restSec = c.value; }
  }
  if (!undo.length) return session;
  s.hint = { ...hint, applied: true, undo };
  s.hintUndone = false;
  ev(s, now, 'hint_apply', hint.source, hint.changes.map((c) => [c.field, c.value]));
  return touch(s, now);
}

// Put the targets back to what they were before the change on screen was made.
function revertHint(s) {
  const h = s.hint;
  s.hint = null;
  if (!h?.applied) return false;
  for (const u of h.undo || []) {
    const ex = s.exercises.find((x) => x.key === u.key);
    if (!ex) continue;
    if ('restSec' in u) { ex.restSec = u.restSec; continue; }
    const st = ex.sets[u.i];
    if (st && st.status === 'pending') { st.target.load = u.load; st.target.reps = u.reps; st.note = u.note; }
  }
  return true;
}

/** The session as it would be without the change on screen. Nothing is logged. */
export function withoutHint(session) {
  if (!session.hint) return session;
  const s = clone(session);
  revertHint(s);
  return s;
}

/** "Undo" on the change for the sets to come: the targets go back, and it is not made again for this set. */
export function undoHint(session, now = Date.now()) {
  if (!session.hint?.applied) return session;
  const s = clone(session);
  const src = s.hint.source;
  revertHint(s);
  s.hintUndone = true;
  ev(s, now, 'hint_undo', src);
  return touch(s, now);
}

/** Take the change card off the screen. The targets stay as they are. */
export function setHint(session, hint, now = Date.now()) {
  const s = clone(session);
  if (!hint && s.hint) ev(s, now, 'hint_seen', s.hint.source);
  s.hint = hint;
  return touch(s, now);
}

// ---------------------------------------------------------------- other activity

/**
 * A run, a ride, a game: logged by how long it took and how hard it was. It is
 * kept with the workouts, with no exercises, and counts toward recovery.
 * @param {{type: string, minutes: number, effort: string, daysAgo?: number, note?: string}} a
 */
export function newActivity({ type, minutes, effort = 'moderate', daysAgo = 0, note = '' }, now = Date.now()) {
  const kind = ACTIVITIES[type] ? type : 'other';
  const mins = Math.min(Math.max(Math.round(Number(minutes)) || 0, 1), 600);
  let end = now;
  if (daysAgo > 0) { const d = new Date(now); d.setHours(18, 0, 0, 0); end = d.getTime() - daysAgo * 864e5; }
  return {
    id: `a-${now.toString(36)}`, kind: 'activity', activity: kind, title: ACTIVITIES[kind].label,
    minutes: mins, effort, note: String(note || '').slice(0, 200),
    startedAt: end - mins * 60000, endedAt: end, updatedAt: now, status: 'done',
    exercises: [],
  };
}

// ---------------------------------------------------------------- summary

const joinAnd = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

export function counts(s) {
  let total = 0; let done = 0; let skipped = 0;
  for (const ex of s.exercises) for (const st of ex.sets) {
    total++;
    if (st.status === 'done') done++;
    if (st.status === 'skipped') skipped++;
  }
  return { total, done, skipped };
}

export function exerciseSummary(ex) {
  const done = ex.sets.filter((st) => st.status === 'done');
  // Sets added by hand are extra work: listed with the rest, but not compared with the plan.
  const own = ex.sets.filter((st) => !st.extra);
  const extra = done.filter((st) => st.extra).length;
  const skipped = own.filter((st) => st.status === 'skipped').length;
  const p0 = ex.sets[0].planned;
  const sameReps = own.every((st) => st.planned.reps === p0.reps);
  const planLoad = p0.load != null || ex.loadType === 'bodyweight' ? ` at ${fmtLoadShort(ex.loadType, p0.load)}` : '';
  const plan = `${own.length} × ${sameReps ? p0.reps : own.map((st) => st.planned.reps).join('/')}${planLoad}`;
  const notes = [];
  let short = 0; let over = 0; let lower = 0; let higher = 0;
  for (const st of done) {
    if (st.extra) continue;
    short += Math.max(0, st.planned.reps - st.actual.reps);
    over += Math.max(0, st.actual.reps - st.planned.reps);
    if (st.planned.load != null && st.actual.load != null) {
      if (st.actual.load < st.planned.load) lower++;
      if (st.actual.load > st.planned.load) higher++;
    }
  }
  let doneText = 'not done';
  if (done.length) {
    const loads = [...new Set(done.map((st) => st.actual.load))];
    doneText = `${joinAnd(done.map((st) => String(st.actual.reps)))} reps`;
    if (loads.length === 1 && (p0.load == null || loads[0] !== p0.load) && ex.loadType !== 'bodyweight') doneText += ` at ${fmtLoadShort(ex.loadType, loads[0])}`;
    if (loads.length === 1 && ex.loadType === 'bodyweight' && loads[0]) doneText += ` with ${loads[0]} kg added`;
    if (loads.length > 1) {
      const lastLower = done.length > 1 && done[done.length - 1].actual.load < done[0].actual.load;
      notes.push(lastLower ? 'Last set with a lower load' : `Loads: ${done.map((st) => fmtLoadShort(ex.loadType, st.actual.load)).join(', ')}`);
    }
  }
  if (p0.load == null && ex.loadType !== 'bodyweight' && done.length) notes.push('Starting weight chosen');
  if (skipped) notes.push(`${skipped} set${skipped === 1 ? '' : 's'} skipped`);
  if (ex.swappedFrom) notes.push(`Swapped in for ${ex.swappedFrom.name}`);
  if (ex.optional) notes.push('Optional extra');
  if (ex.added) notes.push('Added by hand');
  if (extra) notes.push(`${extra} extra set${extra === 1 ? '' : 's'}`);
  if (done.some((st) => st.actual.edited)) notes.push('Corrected by hand');
  let verdict = 'as planned';
  if (!done.length) verdict = 'skipped';
  else if (short > 0 || lower > 0 || skipped > 0) verdict = 'below plan';
  else if (over > 0 || higher > 0) verdict = 'above plan';
  return { name: ex.name, plan, doneText, notes, verdict, short, over, lower, higher, skipped, doneCount: done.length };
}

export function summarize(s) {
  const c = counts(s);
  const end = s.endedAt || s.updatedAt;
  const lines = s.exercises.map(exerciseSummary);
  const highlights = [];
  for (const l of lines) {
    if (l.verdict === 'skipped') highlights.push(`${l.name}: skipped`);
    else if (l.skipped) highlights.push(`${l.name}: ${l.skipped} set${l.skipped === 1 ? '' : 's'} skipped`);
  }
  for (const l of lines) {
    if (!l.doneCount) continue;
    if (l.lower) highlights.push(`${l.name}: load lowered on ${l.lower} set${l.lower === 1 ? '' : 's'}`);
    else if (l.short) highlights.push(`${l.name}: ${l.short} rep${l.short === 1 ? '' : 's'} under plan`);
    else if (l.higher) highlights.push(`${l.name}: load raised on ${l.higher} set${l.higher === 1 ? '' : 's'}`);
    else if (l.over) highlights.push(`${l.name}: ${l.over} rep${l.over === 1 ? '' : 's'} over plan`);
  }
  return {
    minutes: Math.max(1, Math.round((end - s.startedAt) / 60000)),
    ...c,
    lines,
    highlights,
    onPlan: highlights.length === 0,
    rests: restStats(s),
  };
}

// ---------------------------------------------------------------- reading the log

const mmss = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/** The saved log as lines to read: the time from the start, and what happened. */
export function readLog(s) {
  const name = (ref) => (typeof ref === 'number' ? s.exercises[ref]?.name : s.exercises.find((x) => x.key === ref)?.name) || 'exercise';
  const setOf = (e, i) => `${name(e)}, set ${i + 1}`;
  const out = [];
  for (const [t, type, ...d] of s.log || []) {
    let text = null;
    if (type === 'start') text = 'Workout started';
    else if (type === 'set_start') text = `${setOf(d[0], d[1])} started${d[2] === 'auto' ? ' by itself' : ''}${d[3] != null ? ` after ${mmss(d[3])} of rest` : ''}`;
    else if (type === 'set_restart') text = `${setOf(d[0], d[1])}: "Start now", clock reset`;
    else if (type === 'set_cancel') text = `${setOf(d[0], d[1])}: put down, not started yet`;
    else if (type === 'set_finish') text = `${setOf(d[0], d[1])} finished: ${d[2]} reps${d[3] != null ? ` at ${d[3]}` : ''}${d[4] != null ? `, ${d[4]} s under load` : ''}`;
    else if (type === 'adjust') text = `${setOf(d[0], d[1])}: ${d[2] === 'rir' ? 'reps left in the tank' : d[2] === 'load' ? 'weight' : 'reps'} ${d[3] ?? 'not set'} → ${d[4] ?? 'not set'}${d[5] === 'after_finish' ? ' during the rest' : ''}`;
    else if (type === 'undo') text = `${setOf(d[0], d[1])}: finish undone`;
    else if (type === 'rest_start') text = `Rest of ${mmss(d[0])} started${d[1] === 'next_exercise' ? ', moving to the next exercise' : d[1] === 'other_of_pair' ? ', then the other exercise of the pair' : ''}`;
    else if (type === 'unpair') text = `${name(d[0])} and ${name(d[1])}: no longer done in turns today`;
    else if (type === 'rest_extend') text = `Rest made ${d[0]} s longer`;
    else if (type === 'rest_skip') text = 'Rest cut short';
    else if (type === 'skip_set') text = `${setOf(d[0], d[1])} skipped`;
    else if (type === 'drop') text = `${name(d[0])} dropped for today`;
    else if (type === 'later') text = `${name(d[0])} put off until later`;
    else if (type === 'jump') text = `Moved to ${name(d[0])}`;
    else if (type === 'swap') text = 'Exercise swapped for another';
    else if (type === 'weight') text = `${name(d[0])}: starting weight ${d[1]}, step ${d[2]}`;
    else if (type === 'weight_ahead') text = `${name(d[0])}: weight for the sets to come ${d[1] ?? 'as it was'}, step ${d[2]}`;
    else if (type === 'step') text = `${s.exercises.find((x) => x.exerciseId === d[0])?.name || 'Exercise'}: smallest step now ${d[1]}`;
    else if (type === 'edit') text = `${setOf(d[0], d[1])} corrected by hand`;
    else if (type === 'hint_apply') text = `Targets changed for the sets to come (${d[0] === 'rules' ? 'training rules' : d[0]})`;
    else if (type === 'hint_undo') text = 'That change was undone';
    else if (type === 'screen_off') text = 'Screen off, or the app left';
    else if (type === 'screen_on') text = 'Back on screen';
    else if (type === 'optional_offer') text = 'Planned sets done. Optional extras on offer';
    else if (type === 'optional_add') text = `${name(d[0])} added as an optional extra`;
    else if (type === 'set_add') text = `${name(d[0])}: one more set added by hand`;
    else if (type === 'exercise_add') text = `${name(d[0])} added by hand`;
    else if (type === 'end') text = 'Workout ended';
    if (text) out.push({ at: mmss(t), text });
  }
  return out;
}
