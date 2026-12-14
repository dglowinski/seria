// Reads results and turns them into changes to the plan, using the numbers in
// the rules library. Works with no network. Each change carries the old value,
// the new value and a short reason built only from recorded data. Changes are
// made at once; each keeps what it replaced, so it can be undone.

import { PROGRESSION } from './rules.js';
import { fmtLoadShort, refreshPlan, allEntries, handEntry } from './planner.js';
import { summarize } from './session.js';
import { allExercises, canDo, equipmentNames, zoneOf, substitutesFor } from './catalog.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
let seq = 0;
const uid = (p) => `${p}_${Date.now().toString(36)}_${(seq++).toString(36)}`;

export const roundToStep = (v, step) => Math.max(0, Math.round(v / step) * step);

/** Lower a load by about pct percent, and by at least one step. */
export function lowerLoad(value, pct, step) {
  const drop = Math.max(step, roundToStep((value * pct) / 100, step));
  return Math.max(0, Math.round((value - drop) * 100) / 100);
}
export const raiseLoad = (value, step) => Math.round((value + step) * 100) / 100;

const pctText = (from, to) => (from > 0 ? ` (${to > from ? '+' : ''}${Math.round(((to - from) / from) * 100)}%)` : '');

// ---------------------------------------------------------------- in session

/**
 * After a set is saved: should the sets still to come change? Returns a hint
 * or null. Only looks at the set just done and the plan for the rest.
 */
export function inSessionHint(session, exIdx, setIdx) {
  const ex = session.exercises[exIdx];
  const st = ex?.sets[setIdx];
  if (!st?.actual) return null;
  const remaining = ex.sets.map((x, i) => ({ x, i })).filter(({ x, i }) => i > setIdx && x.status === 'pending');
  if (!remaining.length) return null;
  const { reps, load, rir } = st.actual;
  const target = st.target.reps;
  const miss = target - reps;
  const setNo = setIdx + 1;
  const next = remaining[0].x.target;
  const base = { scope: 'set', exerciseKey: ex.key, exerciseName: ex.name, setIndexes: remaining.map((r) => r.i) };
  const mk = (change) => ({ id: uid('hint'), source: 'rules', mode: 'in_session', sessionId: session.id, createdAt: Date.now(), changes: [{ id: uid('chg'), ...base, ...change }] });

  if (miss >= 1 && (rir == null || rir <= 1)) {
    const noLoad = ex.loadType === 'bodyweight' && !load;
    const sure = rir != null;
    if (noLoad) {
      const to = Math.max(1, reps);
      if (to >= next.reps) return null;
      return mk({
        field: 'reps', from: `${next.reps} reps`, to: `${to} reps`, value: to,
        reason: sure
          ? `Set ${setNo}: ${reps} of ${target} reps with nothing left. Aim for ${to} on the sets to come.`
          : `Set ${setNo}: ${reps} of ${target} reps. If that was close to failure, aim for ${to} on the sets to come.`,
      });
    }
    const pct = miss >= PROGRESSION.bigMissReps ? PROGRESSION.bigDropPct : PROGRESSION.smallDropPct;
    const to = lowerLoad(load, pct, ex.step);
    if (next.load != null && to >= next.load) return null;
    return mk({
      field: 'load', from: fmtLoadShort(ex.loadType, next.load ?? load), to: fmtLoadShort(ex.loadType, to), value: to,
      reason: sure
        ? `Set ${setNo}: ${reps} of ${target} reps with ${rir === 0 ? 'nothing' : '1 rep'} left. A lighter load keeps the next sets in range.`
        : `Set ${setNo}: ${reps} of ${target} reps. You can lower the weight if that set was close to failure.`,
    });
  }

  if (miss <= 0 && rir != null && rir >= PROGRESSION.lightRir && load != null && !(ex.loadType === 'bodyweight' && !load)) {
    const to = raiseLoad(load, ex.step);
    if (next.load != null && to <= next.load) return null;
    return mk({
      field: 'load', from: fmtLoadShort(ex.loadType, next.load ?? load), to: fmtLoadShort(ex.loadType, to), value: to,
      reason: `Set ${setNo}: ${reps} reps with ${rir}+ left in the tank. The load is light for this target.`,
    });
  }
  return null;
}

// ---------------------------------------------------------------- after session

function facts(ex) {
  // A set added by hand during the workout is extra work: it is on record, but it is not held against the plan.
  const sets = ex.sets.filter((st) => !st.extra);
  const done = sets.filter((st) => st.status === 'done');
  const allDone = done.length === sets.length;
  const short = done.reduce((n, st) => n + Math.max(0, st.planned.reps - st.actual.reps), 0);
  const loads = [...new Set(done.map((st) => st.actual.load))];
  const plannedLoad = ex.sets[0].planned.load;
  const plannedReps = ex.sets[0].planned.reps;
  // With no weight in the plan yet (it was chosen in this session), the first set done is the yardstick.
  const baseLoad = plannedLoad ?? done[0]?.actual.load ?? null;
  const lowered = done.some((st) => baseLoad != null && st.actual.load != null && st.actual.load < baseLoad);
  return {
    done, allDone, short, loads, plannedLoad, plannedReps, lowered,
    oneLoad: loads.length === 1 ? loads[0] : null,
    minReps: done.length ? Math.min(...done.map((st) => st.actual.reps)) : 0,
    repsList: done.map((st) => st.actual.reps).join(', '),
  };
}

/**
 * How an exercise has moved on: every time its target changed from one workout
 * to the next, newest first. A step is reps added or taken off, weight put on
 * or taken off, or both (more weight, and the reps start again lower). Each is
 * dated by the workout that earned it. `now` is the target as it stands, in the
 * plan or in the workout in progress, so the step made after the last workout
 * shows too. `skip` leaves out one workout, the one in progress.
 */
export function progressSteps(sessions, exerciseId, now = null, { skip = null } = {}) {
  const points = [];
  const past = (sessions || []).filter((s) => s.kind !== 'activity' && s.status === 'done' && s.id !== skip && Array.isArray(s.exercises))
    .sort((a, b) => a.startedAt - b.startedAt);
  for (const s of past) {
    const ex = s.exercises.find((x) => x.exerciseId === exerciseId && x.sets.some((st) => st.status === 'done'));
    if (!ex) continue;
    const first = ex.sets.find((st) => st.status === 'done');
    // The target the plan had that day. With no weight in the plan yet, the weight chosen for the first set.
    // A swapped-in exercise carries the plan numbers of the one it stood in for, so its own first set counts instead.
    const planned = ex.swappedFrom ? null : ex.sets[0].planned?.load;
    points.push({ at: s.startedAt, reps: ex.sets[0].planned?.reps ?? first.actual?.reps, load: planned ?? first.actual?.load ?? null });
  }
  if (now && points.length) points.push({ at: null, reps: now.reps, load: now.load ?? null });
  const steps = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]; const b = points[i];
    const load = a.load != null && b.load != null ? Math.round((b.load - a.load) * 100) / 100 : 0;
    const reps = a.reps != null && b.reps != null ? b.reps - a.reps : 0;
    if (!load && !reps) continue;
    steps.push({ at: a.at, load: load ? { by: load, from: a.load, to: b.load } : null, reps: reps ? { by: reps, from: a.reps, to: b.reps } : null });
  }
  return steps.reverse();
}

/** Most recent finished session before this one that includes the exercise. */
function previousRun(exerciseId, session, past) {
  const earlier = past
    .filter((p) => p.id !== session.id && p.status === 'done' && p.startedAt < session.startedAt)
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const p of earlier) {
    const ex = p.exercises.find((x) => x.exerciseId === exerciseId && x.sets.some((st) => st.status === 'done'));
    if (ex) return ex;
  }
  return null;
}

/**
 * Compare a finished session with the plan and with earlier sessions, and
 * work out the updates for the next sessions. Returns [] when nothing is justified.
 */
export function postSessionChanges(session, plan, past = []) {
  const changes = [];
  if (!plan) return changes;
  if (session.easePct > 0) return changes; // a deliberately lighter comeback session says nothing about the plan
  for (const ex of session.exercises) {
    // Optional extras count too: one that was done moves on like any other exercise.
    const entries = plan.days.flatMap((d) => allEntries(d).filter((p) => p.exerciseId === ex.exerciseId).map((p) => ({ d, p })));
    if (!entries.length) continue;
    // The entry the workout was done on says where the reps stand. The same exercise can be in another
    // session with a rep target of its own.
    const planEx = (entries.find((x) => x.p.key === ex.key) || entries[0]).p;
    const f = facts(ex);
    if (!f.done.length) continue;
    const curLoad = planEx.load?.value ?? null;
    const curReps = planEx.reps;
    const step = planEx.load?.step ?? ex.step;
    // `range` is the rep range the result was earned in: an entry of the exercise with another range keeps to its own.
    const base = { scope: 'exercise', exerciseId: ex.exerciseId, exerciseName: ex.name, dayIds: entries.map((x) => x.d.id), range: [planEx.repLo, planEx.repHi] };
    const add = (c) => changes.push({ id: uid('chg'), ...base, ...c });
    const bw = ex.loadType === 'bodyweight';
    const loadLabel = (v) => fmtLoadShort(ex.loadType, v);

    // The user settled on a different weight than planned and still hit the reps.
    if (f.allDone && f.oneLoad != null && curLoad != null && f.oneLoad !== curLoad && f.short === 0 && f.minReps < ex.repHi) {
      add({
        field: 'load', from: loadLabel(curLoad), to: loadLabel(f.oneLoad), value: f.oneLoad,
        reason: `You did every set at ${loadLabel(f.oneLoad)} and hit ${f.repsList} reps. The plan said ${loadLabel(curLoad)}.`,
      });
      continue;
    }

    // Top of the range on every set: raise the load, restart the reps.
    if (f.allDone && f.minReps >= ex.repHi && !f.lowered) {
      const used = f.oneLoad ?? curLoad;
      if (bw && !ex.swappedFrom && ['pull_v', 'push_h'].includes(ex.pattern) && ex.exerciseId !== 'push_up') {
        const to = raiseLoad(used || 0, step);
        add({
          field: 'load', from: loadLabel(used || 0), to: loadLabel(to), value: to, reps: ex.repLo,
          reason: `All ${f.done.length} sets reached ${ex.repHi} reps or more (${f.repsList}). Add a little weight and go back to ${ex.repLo} reps.`,
        });
      } else if (!bw && used != null) {
        const to = raiseLoad(used, step);
        add({
          field: 'load', from: loadLabel(used), to: loadLabel(to) + pctText(used, to), value: to, reps: ex.repLo,
          reason: `All ${f.done.length} sets reached the top of the ${ex.repLo}-${ex.repHi} range (${f.repsList} reps at ${loadLabel(used)}). Next step up, back to ${ex.repLo} reps.`,
        });
      }
      continue;
    }

    // Every set hit the target: one more rep next time.
    if (f.allDone && f.short === 0 && !f.lowered && curReps < ex.repHi && f.minReps >= curReps) {
      const to = Math.min(ex.repHi, Math.max(curReps + 1, Math.min(f.minReps, ex.repHi)));
      if (to > curReps) {
        add({
          field: 'reps', from: `${curReps} reps`, to: `${to} reps`, value: to,
          reason: `You hit ${f.repsList} reps against a target of ${curReps}. Same load, aim for ${to}.`,
        });
      }
      continue;
    }

    // Short of the target. One off day changes nothing; twice running does.
    if ((f.short >= PROGRESSION.shortfallReps || f.lowered) && !bw && curLoad != null) {
      const prev = previousRun(ex.exerciseId, session, past);
      if (prev) {
        const pf = facts(prev);
        const sameOrLighter = pf.plannedLoad != null && f.plannedLoad != null && pf.plannedLoad <= f.plannedLoad;
        if ((pf.short >= PROGRESSION.shortfallReps || pf.lowered) && sameOrLighter) {
          const to = lowerLoad(curLoad, PROGRESSION.deloadPct, step);
          if (to < curLoad) {
            add({
              field: 'load', from: loadLabel(curLoad), to: loadLabel(to) + pctText(curLoad, to), value: to,
              reason: `Second session in a row below target at ${loadLabel(curLoad)} (${pf.repsList} reps last time, ${f.repsList} now). Back off and build up again.`,
            });
          }
        }
      }
    }
  }
  return changes;
}

// ---------------------------------------------------------------- catching up with the records

/**
 * The target a finished workout earned for one of its exercises, by the
 * progression rules alone: the reps and the weight to aim for next time.
 * Null when no planned set of it was done.
 */
export function earnedTarget(ex) {
  const done = ex.sets.filter((st) => !st.extra && st.status === 'done' && st.actual);
  if (!done.length) return null;
  const p = ex.sets[0].planned || {};
  // A swapped-in exercise carries the plan numbers of the one it stood in for: its own start is the first set done.
  const load = (ex.swappedFrom ? null : p.load) ?? done[0].actual.load ?? null;
  const reps = p.reps ?? done[0].actual.reps;
  if (!Number.isFinite(ex.repLo) || !Number.isFinite(ex.repHi)) return { reps, load };
  const step = ex.step ?? PROGRESSION.defaultStep[ex.loadType] ?? 2.5;
  const own = { ...ex, sets: ex.sets.map((st) => ({ ...st, planned: { reps: st.planned?.reps ?? reps, load } })) };
  const entry = { key: 'k', exerciseId: ex.exerciseId, reps, repLo: ex.repLo, repHi: ex.repHi, loadType: ex.loadType, load: load != null ? { value: load, step } : null };
  const [c] = postSessionChanges({ id: 'x', startedAt: 0, easePct: 0, exercises: [own] }, { days: [{ id: 'd', exercises: [entry] }] }, []);
  if (c?.field === 'load') return { reps: c.reps ?? reps, load: c.value };
  if (c?.field === 'reps') return { reps: c.value, load };
  return { reps, load };
}

/** The last workout that has each exercise, and what it earned. Lighter comeback workouts say nothing and are passed over. */
function lastRuns(sessions) {
  const out = {};
  const past = (sessions || []).filter((s) => s.kind !== 'activity' && s.status === 'done' && !(s.easePct > 0) && Array.isArray(s.exercises))
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const s of past) {
    for (const ex of s.exercises) {
      if (out[ex.exerciseId]) continue;
      const earned = earnedTarget(ex);
      if (!earned) continue;
      const lifted = [...ex.sets].reverse().find((st) => st.status === 'done' && st.actual?.load != null)?.actual.load ?? null;
      out[ex.exerciseId] = { session: s, ex, earned, lifted, end: s.endedAt || s.updatedAt || s.startedAt };
    }
  }
  return out;
}

/**
 * Bring a plan level with the workouts on record. A plan can fall behind them:
 * the review of a workout never reached it because the plan was rebuilt first,
 * or a new plan brought back an exercise that the plan before it did not have.
 *
 * For each exercise in the plan, the last workout that has it says where it
 * stands: the reps and the weight that workout earned by the rules. The plan
 * takes that unless something has settled the matter since:
 *   - the workout has been through a review that reached the plan (`settled`),
 *     which is not asked of an exercise that is new to the plan (`fresh`), or
 *   - the weight on record was changed after the workout, by a review or by hand.
 * Reps only ever go up here; a weight follows what the workout earned.
 *
 * @param {object} plan
 * @param {object[]} sessions
 * @param {object} weights
 * @param {{fresh?: Set<string>, skip?: (session: object) => boolean}} [opts] skip: workouts to leave alone, such as one whose review is still on its way
 * @returns {{plan: object, weights: object, moved: {exerciseId: string, name: string, text: string}[], seen: string[]}}
 */
export function catchUp(plan, sessions, weights = {}, { fresh = new Set(), skip = () => false } = {}) {
  const runs = lastRuns(sessions);
  const next = clone(plan);
  const w = { ...weights };
  const moved = [];
  const seen = new Set();
  const ids = [...new Set(next.days.flatMap((d) => allEntries(d).map((ex) => ex.exerciseId)))];
  for (const id of ids) {
    const run = runs[id];
    if (!run || skip(run.session)) continue;
    seen.add(run.session.id);
    if (run.session.settled && !fresh.has(id)) continue;
    const rec = w[id];
    // Something set the weight after the workout: the plan already follows that.
    if (rec && run.lifted != null && rec.value !== run.lifted && (rec.at || 0) >= run.end) continue;
    const entries = next.days.flatMap((d) => allEntries(d)).filter((ex) => ex.exerciseId === id);
    const sameRange = (ex) => ex.repLo === run.ex.repLo && ex.repHi === run.ex.repHi;
    const anySame = entries.some(sameRange);
    let from = null; let to = null;
    for (const ex of entries) {
      const before = { reps: ex.reps, load: ex.load?.value ?? null };
      const loadTo = run.earned.load ?? before.load;
      const loadMoves = loadTo != null && loadTo !== before.load && !(ex.loadType === 'bodyweight' && !loadTo && !before.load);
      // The reps belong to one prescription. Another entry of the same exercise with its own range keeps its reps.
      let repsTo = before.reps;
      if (sameRange(ex) || !anySame) {
        const want = Math.min(Math.max(run.earned.reps, ex.repLo), ex.repHi);
        // A weight that really changes brings its own reps. Filling in a weight the plan lacked does not take reps away.
        repsTo = loadMoves && before.load != null ? want : Math.max(before.reps, want);
      }
      if (!loadMoves && repsTo === before.reps) continue;
      if (loadMoves) ex.load = { value: loadTo, step: ex.load?.step ?? rec?.step ?? run.ex.step ?? PROGRESSION.defaultStep[ex.loadType] ?? 2.5 };
      ex.reps = repsTo;
      if (!from) { from = before; to = { reps: repsTo, load: loadTo, type: ex.loadType }; }
    }
    if (!to) continue;
    if (to.load != null && to.load !== (rec?.value ?? null)) {
      w[id] = { ...(rec || {}), value: to.load, step: rec?.step ?? run.ex.step ?? PROGRESSION.defaultStep[to.type] ?? 2.5, type: to.type, at: Date.now(), by: 'records' };
    }
    const parts = [];
    if (to.load !== from.load && to.load != null) parts.push(fmtLoadShort(to.type, to.load));
    if (to.reps !== from.reps || parts.length) parts.push(`${to.reps} reps`);
    moved.push({ exerciseId: id, name: entries[0].name, text: `${entries[0].name} ${parts.join(', ')}` });
  }
  if (!moved.length) return { plan, weights, moved, seen: [...seen] };
  return { plan: refreshPlan(next), weights: w, moved, seen: [...seen] };
}

// ---------------------------------------------------------------- equipment

/** Swaps for plan exercises whose equipment is no longer available. */
export function equipmentChanges(plan, equipment, profile = {}) {
  const all = allExercises(equipment);
  const changes = [];
  for (const d of plan?.days || []) {
    const inDay = d.exercises.map((x) => x.exerciseId);
    for (const ex of d.exercises) {
      const cat = all.find((x) => x.id === ex.exerciseId);
      if (cat && canDo(equipment, cat)) continue;
      const subs = cat ? substitutesFor(equipment, cat.id, { exclude: inDay, avoid: profile.avoid, avoidTags: profile.avoidTags }) : [];
      const sub = subs[0];
      changes.push({
        id: uid('chg'), scope: 'exercise', exerciseKey: ex.key, exerciseName: ex.name, dayIds: [d.id],
        field: sub ? 'exercise' : 'remove',
        from: ex.name, to: sub ? sub.name : 'Removed', value: sub ? sub.id : null,
        reason: sub
          ? `${ex.equipment} is not available any more. ${sub.name} trains the same movement.`
          : `${ex.equipment} is not available any more and nothing else on your list does this movement.`,
      });
      if (sub) inDay.push(sub.id);
    }
  }
  return changes;
}

// ---------------------------------------------------------------- applying

const IDENTITY = ['exerciseId', 'name', 'pattern', 'loadType', 'equipment', 'zone', 'load'];
const pickFields = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] == null ? o[k] ?? null : clone(o[k])]));

/**
 * Make one change to the plan. Returns { plan, weights, touched, undo } with the
 * plan version bumped; `undo` holds what was there before, for undoPlanChange.
 * Finished sessions keep their own copy of the old plan.
 */
export function applyPlanChange(plan, change, equipment, weights = {}) {
  const next = clone(plan);
  const w = { ...weights };
  const undo = { planId: plan.id, items: [], weights: {}, days: [] };
  // A new exercise for a session: it goes in right after the exercise the change names, done the way the plan
  // has it elsewhere, or as an accessory lift at the weight on record.
  if (change.field === 'add') {
    const d = next.days.find((x) => x.exercises.some((ex) => ex.key === change.exerciseKey));
    const cat = allExercises(equipment).find((x) => x.id === change.value);
    if (!d || !cat || !canDo(equipment, cat) || d.exercises.some((ex) => ex.exerciseId === cat.id)) return { plan, weights, touched: 0, undo: null };
    const entry = handEntry(cat, { plan: next, equipment, weights: w });
    if (change.sets) entry.sets = clampInt(change.sets, 1, 6);
    const keys = new Set(next.days.flatMap((x) => allEntries(x).map((ex) => ex.key)));
    let n = 1;
    while (keys.has(`${d.id}a${n}`)) n++;
    entry.key = `${d.id}a${n}`;
    d.exercises.splice(d.exercises.findIndex((ex) => ex.key === change.exerciseKey) + 1, 0, entry);
    undo.items.push({ dayId: d.id, key: entry.key, field: 'add' });
    next.version = (plan.version || 1) + 1;
    next.updatedAt = Date.now();
    return { plan: refreshPlan(next), weights: w, touched: 1, undo };
  }
  const targets = [];
  // A session's optional extras can be changed like its own exercises.
  for (const d of next.days) {
    for (const ex of allEntries(d)) {
      const byKey = change.exerciseKey && ex.key === change.exerciseKey;
      const byId = !change.exerciseKey && change.exerciseId && ex.exerciseId === change.exerciseId;
      if (byKey || byId) targets.push({ d, ex });
    }
  }
  // A load belongs to the exercise, wherever it shows up in the week.
  if (change.field === 'load' && change.exerciseKey && targets.length) {
    const id = targets[0].ex.exerciseId;
    for (const d of next.days) for (const ex of allEntries(d)) if (ex.exerciseId === id && !targets.some((t) => t.ex === ex)) targets.push({ d, ex });
  }
  for (const { d, ex } of targets) {
    const list = (d.optional || []).includes(ex) ? 'optional' : 'exercises';
    const item = { dayId: d.id, key: ex.key, index: d[list].indexOf(ex), field: change.field, list };
    // A step earned in one rep range, written to the same exercise where it has another range (in another session,
    // or as an optional extra): the reps stay inside that range, and a rep target is never taken down by it.
    const other = Array.isArray(change.range) && (ex.repLo !== change.range[0] || ex.repHi !== change.range[1]);
    const within = (v) => Math.min(Math.max(clampInt(v, 1, 30), ex.repLo), ex.repHi);
    if (change.field === 'load') {
      item.before = { load: ex.load ? { ...ex.load } : null, reps: ex.reps };
      if (!(ex.exerciseId in undo.weights)) undo.weights[ex.exerciseId] = w[ex.exerciseId] ? { ...w[ex.exerciseId] } : null;
      const step = ex.load?.step ?? w[ex.exerciseId]?.step ?? PROGRESSION.defaultStep[ex.loadType] ?? 2.5;
      ex.load = { value: change.value, step };
      w[ex.exerciseId] = { ...(w[ex.exerciseId] || {}), value: change.value, step, type: ex.loadType, at: Date.now() };
      if (change.reps != null) { ex.reps = other ? within(change.reps) : clampInt(change.reps, 1, 30); item.reps = ex.reps; }
    } else if (change.field === 'reps') {
      if (other && within(change.value) <= ex.reps) continue;
      item.before = { reps: ex.reps, repLo: ex.repLo, repHi: ex.repHi };
      ex.reps = other ? within(change.value) : clampInt(change.value, 1, 30);
      item.reps = ex.reps;
      ex.repLo = Math.min(ex.repLo, ex.reps);
      ex.repHi = Math.max(ex.repHi, ex.reps);
    } else if (change.field === 'sets') {
      item.before = { sets: ex.sets };
      ex.sets = clampInt(change.value, 1, 6);
    } else if (change.field === 'rest') {
      item.before = { restSec: ex.restSec };
      ex.restSec = clampInt(change.value, 20, 360);
    } else if (change.field === 'remove') {
      item.before = clone(ex);
      d[list] = d[list].filter((x) => x !== ex);
    } else if (change.field === 'exercise') {
      const cat = allExercises(equipment).find((x) => x.id === change.value);
      if (!cat) continue;
      item.before = pickFields(ex, IDENTITY);
      const known = w[cat.id];
      Object.assign(ex, {
        exerciseId: cat.id, name: cat.name, pattern: cat.pattern, loadType: cat.load,
        equipment: equipmentNames(equipment, cat), zone: zoneOf(equipment, cat),
        load: known ? { value: known.value, step: known.step } : (cat.load === 'bodyweight' ? { value: 0, step: PROGRESSION.defaultStep.bodyweight } : null),
      });
    } else continue;
    undo.items.push(item);
  }
  // A session left with nothing in it goes; it is kept whole so undo can bring it back.
  next.days.forEach((d, i) => { if (!d.exercises.length) undo.days.push({ index: i, day: clone(plan.days.find((x) => x.id === d.id)) }); });
  next.days = next.days.filter((d) => d.exercises.length > 0);
  if (!next.days.length) return { plan, weights, touched: 0, undo: null }; // a plan needs at least one exercise
  if (!undo.items.length) return { plan, weights, touched: 0, undo: null };
  next.version = (plan.version || 1) + 1;
  next.updatedAt = Date.now();
  return { plan: refreshPlan(next), weights: w, touched: undo.items.length, undo };
}

/** Can this change still be taken back? Only on the plan it was made to. */
export const canUndo = (plan, change) => !!plan && !!change?.undo && change.undo.planId === plan.id && (change.status === 'applied' || change.status === 'edited');

/**
 * Take one change back. Each value returns only where it still is what the
 * change set it to: anything changed again since is left alone.
 * Returns { plan, weights, touched }; touched 0 means nothing could be undone.
 */
export function undoPlanChange(plan, change, weights = {}) {
  const u = change?.undo;
  if (!u || !plan || plan.id !== u.planId) return { plan, weights, touched: 0 };
  const next = clone(plan);
  const w = { ...weights };
  let touched = 0;
  const back = new Set();
  for (const r of u.days || []) {
    if (next.days.some((d) => d.id === r.day.id)) continue;
    next.days.splice(Math.min(r.index, next.days.length), 0, clone(r.day));
    back.add(r.day.id);
    touched++;
  }
  for (const it of u.items) {
    if (back.has(it.dayId)) continue;
    const d = next.days.find((x) => x.id === it.dayId);
    if (!d) continue;
    if (it.field === 'add') {
      if (!d.exercises.some((x) => x.key === it.key) || d.exercises.length < 2) continue;
      d.exercises = d.exercises.filter((x) => x.key !== it.key);
      touched++;
      continue;
    }
    if (it.field === 'remove') {
      const list = d[it.list || 'exercises'] || (d[it.list] = []);
      if (list.some((x) => x.key === it.key)) continue;
      list.splice(Math.min(it.index, list.length), 0, clone(it.before));
      touched++;
      continue;
    }
    const ex = allEntries(d).find((x) => x.key === it.key);
    if (!ex) continue;
    if (it.field === 'load') {
      if (ex.load?.value !== change.value) continue;
      ex.load = it.before.load ? { ...it.before.load } : null;
      if (change.reps != null && ex.reps === (it.reps ?? clampInt(change.reps, 1, 30))) ex.reps = it.before.reps;
    } else if (it.field === 'reps') {
      if (ex.reps !== (it.reps ?? clampInt(change.value, 1, 30))) continue;
      Object.assign(ex, it.before);
    } else if (it.field === 'sets') {
      if (ex.sets !== clampInt(change.value, 1, 6)) continue;
      ex.sets = it.before.sets;
    } else if (it.field === 'rest') {
      if (ex.restSec !== clampInt(change.value, 20, 360)) continue;
      ex.restSec = it.before.restSec;
    } else if (it.field === 'exercise') {
      if (ex.exerciseId !== change.value) continue;
      Object.assign(ex, clone(it.before));
    }
    touched++;
  }
  if (!touched) return { plan, weights, touched: 0 };
  for (const [id, prev] of Object.entries(u.weights || {})) {
    if (w[id]?.value !== change.value) continue;
    if (prev) w[id] = prev; else delete w[id];
  }
  next.version = (plan.version || 1) + 1;
  next.updatedAt = Date.now();
  return { plan: refreshPlan(next), weights: w, touched };
}

/** Fields the user can correct by hand after a change was made. */
export const EDITABLE = ['load', 'reps', 'sets', 'rest'];

/** The same change with another value, typed by the user. Null when the value makes no sense. */
export function withValue(plan, change, value) {
  const v = Number(value);
  if (!EDITABLE.includes(change.field) || !Number.isFinite(v) || v < 0) return null;
  const ex = plan?.days.flatMap(allEntries).find((x) => (change.exerciseKey ? x.key === change.exerciseKey : x.exerciseId === change.exerciseId));
  if (!ex) return null;
  const next = { ...change, undo: undefined };
  if (change.field === 'load') {
    next.value = Math.round(v * 100) / 100;
    next.to = fmtLoadShort(ex.loadType, next.value);
  } else {
    const lim = { reps: [1, 30], sets: [1, 6], rest: [20, 360] }[change.field];
    next.value = clampInt(v, lim[0], lim[1]);
    next.to = `${next.value}${{ reps: ' reps', sets: ' sets', rest: ' s rest' }[change.field]}`;
  }
  return next;
}

// ---------------------------------------------------------------- summary in words

const secText = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min` : `${sec} s`);

/**
 * The workout in two or three sentences, from the records alone: what was done
 * against the plan, and what changes for next time. Used when no model is
 * connected, and until the model's own summary arrives.
 */
export function ruleSummary(session, changes = []) {
  const sum = summarize(session);
  const parts = [];
  parts.push(sum.done === sum.total
    ? `All ${sum.total} sets done in ${sum.minutes} min.`
    : `${sum.done} of ${sum.total} sets done in ${sum.minutes} min${sum.skipped ? `, ${sum.skipped} skipped` : ''}.`);
  const extra = session.exercises.filter((x) => x.optional && x.sets.some((st) => st.status === 'done')).map((x) => x.name);
  if (extra.length) parts.push(`That includes the optional ${extra.join(' and ')}.`);
  if (sum.onPlan) parts.push('Everything went to plan.');
  else parts.push(`${sum.highlights.slice(0, 2).join('; ')}${sum.highlights.length > 2 ? `, and ${sum.highlights.length - 2} more` : ''}.`);
  if (sum.rests && sum.rests.actual > sum.rests.planned * 1.3) parts.push(`Rests between sets ran to ${secText(sum.rests.actual)} on average against ${secText(sum.rests.planned)} planned.`);
  if (session.easePct > 0) parts.push('This was a lighter session to ease back in, so the plan keeps its numbers.');
  else if (changes.length) parts.push(`Changed for next time: ${changes.slice(0, 3).map((c) => `${c.exerciseName} ${c.field === 'remove' ? 'removed' : c.field === 'add' ? `added to ${c.to}` : `→ ${c.to}`}`).join('; ')}${changes.length > 3 ? `, and ${changes.length - 3} more` : ''}.`);
  else parts.push('Nothing in the plan needs to change yet.');
  return parts.join(' ');
}

function clampInt(v, lo, hi) {
  const n = Math.round(Number(v));
  return Math.min(Math.max(Number.isFinite(n) ? n : lo, lo), hi);
}

/**
 * Turn changes returned by Claude into the app's change shape. Anything that
 * does not point at a real exercise or a sane value is dropped. The "from"
 * value always comes from the app's own records, never from the model.
 */
export function fromAiChanges(raw, { plan, session, equipment, mode }) {
  const out = [];
  const all = allExercises(equipment);
  for (const r of raw || []) {
    const field = String(r.field || '');
    const reason = String(r.reason || '').slice(0, 280);
    if (!reason) continue;
    if (mode === 'in_session') {
      const ex = session?.exercises.find((x) => x.key === r.exercise_key);
      if (!ex || !['load', 'reps', 'rest'].includes(field)) continue;
      const pending = ex.sets.map((st, i) => ({ st, i })).filter(({ st }) => st.status === 'pending');
      if (!pending.length) continue;
      const value = Number(r.new_value);
      if (!Number.isFinite(value) || value < 0) continue;
      const t = pending[0].st.target;
      const from = field === 'load' ? fmtLoadShort(ex.loadType, t.load) : field === 'reps' ? `${t.reps} reps` : `${ex.restSec} s rest`;
      const v = field === 'load' ? Math.round(value * 100) / 100 : clampInt(value, field === 'rest' ? 20 : 1, field === 'rest' ? 360 : 30);
      const to = field === 'load' ? fmtLoadShort(ex.loadType, v) : field === 'reps' ? `${v} reps` : `${v} s rest`;
      if (from === to) continue;
      out.push({ id: uid('chg'), scope: 'set', exerciseKey: ex.key, exerciseName: ex.name, setIndexes: pending.map((p) => p.i), field, from, to, value: v, reason });
      continue;
    }
    const found = plan?.days.flatMap((d) => allEntries(d).map((ex) => ({ d, ex }))).find(({ ex }) => ex.key === r.exercise_key);
    if (!found) continue;
    const { d, ex } = found;
    const base = { id: uid('chg'), scope: 'exercise', exerciseKey: ex.key, exerciseName: ex.name, dayIds: [d.id], reason };
    if (field === 'add') {
      // exercise_key names the exercise of the session the new one comes after. Nothing is added twice to one session.
      const cat = all.find((x) => x.id === r.new_exercise_id);
      if (!cat || !canDo(equipment, cat) || !d.exercises.includes(ex) || d.exercises.some((x) => x.exerciseId === cat.id)) continue;
      const n = Number(r.new_value);
      const sets = Number.isFinite(n) && n >= 1 ? clampInt(n, 1, 6) : null;
      out.push({ ...base, exerciseName: cat.name, field, from: '', to: `${d.title}${sets ? `, ${sets} set${sets === 1 ? '' : 's'}` : ''}`, value: cat.id, sets });
    } else if (field === 'exercise') {
      const cat = all.find((x) => x.id === r.new_exercise_id);
      // An optional extra must not repeat anything in its session; a session exercise may take the place of one of its extras.
      if (!cat || !canDo(equipment, cat) || cat.id === ex.exerciseId || (ex.optional ? allEntries(d) : d.exercises).some((x) => x.exerciseId === cat.id)) continue;
      out.push({ ...base, field, from: ex.name, to: cat.name, value: cat.id });
    } else if (field === 'remove') {
      out.push({ ...base, field, from: ex.name, to: 'Removed', value: null });
    } else if (['load', 'reps', 'sets', 'rest'].includes(field)) {
      const value = Number(r.new_value);
      if (!Number.isFinite(value) || value < 0) continue;
      if (field === 'load') {
        if (ex.loadType === 'bodyweight' && value === 0 && !ex.load?.value) continue;
        const v = Math.round(value * 100) / 100;
        if (ex.load && v === ex.load.value) continue;
        out.push({ ...base, field, from: fmtLoadShort(ex.loadType, ex.load?.value ?? null), to: fmtLoadShort(ex.loadType, v), value: v });
      } else {
        const lim = { reps: [1, 30], sets: [1, 6], rest: [20, 360] }[field];
        const v = clampInt(value, lim[0], lim[1]);
        const cur = { reps: ex.reps, sets: ex.sets, rest: ex.restSec }[field];
        if (v === cur) continue;
        const unit = { reps: ' reps', sets: ' sets', rest: ' s rest' }[field];
        out.push({ ...base, field, from: `${cur}${unit}`, to: `${v}${unit}`, value: v });
      }
    }
  }
  return out;
}

export function describeChange(c) {
  if (c.field === 'add') return { what: 'Added to', text: c.to };
  const what = { load: 'Weight', reps: 'Reps', sets: 'Sets', rest: 'Rest', exercise: 'Exercise', remove: 'Exercise' }[c.field] || 'Change';
  const extra = c.field === 'load' && c.reps != null ? `, ${c.reps} reps` : '';
  return { what, text: `${c.from} → ${c.to}${extra}` };
}

/** Is the change in the plan right now? */
export const isApplied = (c) => c.status === 'applied' || c.status === 'edited';
