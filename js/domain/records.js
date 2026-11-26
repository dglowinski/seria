// What the workouts on record say about one exercise, or about one machine:
// every time it was done, with the sets, newest first. Pure functions over the
// saved sessions; nothing here is stored.

import { allExercises, equipmentList } from './catalog.js';

const gym = (s) => s && s.kind !== 'activity' && s.status === 'done' && Array.isArray(s.exercises);
const round2 = (v) => Math.round(v * 100) / 100;

/** The strongest set of a list: the heaviest, and among those the one with most reps. */
function topOf(sets) {
  let top = null;
  for (const st of sets) {
    const load = st.load ?? 0;
    if (!top || load > top.load || (load === top.load && st.reps > top.reps)) top = { load, reps: st.reps };
  }
  return top;
}

/** Sets in the order done, with neighbours at the same weight put together: [{ load, reps: [8, 8, 7] }]. */
function groupsOf(sets) {
  const out = [];
  for (const st of sets) {
    const last = out[out.length - 1];
    if (last && last.load === (st.load ?? null)) last.reps.push(st.reps); else out.push({ load: st.load ?? null, reps: [st.reps] });
  }
  return out;
}

/** One exercise in one workout, as a line of history. Null when no set of it was done. */
function entryOf(session, ex) {
  const done = ex.sets.filter((st) => st.status === 'done' && st.actual).map((st) => ({ reps: st.actual.reps, load: st.actual.load ?? null, rir: st.actual.rir ?? null, extra: !!st.extra }));
  if (!done.length) return null;
  const own = ex.sets.filter((st) => !st.extra);
  const p0 = ex.sets[0]?.planned || null;
  return {
    sessionId: session.id, at: session.startedAt, title: session.title,
    exerciseId: ex.exerciseId, name: ex.name, loadType: ex.loadType,
    sets: done, groups: groupsOf(done), top: topOf(done),
    reps: done.filter((st) => !st.extra).reduce((n, st) => n + st.reps, 0), // all the reps of the planned sets, to compare one time with the next
    // What the plan asked for that day. A swapped-in exercise carried another one's numbers, so it has none of its own.
    planned: ex.swappedFrom || !p0 ? null : { sets: own.length, reps: p0.reps, load: p0.load ?? null },
    skipped: own.filter((st) => st.status !== 'done').length,
    swappedFrom: ex.swappedFrom?.name || null, added: !!ex.added, optional: !!ex.optional,
    delta: null,
  };
}

/** How it moved against the time before: more weight on the strongest set, or, at the same weight, more reps in all. */
function deltaOf(now, before) {
  if (!before) return null;
  const load = round2(now.top.load - before.top.load);
  if (load) return { load };
  const reps = now.reps - before.reps;
  return reps ? { reps } : null;
}

/**
 * Every workout in which an exercise was done, newest first.
 * @param {object[]} sessions all saved sessions
 * @param {string} exerciseId
 * @param {{skip?: string}} [opts] skip: one session to leave out, the workout in progress
 */
export function exerciseHistory(sessions, exerciseId, { skip = null } = {}) {
  const list = [];
  const past = (sessions || []).filter((s) => gym(s) && s.id !== skip).sort((a, b) => a.startedAt - b.startedAt);
  for (const s of past) {
    for (const ex of s.exercises) {
      if (ex.exerciseId !== exerciseId) continue;
      const e = entryOf(s, ex);
      if (!e) continue;
      e.delta = deltaOf(e, list[list.length - 1]);
      list.push(e);
    }
  }
  return list.reverse();
}

/**
 * The history in a few numbers: how often, since when, and the best set.
 * `by` says what "best" is measured in: weight, or reps where no weight is used.
 */
export function historyStats(entries) {
  if (!entries.length) return null;
  const by = entries.some((e) => e.top.load > 0) ? 'load' : 'reps';
  let best = null;
  for (const e of entries) {
    const better = !best || (by === 'load' ? e.top.load > best.load || (e.top.load === best.load && e.top.reps > best.reps) : e.top.reps > best.reps);
    if (better) best = { ...e.top, at: e.at };
  }
  const sets = entries.reduce((n, e) => n + e.sets.length, 0);
  return { times: entries.length, sets, first: entries[entries.length - 1].at, last: entries[0].at, best, by, loadType: entries[0].loadType, name: entries[0].name };
}

/** The points of the chart, oldest first: the strongest set of each workout. */
export function historySeries(entries) {
  const stats = historyStats(entries);
  if (!stats) return [];
  return [...entries].reverse().map((e) => ({ at: e.at, value: stats.by === 'load' ? e.top.load : e.top.reps, reps: e.top.reps, load: e.top.load }));
}

/** Every exercise on record, most recently done first: [{ exerciseId, name, loadType, times, last, top }]. */
export function exercisesOnRecord(sessions) {
  const by = new Map();
  for (const s of (sessions || []).filter(gym).sort((a, b) => a.startedAt - b.startedAt)) {
    for (const ex of s.exercises) {
      const e = entryOf(s, ex);
      if (!e) continue;
      const row = by.get(ex.exerciseId) || { exerciseId: ex.exerciseId, name: ex.name, loadType: ex.loadType, times: 0 };
      by.set(ex.exerciseId, { ...row, name: ex.name, times: row.times + 1, last: s.startedAt, lastEntry: e });
    }
  }
  return [...by.values()].sort((a, b) => b.last - a.last);
}

/** The catalog ids of the exercises that need a piece of equipment. */
function exercisesOn(equipment, equipmentId) {
  return new Set(allExercises(equipment).filter((x) => x.equip.includes(equipmentId)).map((x) => x.id));
}

/**
 * What was done on one machine: the exercises that use it, and every time one
 * of them was done, newest first.
 */
export function machineHistory(sessions, equipment, equipmentId) {
  const ids = exercisesOn(equipment, equipmentId);
  const exercises = exercisesOnRecord(sessions).filter((x) => ids.has(x.exerciseId));
  const entries = exercises.flatMap((x) => exerciseHistory(sessions, x.exerciseId)).sort((a, b) => b.at - a.at);
  const workouts = new Set(entries.map((e) => e.sessionId)).size;
  return { exercises, entries, workouts, last: entries[0]?.at ?? null };
}

/** The equipment that has something on record, most recently used first. */
export function machinesOnRecord(sessions, equipment) {
  const used = exercisesOnRecord(sessions);
  if (!used.length) return [];
  const all = allExercises(equipment);
  const out = [];
  for (const item of equipmentList(equipment)) {
    const ids = new Set(all.filter((x) => x.equip.includes(item.id)).map((x) => x.id));
    const rows = used.filter((x) => ids.has(x.exerciseId));
    if (!rows.length) continue;
    out.push({ id: item.id, name: item.name, kind: item.kind, exercises: rows, times: rows.reduce((n, x) => n + x.times, 0), last: Math.max(...rows.map((x) => x.last)) });
  }
  return out.sort((a, b) => b.last - a.last);
}
