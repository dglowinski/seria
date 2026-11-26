import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseHistory, historyStats, historySeries, exercisesOnRecord, machineHistory, machinesOnRecord } from '../js/domain/records.js';
import { emptySupplements, hydrateSupplements, ruleItems, buildSupplements, fromAiSupplements, saveItem, removeItem, grouped, shortList, supplementsOut, WHEN, NOTICE } from '../js/domain/supplements.js';
import { RULES, SOURCES, SUPPLEMENTS, rulesAsText } from '../js/domain/rules.js';
import { emptyEquipment } from '../js/domain/catalog.js';
import { generatePlan, emptyProfile } from '../js/domain/planner.js';
import { setsText } from '../js/ui/lifts.js';
import { OUTPUT_SCHEMA, SYSTEM_PROMPT, interviewRequest } from '../js/ai/prompts.js';
import { tidy } from '../js/ai/ai.js';
import { emptyState, hydrate } from '../js/store.js';
import { mergeStates } from '../js/cloud.js';
import * as S from '../js/domain/session.js';

const DAY = 864e5;
const T0 = Date.UTC(2026, 9, 5, 17);
const set = (reps, load, o = {}) => ({ status: 'done', planned: { reps: o.plan ?? reps, load: o.planLoad ?? load }, target: { reps, load }, actual: { reps, load, rir: o.rir ?? null }, ...(o.extra ? { extra: true } : {}) });
const skipped = (reps, load) => ({ status: 'skipped', planned: { reps, load }, target: { reps, load }, actual: null });
const ex = (exerciseId, name, loadType, sets, o = {}) => ({ key: exerciseId, exerciseId, name, loadType, sets, ...o });
const workout = (n, title, exercises, o = {}) => ({ id: `s${n}`, status: 'done', startedAt: T0 + n * 2 * DAY, endedAt: T0 + n * 2 * DAY + 3e6, title, exercises, ...o });

const sessions = [
  workout(0, 'Upper body', [ex('db_bench_press', 'Dumbbell bench press', 'per_dumbbell', [set(8, 20), set(8, 20), set(7, 20)]), ex('pull_up', 'Pull-up', 'bodyweight', [set(6, 0), set(5, 0)])]),
  workout(1, 'Lower body', [ex('leg_press', 'Leg press', 'machine', [set(10, 80), set(10, 80)])]),
  workout(2, 'Upper body', [ex('db_bench_press', 'Dumbbell bench press', 'per_dumbbell', [set(8, 20), set(8, 20), set(8, 20)]), ex('pull_up', 'Pull-up', 'bodyweight', [set(7, 0), skipped(6, 0)])]),
  workout(3, 'Upper body', [ex('db_bench_press', 'Dumbbell bench press', 'per_dumbbell', [set(6, 22), set(6, 22), set(8, 20), set(5, 20, { extra: true })]),
    ex('leg_press', 'Leg press', 'machine', [set(12, 80)], { swappedFrom: { exerciseId: 'goblet_squat', name: 'Goblet squat' } })]),
  { id: 'run', kind: 'activity', status: 'done', startedAt: T0 + 5 * DAY, title: 'Run', minutes: 30 },
  workout(9, 'In progress', [ex('db_bench_press', 'Dumbbell bench press', 'per_dumbbell', [set(9, 22)])], { status: 'active' }),
];

test('history: every time an exercise was done, newest first, with its sets, its best set and how it moved', () => {
  const h = exerciseHistory(sessions, 'db_bench_press');
  assert.equal(h.length, 3, 'three finished workouts; the one in progress and the run are not history');
  assert.deepEqual(h.map((e) => e.sessionId), ['s3', 's2', 's0']);
  assert.deepEqual(h[0].groups, [{ load: 22, reps: [6, 6] }, { load: 20, reps: [8, 5] }]);
  assert.deepEqual(h[0].top, { load: 22, reps: 6 });
  assert.deepEqual(h[0].delta, { load: 2 }, 'more weight than the time before');
  assert.deepEqual(h[1].delta, { reps: 1 }, 'same weight, one rep more in all: 8, 8, 8 after 8, 8, 7');
  assert.equal(h[0].reps, 20, 'the set added by hand is left out of the count');
  assert.equal(h[2].delta, null, 'the first time has nothing to compare with');
  assert.deepEqual(h[0].planned, { sets: 3, reps: 6, load: 22 }, 'the set added by hand is not part of the plan');
  assert.equal(setsText(h[0]), '6, 6 × 22 kg · 8, 5 × 20 kg');
  assert.equal(setsText(h[2]), '8, 8, 7 × 20 kg');
  assert.equal(exerciseHistory(sessions, 'db_bench_press', { skip: 's3' }).length, 2);
  assert.deepEqual(exerciseHistory(sessions, 'no_such_lift'), []);
  assert.deepEqual(exerciseHistory(null, 'db_bench_press'), []);
});

test('history: the numbers on top and the points of the chart', () => {
  const h = exerciseHistory(sessions, 'db_bench_press');
  const st = historyStats(h);
  assert.equal(st.times, 3); assert.equal(st.sets, 10); assert.equal(st.by, 'load');
  assert.deepEqual({ load: st.best.load, reps: st.best.reps }, { load: 22, reps: 6 });
  assert.equal(st.first, sessions[0].startedAt); assert.equal(st.last, sessions[3].startedAt);
  assert.deepEqual(historySeries(h).map((p) => p.value), [20, 20, 22], 'oldest first, the heaviest set of each workout');
  // With no weight in use, reps are what is measured.
  const pull = exerciseHistory(sessions, 'pull_up');
  assert.equal(historyStats(pull).by, 'reps');
  assert.deepEqual(historySeries(pull).map((p) => p.value), [6, 7]);
  assert.equal(historyStats(pull).best.reps, 7);
  assert.equal(setsText(pull[0]), '7 reps', 'a skipped set is not in the line');
  assert.equal(pull[0].skipped, 1);
  assert.equal(historyStats([]), null); assert.deepEqual(historySeries([]), []);
});

test('history: a swapped-in exercise is on record under its own name, without the other one\'s plan', () => {
  const h = exerciseHistory(sessions, 'leg_press');
  assert.equal(h.length, 2);
  assert.equal(h[0].swappedFrom, 'Goblet squat'); assert.equal(h[0].planned, null);
  assert.equal(setsText(h[0]), '12 × setting 80');
  assert.deepEqual(h[0].delta, { reps: -8 }, 'one set of 12 after two of 10: fewer reps in all');
});

test('history: the list of exercises, and what was done on each machine', () => {
  const list = exercisesOnRecord(sessions);
  assert.deepEqual(list.map((x) => [x.exerciseId, x.times]), [['db_bench_press', 3], ['leg_press', 2], ['pull_up', 2]], 'most recently done first');
  const eq = { ...emptyEquipment(), items: { leg_press: true, cable: true }, custom: [{ id: 'cm1', name: 'Belt squat', pattern: 'squat' }] };
  const lp = machineHistory(sessions, eq, 'leg_press');
  assert.equal(lp.workouts, 2); assert.deepEqual(lp.exercises.map((x) => x.name), ['Leg press']); assert.equal(lp.last, sessions[3].startedAt);
  const db = machineHistory(sessions, eq, 'dumbbells');
  assert.equal(db.entries.length, 3);
  assert.equal(machineHistory(sessions, eq, 'cable').entries.length, 0);
  const own = [...sessions, workout(4, 'Legs', [ex('ex_cm1', 'Belt squat', 'machine', [set(10, 40)])])];
  assert.deepEqual(machineHistory(own, eq, 'cm1').exercises.map((x) => x.exerciseId), ['ex_cm1'], 'a machine the user named has a history too');
  const used = machinesOnRecord(own, eq);
  assert.equal(used[0].id, 'cm1', 'most recently used first');
  assert.ok(used.some((m) => m.id === 'bench' && m.exercises.length === 1), 'the bench under the dumbbell press counts as used');
  assert.ok(!used.some((m) => m.id === 'cable'));
  assert.deepEqual(machinesOnRecord([], eq), []);
});

test('workout: a skipped set corrected on the last step is recorded, and the workout stays open', () => {
  const profile = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50 };
  const plan = generatePlan(profile, emptyEquipment(), {}, T0);
  const day = plan.days.find((d) => (d.optional || []).length) || plan.days[0];
  let s = S.startSession(plan, day.id, T0);
  s = S.setStartingWeight(s, 20, 2.5, T0);
  s = S.skipSet(s, T0 + 1000);
  for (let i = 0; i < 200 && s.status === 'active' && s.phase !== 'optional'; i++) {
    if (S.needsWeight(s)) s = S.setStartingWeight(s, 20, 2.5, T0 + i * 1000);
    s = S.finishSet(S.beginSet(s, T0 + i * 1000), T0 + i * 1000 + 500);
  }
  assert.equal(s.phase, 'optional', 'every planned set is through, and extras are on offer');
  assert.equal(s.exercises[0].sets[0].status, 'skipped');
  const fixed = S.editSet(s, 0, 0, { reps: 5, load: 20, rir: 2 }, T0 + 9e5);
  assert.equal(fixed.status, 'active', 'correcting a set does not end the workout');
  assert.equal(fixed.phase, 'optional');
  assert.deepEqual([fixed.exercises[0].sets[0].status, fixed.exercises[0].sets[0].actual.reps, fixed.exercises[0].sets[0].actual.edited], ['done', 5, true]);
  // A set of a finished exercise, corrected while another exercise is up: only that set changes.
  let m = S.startSession(plan, day.id, T0);
  m = S.setStartingWeight(m, 20, 2.5, T0);
  while (m.cursor.ex === 0) m = S.finishSet(S.beginSet(m, T0), T0 + 500);
  const at = { ...m.cursor }; const ph = m.phase;
  const c = S.editSet(m, 0, 1, { reps: 3, load: 17.5, rir: null }, T0 + 6e4);
  assert.deepEqual(c.cursor, at); assert.equal(c.phase, ph); assert.equal(c.exercises[0].sets[1].actual.load, 17.5);
  assert.equal(c.exercises[0].sets[0].actual.load, 20, 'the other sets keep their numbers');
  assert.ok(S.readLog(c).some((l) => /corrected by hand/.test(l.text)));
});

// ---------------------------------------------------------------- supplements

test('supplements: the rules write a short plan, with doses for the body weight and what the preferences ask for', () => {
  const plain = ruleItems({});
  assert.deepEqual(plain.map((x) => x.name), ['Creatine monohydrate', 'Protein powder', 'Caffeine']);
  assert.equal(plain[0].dose, '3 to 5 g'); assert.equal(plain[0].when, 'any'); assert.match(plain[0].caution, /kidney/);
  assert.match(plain[2].dose, /150 to 200 mg/); assert.equal(plain[2].when, 'pre'); assert.equal(plain[2].optional, true);
  const forMe = ruleItems({ weightKg: 82, noCaffeine: true, littleSun: true, littleFish: true });
  assert.deepEqual(forMe.map((x) => x.name), ['Creatine monohydrate', 'Protein powder', 'Vitamin D', 'Omega-3 (fish or algae oil)']);
  assert.match(forMe[1].why, /about 130 g for you/, '1.6 g per kg of 82 kg');
  assert.match(forMe[2].dose, /1000 to 2000 IU \(25 to 50 µg\)/); assert.match(forMe[2].caution, /4000 IU/);
  assert.match(ruleItems({ weightKg: 82 })[2].dose, /about 250 mg \(3 mg per kg\)/);
  for (const x of forMe) assert.ok(WHEN[x.when] && x.why.length > 20, `${x.name} says when and why`);
  // The numbers come from the rules library, which names its sources.
  assert.deepEqual([SUPPLEMENTS.creatineG, SUPPLEMENTS.proteinPerKg, SUPPLEMENTS.caffeinePerKg, SUPPLEMENTS.caffeineDayMaxMg], [[3, 5], 1.6, 3, 400]);
  const sup = RULES.filter((r) => r.area === 'Supplements');
  assert.deepEqual(sup.map((r) => r.id), ['SUP-1', 'SUP-2', 'SUP-3', 'SUP-4', 'SUP-5', 'SUP-6']);
  for (const r of sup) for (const s of r.sources) assert.ok(SOURCES[s]?.cite, `${r.id} names ${s}`);
  for (const id of ['kreider2017', 'jager2017', 'morton2018', 'guest2021', 'efsa2015caffeine', 'maughan2018', 'holick2011', 'efsa2012vitd', 'efsa2010fats']) assert.match(SOURCES[id].url, /^https:\/\/doi\.org\/10\./);
  assert.match(rulesAsText(), /\[SUP-2\] Creatine monohydrate, 3 to 5 g every day/);
  assert.match(NOTICE, /not medical advice/);
});

test('supplements: what the user adds stays, what the user takes off is not put back, and a line can be changed', () => {
  let p = buildSupplements(emptySupplements());
  assert.equal(p.source, 'rules'); assert.equal(p.items.length, 3); assert.ok(p.note.length > 20); assert.ok(p.at > 0);
  p = saveItem(p, { name: '  Magnesium ', dose: '300 mg', when: 'evening' });
  const mg = p.items.find((x) => x.name === 'Magnesium');
  assert.deepEqual([mg.by, mg.when, mg.dose], ['hand', 'evening', '300 mg']);
  p = removeItem(p, 'caffeine');
  assert.deepEqual(p.removed, ['Caffeine']);
  p = buildSupplements(p);
  assert.deepEqual(p.items.map((x) => x.name), ['Creatine monohydrate', 'Protein powder', 'Magnesium'], 'written again: caffeine stays off, magnesium stays on');
  // Changing a line the coach wrote makes it the user's own; its reason is kept.
  const why = p.items[0].why;
  p = saveItem(p, { id: 'creatine-monohydrate', name: 'Creatine monohydrate', dose: '5 g', when: 'morning' });
  assert.deepEqual([p.items[0].dose, p.items[0].when, p.items[0].by, p.items[0].why], ['5 g', 'morning', 'hand', why]);
  p = buildSupplements(p);
  assert.equal(p.items.find((x) => x.name === 'Creatine monohydrate').dose, '5 g', 'the rules do not overwrite it');
  assert.deepEqual(p.items.map((x) => x.name), ['Creatine monohydrate', 'Protein powder', 'Magnesium'], 'a changed line keeps its place, and there is one of it');
  // Adding something back by hand clears it from the list of things taken off.
  p = saveItem(p, { name: 'caffeine', dose: '100 mg', when: 'pre' });
  assert.deepEqual(p.removed, []);
  assert.equal(saveItem(p, { name: '   ' }).items.length, p.items.length, 'a line needs a name');
  assert.deepEqual(grouped(p.items).map((g) => [g.group, g.items.map((x) => x.name).join()]), [['Every day', 'Creatine monohydrate,Magnesium'], ['On training days', 'Protein powder,caffeine']]);
  assert.equal(shortList(p.items), 'Creatine monohydrate, Protein powder and 2 more');
  // Any line that is taken off is remembered, the user's own too: a line the coach wrote and the user changed must not come back either.
  p = removeItem(removeItem(p, p.items.find((x) => x.name === 'Magnesium').id), 'creatine-monohydrate');
  assert.deepEqual(p.removed, ['Magnesium', 'Creatine monohydrate']);
  assert.deepEqual(buildSupplements(p).items.map((x) => x.name), ['Protein powder', 'caffeine'], 'written again by the rules, creatine stays off');
  assert.equal(shortList([]), '');
});

test('supplements: a model\'s plan is checked line by line, keeps the user\'s lines as theirs, and an empty one changes nothing', () => {
  let cur = saveItem(buildSupplements(emptySupplements()), { name: 'Magnesium', dose: '300 mg', when: 'evening' });
  cur = removeItem(cur, 'caffeine');
  const next = fromAiSupplements({ items: [
    { name: 'Creatine monohydrate', dose: '5 g', when: 'any', why: 'Evidence.', caution: null, optional: false },
    { name: 'magnesium', dose: '400 mg', when: 'evening', why: 'Yours.', caution: null, optional: false },
    { name: 'Zinc', dose: '10 mg', when: 'whenever', why: 'x', caution: 7, optional: 'yes' },
    { name: '', dose: '1', when: 'any' }, null, 'text',
    { name: 'Creatine monohydrate', dose: '99 g', when: 'any' },
  ], note: '  A short   list. ' }, 'claude', cur);
  assert.equal(next.source, 'claude'); assert.equal(next.note, 'A short list.');
  assert.deepEqual(next.items.map((x) => [x.name, x.dose, x.when, x.by]), [['Creatine monohydrate', '5 g', 'any', 'claude'], ['magnesium', '400 mg', 'evening', 'hand'], ['Zinc', '10 mg', 'any', 'claude']]);
  assert.equal(next.items[2].optional, false); assert.equal(next.items[2].caution, '7');
  assert.equal(new Set(next.items.map((x) => x.id)).size, next.items.length, 'every line has an id of its own');
  assert.deepEqual(next.removed, ['Caffeine'], 'still off: the model did not bring it back');
  // Asked for in the chat, the model brings a line back; it is then no longer on the list of things taken off.
  assert.deepEqual(fromAiSupplements({ items: [{ name: 'Caffeine', dose: '200 mg', when: 'pre', why: 'Asked for.' }], note: '' }, 'openai', cur).removed, []);
  assert.equal(fromAiSupplements({ items: [], note: '' }, 'claude', cur), null);
  assert.equal(fromAiSupplements({ items: [{ dose: '1 g' }] }, 'claude', cur), null);
  assert.equal(fromAiSupplements(null, 'claude', cur), null);
  assert.equal(fromAiSupplements({ items: Array.from({ length: 30 }, (_, i) => ({ name: `Thing ${i}`, when: 'any' })) }, 'claude', cur).items.length, 12, 'never a long list');
});

test('supplements: saved with the rest, read back whole, sent to the model and part of its answer', () => {
  assert.deepEqual(emptyState().supplements, emptySupplements());
  const old = hydrate({ profile: {}, sessions: [] });
  assert.deepEqual(old.supplements, emptySupplements(), 'data saved before supplements existed loads with an empty plan');
  const odd = hydrateSupplements({ prefs: { weightKg: '900', noCaffeine: 'yes', littleSun: true }, items: [{ name: 'Creatine', when: 'nope' }, { dose: '1' }], removed: ['x', '', 5], note: 9 });
  assert.deepEqual(odd.prefs, { weightKg: null, noCaffeine: false, littleSun: true, littleFish: false });
  assert.deepEqual(odd.items.map((x) => [x.name, x.when, x.by]), [['Creatine', 'any', 'hand']]);
  assert.deepEqual(odd.removed, ['x', '5']);
  // The cloud copy carries it, and a cloud record from before supplements existed does not wipe the plan on this device.
  assert.equal(mergeStates({ ...emptyState(), updatedAt: 5, supplements: buildSupplements(emptySupplements()) }, { updatedAt: 9, profile: {}, plan: null }, []).state.supplements.items.length, 3);
  const mine = { ...emptyState(), updatedAt: 5, supplements: buildSupplements(emptySupplements()) };
  assert.equal(mergeStates(mine, null, []).state.supplements.items.length, 3);
  // The request shows the model the plan as it stands.
  const sup = removeItem(saveItem({ ...buildSupplements(emptySupplements()), prefs: { weightKg: 80, noCaffeine: false, littleSun: true, littleFish: false } }, { name: 'Magnesium', dose: '300 mg', when: 'evening' }), 'caffeine');
  const out = supplementsOut(sup);
  assert.deepEqual([out.body_weight_kg, out.no_caffeine, out.little_sun, out.rarely_eats_oily_fish], [80, false, true, false]);
  assert.deepEqual(out.taken_off_by_user, ['Caffeine']);
  assert.deepEqual(out.current_plan.find((x) => x.name === 'Magnesium'), { name: 'Magnesium', dose: '300 mg', when: 'evening', added_by_user: true });
  const req = JSON.parse(interviewRequest({ profile: emptyProfile(), equipment: emptyEquipment(), plan: null, chat: [], message: 'hi', supplements: sup }));
  assert.equal(req.supplement_plan.body_weight_kg, 80);
  assert.ok(JSON.parse(interviewRequest({ profile: emptyProfile(), equipment: emptyEquipment(), plan: null, chat: [], message: 'hi' })).supplement_plan.current_plan.length === 0);
  // The answer format has the field, every part of it required, as the strict formats ask.
  const f = OUTPUT_SCHEMA.properties.supplements.anyOf[0];
  assert.ok(OUTPUT_SCHEMA.required.includes('supplements'));
  assert.deepEqual(f.properties.items.items.required, ['name', 'dose', 'when', 'why', 'caution', 'optional']);
  assert.deepEqual(f.properties.items.items.properties.when.enum, Object.keys(WHEN));
  assert.equal(f.additionalProperties, false);
  assert.match(SYSTEM_PROMPT, /\nSupplements\nThe app keeps a supplement plan/);
  assert.match(SYSTEM_PROMPT, /Never put back a name from taken_off_by_user/);
  assert.equal(tidy({ supplements: { items: 'no' } }).supplements, null);
  assert.deepEqual(tidy({ supplements: { items: [], note: 'n' } }).supplements, { items: [], note: 'n' });
});
