import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProfile, mergeProfile, mergeAiProfile, afterWorkout, afterSetSaved, reviewSession, undoChange, redoChange, editChange, recordUpdate, recomputeSession, deleteWorkout, logActivity, activityText, reviewEquipment, retryPending, reviewWaiting, startTraining } from '../js/ai/coach.js';
import { mergeStates } from '../js/cloud.js';
import { tidy, sourceName } from '../js/ai/ai.js';
import { openaiParams } from '../js/ai/openai.js';
import { providerSays, ROOM } from '../js/ai/errors.js';
import { OUTPUT_SCHEMA, SYSTEM_PROMPT, LOOKUP_SYSTEM, interviewRequest, newPlanRequest, sessionRequest, equipmentRequest, lookupRequest, parseLookup, trainNowRequest, nextRunRequest, activityRequest } from '../js/ai/prompts.js';
import { recommend, completeDay, queueState } from '../js/domain/schedule.js';
import { askAgain, reviewRunning, setWeight } from '../js/ai/coach.js';
import { userSays, buildPlan, canRestorePlan, restorePlan, recentCount, writeSupplements } from '../js/ai/coach.js';
import { continueFrom, cycleNext } from '../js/domain/schedule.js';
import { knownWeights, fillLoads, fitPlan, fillPairs, normalizePlan, dayMinutes } from '../js/domain/planner.js';
import { progressSteps } from '../js/domain/progression.js';
import { stepLine, stepText } from '../js/ui/past.js';
import { emptyProfile, generatePlan, missingFields, units } from '../js/domain/planner.js';
import { emptyEquipment, parseEquipmentText, applyEquipmentRead, applyMachineLookup, machineDetail, machineForExercise, machineLabel, isAvailable, isListed, EQUIPMENT, allExercises, SKETCH_IDS, sketchForExercise, sketchForEquipment, EXERCISES } from '../js/domain/catalog.js';
import { SKETCHES } from '../js/ui/sketch.js';
import { emptyState, hydrate } from '../js/store.js';
import * as store from '../js/store.js';
import { brokenExercises } from '../js/domain/planner.js';
import * as S from '../js/domain/session.js';

test('reader: the example message from the design gives goal, experience, days and time', () => {
  const { patch, got } = parseProfile("I want to build strength. I've trained for a year. I can come three times a week for 50 minutes.");
  assert.equal(patch.goal, 'strength'); assert.equal(patch.months, 12); assert.equal(patch.daysPerWeek, 3); assert.equal(patch.minutes, 50);
  assert.deepEqual(got.sort(), ['days', 'experience', 'goal', 'minutes']);
  assert.deepEqual(missingFields(mergeProfile(emptyProfile(), patch)), []);
});

test('reader: days, durations and sessions lengths in common wordings', () => {
  assert.deepEqual(parseProfile('Mondays, Wednesdays and Fridays work').patch.days, ['mon', 'wed', 'fri']);
  assert.equal(parseProfile('twice a week').patch.daysPerWeek, 2);
  assert.equal(parseProfile('4x a week, about an hour').patch.daysPerWeek, 4);
  assert.equal(parseProfile('4x a week, about an hour').patch.minutes, 60);
  assert.equal(parseProfile('45-60 minutes').patch.minutes, 60);
  assert.equal(parseProfile('an hour and a half').patch.minutes, 90);
  assert.equal(parseProfile('lifting for 18 months').patch.months, 18);
  assert.equal(parseProfile('2 and a half years').patch.months, 30);
  assert.equal(parseProfile("I'm a beginner").patch.months, 0);
  assert.equal(parseProfile('I had surgery 2 years ago').patch.months, undefined);
  assert.equal(parseProfile('three times a week').patch.months, undefined, '"a week" is not experience');
  assert.equal(parseProfile('3', { asked: 'days' }).patch.daysPerWeek, 3);
  assert.equal(parseProfile('45', { asked: 'minutes' }).patch.minutes, 45);
  assert.equal(parseProfile('2', { asked: 'experience' }).patch.months, 24);
  assert.equal(parseProfile('I want to get bigger').patch.goal, 'muscle');
  // How far ahead to plan can be said, and is not mistaken for experience.
  assert.deepEqual(parseProfile('make it a 3 week cycle').patch, { cycleWeeks: 3 });
  const both = parseProfile('I have trained for 2 years, 3 times a week, plan 2 weeks ahead? no: a 2-week cycle').patch;
  assert.equal(both.months, 24); assert.equal(both.cycleWeeks, 2); assert.equal(both.daysPerWeek, 3);
  assert.equal(parseProfile('a cycle of nine weeks').patch.cycleWeeks, 4, 'capped');
  assert.equal(parseProfile('just want to stay healthy').patch.goal, 'general');
});

test('reader: skip, keep and limitations', () => {
  const a = parseProfile("No deadlifts please, but I love pull-ups. My left knee hurts on lunges.");
  assert.ok(a.patch.avoid.includes('bb_deadlift'));
  assert.ok(a.patch.include.includes('pull_up'));
  assert.deepEqual(a.patch.avoidTags, ['knee']);
  assert.equal(a.patch.limitations, 'My left knee hurts on lunges', 'kept as typed');
  assert.equal(parseProfile('I think my Left Shoulder is sore. but I can train').patch.limitations, 'I think my Left Shoulder is sore');
  const b = parseProfile("I don't like squats and I want bench press");
  assert.ok(b.patch.avoid.includes('bb_back_squat')); assert.ok(b.patch.include.includes('bb_bench_press'));
  const c = parseProfile('bad lower back');
  assert.deepEqual(c.patch.avoidTags, ['spine']);
  assert.ok(parseProfile('No, nothing', { asked: 'extras' }).nothing);
  assert.equal(parseProfile('I prefer machines', { asked: 'extras' }).patch.preferences, 'I prefer machines');
  const merged = mergeProfile({ ...emptyProfile(), include: ['bb_deadlift'] }, a.patch);
  assert.ok(!merged.include.includes('bb_deadlift'), 'a later "no" beats an earlier "yes"');
});

test('claude profile: unknown ids and odd values are dropped', () => {
  const p = mergeAiProfile(emptyProfile(), { goal: 'muscle', months_training: 8, days_per_week: 9, weekdays: [], minutes_per_session: 400, preferences: null, limitations: 'none', avoid_exercise_ids: ['bb_deadlift', 'fake'], include_exercise_ids: ['pull_up', 'bb_deadlift'] }, emptyEquipment());
  assert.equal(p.goal, 'muscle'); assert.equal(p.daysPerWeek, 6); assert.equal(p.minutes, 150);
  assert.deepEqual(p.avoid, ['bb_deadlift']); assert.deepEqual(p.include, ['pull_up']);
});

test('claude answer: missing or wrong fields never break the app', () => {
  assert.deepEqual(tidy(null), { message: '', questions: [], profile: null, ready_for_plan: false, rebuild_plan: false, plan: null, changes: [], equipment: null, schedule: null, outlook: '', supplements: null });
  assert.equal(tidy({ outlook: '  Eight  weeks\nof steady work. ' }).outlook, 'Eight weeks of steady work.');
  assert.equal(tidy({ schedule: { order: [] } }).schedule, null, 'a schedule with no first session is not a schedule');
  assert.equal(tidy({ equipment: 'lots' }).equipment, null);
  const t = tidy({ message: ' hi ', questions: ['a', 3, ''], plan: { days: 'x' }, changes: [null, { field: 'load' }], ready_for_plan: 'yes' });
  assert.equal(t.message, 'hi'); assert.deepEqual(t.questions, ['a']); assert.equal(t.plan, null); assert.equal(t.changes.length, 1); assert.equal(t.ready_for_plan, false);
});

test('prompt: schema is strict everywhere and requests carry the mode and rules version', () => {
  const walk = (s) => {
    if (s.anyOf) return s.anyOf.forEach(walk);
    if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); }
    if (s.type === 'array') walk(s.items);
    for (const k of ['minimum', 'maximum', 'minLength', 'maxLength', 'multipleOf']) assert.ok(!(k in s), `unsupported keyword ${k}`);
  };
  walk(OUTPUT_SCHEMA);
  // Claude turns a request down when the answer format has more than 16 fields that may be null.
  const unions = (s) => (s.anyOf ? 1 + s.anyOf.reduce((n, x) => n + unions(x), 0) : Array.isArray(s.type) ? 1 : s.type === 'object' ? Object.values(s.properties).reduce((n, x) => n + unions(x), 0) : s.type === 'array' ? unions(s.items) : 0);
  assert.ok(unions(OUTPUT_SCHEMA) <= 12, `${unions(OUTPUT_SCHEMA)} fields that may be null; Claude takes 16 at most, and 12 leaves room`);
  assert.ok(SYSTEM_PROMPT.includes('Training rules library, version'));
  assert.ok(!/\d{13}/.test(SYSTEM_PROMPT), 'no timestamps in the cached system text');
  const profile = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50 };
  const eq = emptyEquipment();
  const plan = generatePlan(profile, eq, { db_bench_press: { value: 20, step: 2 } });
  const a = JSON.parse(interviewRequest({ profile, equipment: eq, plan: null, chat: [{ role: 'user', text: 'hi' }], message: 'hello' }));
  assert.equal(a.mode, 'interview'); assert.ok(a.rules_version); assert.ok(a.available_exercises.length > 10);
  assert.ok(!a.available_exercises.some((x) => x.id === 'leg_press'), 'only doable exercises are offered');
  const b = JSON.parse(newPlanRequest({ profile, equipment: eq, weights: {} }));
  assert.equal(b.profile.sessions_per_week, 3); assert.equal(b.profile.weeks_ahead, 2); assert.ok(!('weekdays' in b.profile));
  assert.ok(/not a calendar/.test(SYSTEM_PROMPT) && !/weekly resistance-training plan/.test(SYSTEM_PROMPT));
  let s = S.startSession(plan, 'd1', 1000); s = S.beginSet(s, 2000); s = S.finishSet(s, 4000);
  const c = JSON.parse(sessionRequest({ mode: 'in_session', profile, equipment: eq, plan, session: s, past: [] }));
  assert.equal(c.mode, 'in_session'); assert.equal(c.session.exercises[0].sets[0].reps, plan.days[0].exercises[0].reps);
  assert.equal(c.session.exercises[0].exercise_key, 'd1e1');
  // Timing goes with every set, and changes the app already made are named as such.
  assert.equal(c.session.exercises[0].sets[0].seconds_under_load, 2); assert.ok('rest_before_seconds' in c.session.exercises[0].sets[0]);
  assert.ok('already_applied' in c && !('already_proposed' in c));
  assert.ok('outlook' in OUTPUT_SCHEMA.properties);
  assert.ok(/makes your changes at once/.test(SYSTEM_PROMPT) && /"activity"/.test(SYSTEM_PROMPT) && /The long view/.test(SYSTEM_PROMPT));
  const run = S.newActivity({ type: 'run', minutes: 45, effort: 'hard' }, 5000000);
  const d = JSON.parse(activityRequest({ profile, plan, sessions: [s, run], activity: run, now: 5000000 + 3600e3 }));
  assert.equal(d.mode, 'activity'); assert.equal(d.logged_activity.activity, 'Run'); assert.equal(d.logged_activity.minutes, 45);
  assert.deepEqual(d.logged_activity.counts_as_work_for, ['Quads', 'Hamstrings and glutes', 'Calves']);
  assert.equal(d.other_activities.length, 0, 'the logged one is not listed twice');
});

test('openai request: strict schema, nothing stored, reasoning only where the model takes it', () => {
  const p = openaiParams('gpt-6.1-sol', '{"mode":"interview"}', true);
  assert.equal(p.text.format.type, 'json_schema'); assert.equal(p.text.format.strict, true);
  assert.match(p.text.format.name, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(p.text.format.schema, OUTPUT_SCHEMA, 'the same answer format as the Claude path');
  assert.equal(p.store, false); assert.equal(p.input, '{"mode":"interview"}');
  assert.ok(p.instructions.includes('Training rules library, version'));
  assert.deepEqual(p.reasoning, { effort: 'low' });
  assert.equal(openaiParams('gpt-6-astra', 'x', false).reasoning.effort, 'medium');
  assert.ok(!('reasoning' in openaiParams('gpt-4.1', 'x', true)));
  assert.ok(!('reasoning' in openaiParams('gpt-5.3-chat-latest', 'x', true)));
  for (const k of ['temperature', 'top_p', 'tools']) assert.ok(!(k in p));
  // The reserved answer room counts against the per-minute limit, so it is kept small.
  assert.equal(p.max_output_tokens, ROOM.quick); assert.equal(openaiParams('gpt-6.1-sol', 'x', false).max_output_tokens, ROOM.normal);
  assert.ok(ROOM.normal <= 8000 && ROOM.quick <= 4000);
  assert.equal(providerSays({ message: '429 Rate limit reached in organization org-AbC123 on tokens per min: Limit 10000.' }), 'Rate limit reached in organization your account on tokens per min: Limit 10000.');
  assert.ok(providerSays({ message: 'x'.repeat(400) }).length <= 220); assert.equal(providerSays(null), '');
  // OpenAI's strict mode: the root is a plain object and nesting stays shallow.
  assert.equal(OUTPUT_SCHEMA.type, 'object'); assert.ok(!OUTPUT_SCHEMA.anyOf);
  const depth = (s) => (s.anyOf ? Math.max(...s.anyOf.map(depth)) : s.type === 'object' ? 1 + Math.max(0, ...Object.values(s.properties).map(depth)) : s.type === 'array' ? depth(s.items) : 0);
  assert.ok(depth(OUTPUT_SCHEMA) <= 5, `schema nests ${depth(OUTPUT_SCHEMA)} objects deep`);
  assert.equal(sourceName('openai'), 'OpenAI'); assert.equal(sourceName('claude'), 'Claude'); assert.equal(sourceName('rules'), 'the training rules');
});

test('train now and next run: the model gets the list, the history and the app\'s own pick', () => {
  const profile = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50 };
  const eq = emptyEquipment();
  let plan = generatePlan(profile, eq, { db_bench_press: { value: 20, step: 2 } });
  const t0 = new Date(2026, 10, 9, 18).getTime();
  let w = S.startSession(plan, 'd1', t0);
  while (w.status === 'active') { if (S.needsWeight(w)) w = S.setStartingWeight(w, 20, 2, t0); w = S.beginSet(w, t0); w = S.finishSet(w, t0 + 2); if (w.phase === 'optional') w = S.endSession(w, t0 + 3); }
  plan = completeDay(plan, 'd1');
  const now = t0 + 26 * 3600e3; // the next evening: a day early
  const pick = recommend(plan, [w], now);
  const req = JSON.parse(trainNowRequest({ profile, equipment: eq, plan, sessions: [w], now, pick }));
  assert.equal(req.mode, 'train_now'); assert.equal(req.days_off_plan, -1);
  assert.deepEqual(req.current_plan.list, { done: ['d1'], skipped: [], still_to_do_in_order: ['d2', 'd3', 'd4', 'd5', 'd6'] });
  assert.equal(req.current_plan.sessions[0].rest_days_after, 1); assert.ok(!('weekday' in req.current_plan.sessions[0]));
  assert.equal(req.recent_workouts[0].title, 'Upper body A'); assert.equal(req.recent_workouts[0].days_ago, 1); assert.equal(req.recent_workouts[0].planned_rest_days_after, 1);
  assert.ok(req.recent_workouts[0].sets_done_by_muscle_group.Chest >= 3);
  assert.equal(req.hours_since_muscle_group_was_trained.Back, 26); assert.equal(req.workouts_in_last_7_days, 1);
  assert.equal(req.app_pick.session_id, 'd2'); assert.deepEqual(req.app_pick.order_after_today, pick.order.slice(1));
  const nr = JSON.parse(nextRunRequest({ profile, equipment: eq, plan, sessions: [w], weights: { db_bench_press: { value: 20 } }, now }));
  assert.equal(nr.mode, 'next_run'); assert.equal(nr.profile.weeks_ahead, 2); assert.ok(nr.available_exercises.length > 10);
  assert.deepEqual(nr.results_by_exercise.db_bench_press[0].reps, w.exercises[0].sets.map((x) => x.actual.reps));
  assert.equal(nr.known_loads.db_bench_press, 20);
  for (const k of ['first_session_id', 'reason', 'order', 'rest_days', 'ease_percent']) assert.ok(k in OUTPUT_SCHEMA.properties.schedule.anyOf[0].properties, k);
  assert.ok('rest_days_after' in OUTPUT_SCHEMA.properties.plan.anyOf[0].properties.days.items.properties);
});

test('gym text: named machines, things the gym lacks, own machines and the rest', () => {
  const r = parseEquipmentText('We have a lat pulldown, leg press and cables. Also a glute drive machine and a sauna. No barbell.');
  assert.deepEqual(r.add, ['lat_pulldown', 'leg_press', 'cable']);
  assert.deepEqual(r.off, ['barbell']);
  assert.deepEqual(r.custom, [{ name: 'Glute drive', pattern: 'glute' }]);
  assert.deepEqual(r.unknown, ['sauna']);
  assert.deepEqual(r.machines, [], 'no maker named, nothing to identify');
  const list = parseEquipmentText('smith machine\nhack squat\npec deck\nhip abductor\nassisted pull-up machine\ntreadmills\nrowing machine\nseated row');
  assert.deepEqual(list.add.sort(), ['hack_squat', 'pec_deck', 'seated_row', 'smith']);
  assert.deepEqual(list.custom, [{ name: 'Hip abductor', pattern: 'glute' }]);
  assert.ok(list.unknown.some((u) => /assisted/.test(u)) && list.unknown.some((u) => /treadmill/.test(u)) && list.unknown.some((u) => /rowing/.test(u)), 'cardio and assisted machines are not guessed at');
  const neg = parseEquipmentText('squat rack, dumbbell rack up to 40kg, no pull-up bar or dip bars, there is no leg curl but there is a leg extension');
  assert.deepEqual(neg.add.sort(), ['dumbbells', 'leg_extension', 'rack']);
  assert.deepEqual(neg.off.sort(), ['dip_station', 'leg_curl', 'pullup_bar']);
  assert.deepEqual(parseEquipmentText('functional trainer and free weights').add.sort(), ['barbell', 'cable', 'dumbbells']);
  assert.deepEqual(parseEquipmentText(''), { add: [], off: [], custom: [], unknown: [], machines: [] });
});

test('gym text: saving is exact about what changed and never invents equipment', () => {
  let n = 0;
  const id = () => `cm-${++n}`;
  const eq = emptyEquipment(); eq.items.leg_press = true;
  const res = applyEquipmentRead(eq, {
    add: ['lat_pulldown', 'leg_press', 'dumbbells', 'not_real'], off: ['barbell', 'smith', 'lat_pulldown'],
    custom: [{ name: '  Glute   drive ', pattern: 'glute' }, { name: 'Leg press', pattern: 'squat' }, { name: 'Odd thing', pattern: 'nope' }, { name: 'Belt squat', pattern: 'squat' }],
    unknown: ['sauna', 'sauna', ''],
  }, id);
  assert.ok(res.changed);
  assert.deepEqual(res.summary.added, ['Lat pulldown']);
  assert.deepEqual(res.summary.already.sort(), ['Dumbbells', 'Leg press']);
  assert.deepEqual(res.summary.off, ['Barbell and plates'], 'a machine that was never listed is not turned off, and add beats off');
  assert.deepEqual(res.summary.custom, ['Glute drive (glutes)', 'Belt squat (squat)']);
  assert.deepEqual(res.summary.unknown, ['sauna', 'Odd thing']);
  assert.ok(isAvailable(res.equipment, 'lat_pulldown') && !isAvailable(res.equipment, 'barbell') && !isListed(res.equipment, 'smith'));
  assert.ok(allExercises(res.equipment).some((x) => x.name === 'Belt squat' && x.pattern === 'squat'), 'own machines become exercises the planner can use');
  assert.deepEqual(eq, { items: { leg_press: true }, custom: [], details: {} }, 'the input is not changed');
  assert.deepEqual(res.summary.described, []);
  const again = applyEquipmentRead(res.equipment, { add: ['lat_pulldown'], custom: [{ name: 'glute drive', pattern: 'glute' }] }, id);
  assert.ok(!again.changed); assert.equal(again.equipment.custom.length, 2);
  const req = JSON.parse(equipmentRequest({ equipment: res.equipment, text: 'cables' }));
  assert.equal(req.mode, 'equipment'); assert.equal(req.equipment_catalog.length, EQUIPMENT.length);
  assert.ok(req.movements.some((m) => m.id === 'glute')); assert.deepEqual(req.own_machines, ['Glute drive', 'Belt squat']);
});

test('machines by maker: the built-in reader notes the maker for the group it was named for', () => {
  const r = parseEquipmentText("It's these machines from Technogym: leg press, chest press and the glute machine. Also a smith machine.");
  assert.deepEqual(r.add, ['leg_press', 'chest_press', 'smith']);
  assert.deepEqual(r.custom, [{ name: 'Glute machine', pattern: 'glute' }]);
  assert.deepEqual(r.machines, [{ ref: 'leg_press', vendor: 'Technogym' }, { ref: 'chest_press', vendor: 'Technogym' }, { ref: 'Glute machine', vendor: 'Technogym' }], 'the maker stops at the end of the sentence');
  const h = parseEquipmentText('by hammer strength: iso-lateral row, incline press\nlat pulldown');
  assert.deepEqual(h.machines.map((m) => m.vendor), ['Hammer Strength', 'Hammer Strength']);
  assert.equal(parseEquipmentText('I get there by the bus: leg press').machines.length, 0, '"by the ..." is not a maker');
  let n = 0;
  const res = applyEquipmentRead(emptyEquipment(), r, () => `cm-${++n}`);
  assert.deepEqual(machineDetail(res.equipment, 'leg_press'), { vendor: 'Technogym', basis: 'stated' });
  assert.equal(machineDetail(res.equipment, 'smith'), null);
  assert.equal(machineDetail(res.equipment, 'cm-1').vendor, 'Technogym');
  assert.deepEqual(res.summary.described.map((d) => `${d.name}:${d.label}:${d.basis}`), ['Leg press:Technogym:stated', 'Chest press machine:Technogym:stated', 'Glute machine:Technogym:stated']);
});

test('machines by maker: what the model knows is saved, and a web result needs a real source', () => {
  let n = 0;
  const read = {
    add: ['leg_press', 'chest_press'], custom: [{ name: 'Belt squat', pattern: 'squat' }],
    machines: [
      { ref: 'leg_press', vendor: ' Technogym ', model: 'Selection 900 Leg Press', how: 'Seated; you push a footplate away.', isolates: 'Quadriceps and glutes', loading: 'selectorized', notes: null, basis: 'memory' },
      { ref: 'Belt squat', vendor: 'Pit Shark', model: null, how: 'Belt around the hips, weight hangs between the legs.', isolates: 'Quadriceps', loading: 'laser', basis: 'memory' },
      { ref: 'not_on_the_list', vendor: 'X', model: 'Y', how: 'z', isolates: 'w', basis: 'memory' },
      { ref: 'chest_press', vendor: '', model: '', how: '', isolates: '', basis: 'memory' },
    ],
  };
  const res = applyEquipmentRead(emptyEquipment(), read, () => `cm-${++n}`);
  const lp = machineDetail(res.equipment, 'leg_press');
  assert.deepEqual(lp, { vendor: 'Technogym', model: 'Selection 900 Leg Press', how: 'Seated; you push a footplate away.', isolates: 'Quadriceps and glutes', loading: 'selectorized', basis: 'memory' });
  assert.equal(machineLabel(lp), 'Technogym Selection 900 Leg Press');
  assert.ok(!('loading' in machineDetail(res.equipment, 'cm-1')), 'an unknown way of loading is dropped');
  assert.equal(machineDetail(res.equipment, 'chest_press'), null, 'an empty description saves nothing');
  assert.equal(Object.keys(res.equipment.details).length, 2, 'a machine that is not on the list gets no details');
  assert.equal(res.summary.described.length, 2);

  // Web lookup: only an https address the search really returned counts.
  const found = [
    { ref: 'leg_press', vendor: 'Technogym', model: 'Selection 900 Leg Press', how_it_works: 'From the page: five backrest positions.', isolates: 'Quadriceps, then glutes', loading: 'selectorized', notes: '', source_url: 'https://maker.example/leg-press/' },
    { ref: 'cm-1', vendor: 'Pit Shark', model: 'Belt Squat', how_it_works: 'Made up.', isolates: 'Everything', loading: 'plate_loaded', source_url: 'https://invented.example/belt' },
    { ref: 'chest_press', vendor: 'T', model: 'M', how_it_works: 'h', isolates: 'i', loading: 'other', source_url: 'http://maker.example/plain-http' },
    { ref: 'smith', vendor: 'T', model: 'M', how_it_works: 'h', isolates: 'i', loading: 'other', source_url: 'https://maker.example/leg-press' },
  ];
  const merged = applyMachineLookup(res.equipment, found, ['https://maker.example/leg-press', 'http://maker.example/plain-http']);
  assert.deepEqual(merged.described.map((d) => `${d.id}:${d.basis}:${d.host}`), ['leg_press:web:maker.example']);
  const web = machineDetail(merged.equipment, 'leg_press');
  assert.equal(web.basis, 'web'); assert.equal(web.source, 'https://maker.example/leg-press/'); assert.match(web.how, /five backrest positions/);
  assert.equal(machineDetail(merged.equipment, 'cm-1').basis, 'memory', 'an invented address changes nothing');
  assert.equal(machineDetail(merged.equipment, 'smith'), null, 'a machine nobody asked about is ignored');
  assert.deepEqual(applyMachineLookup(res.equipment, 'garbage', null).described, []);
  // Reading the same text again changes nothing, still lists the machines, and keeps a checked result.
  const again = applyEquipmentRead(merged.equipment, read, () => 'cm-x');
  assert.ok(!again.changed); assert.equal(again.summary.described.length, 2);
  assert.equal(again.summary.described.find((d) => d.id === 'leg_press').basis, 'web');
  assert.match(machineDetail(again.equipment, 'leg_press').how, /five backrest positions/, 'memory does not overwrite what was found on the web');

  // The coach sees it: in the equipment list and on the exercises done on that machine.
  const profile = { ...emptyProfile(), goal: 'muscle', months: 12, daysPerWeek: 3, minutes: 50 };
  const req = JSON.parse(newPlanRequest({ profile, equipment: merged.equipment, weights: {} }));
  const eqOut = req.equipment.find((x) => x.name === 'Leg press');
  assert.equal(eqOut.maker, 'Technogym'); assert.equal(eqOut.model, 'Selection 900 Leg Press'); assert.match(eqOut.how_it_works, /backrest/);
  assert.equal(eqOut.isolates, 'Quadriceps, then glutes'); assert.equal(eqOut.checked, 'found on the web'); assert.equal(eqOut.loading, 'weight stack with a pin');
  assert.ok(req.equipment.includes('Dumbbells'), 'entries with nothing known stay plain names');
  assert.equal(req.available_exercises.find((x) => x.id === 'leg_press').machine.maker, 'Technogym');
  assert.match(req.available_exercises.find((x) => x.name === 'Belt squat').machine.checked, /not checked/);
  assert.equal(machineForExercise(merged.equipment, allExercises(merged.equipment).find((x) => x.id === 'leg_press')).name, 'Leg press');
  assert.equal(machineForExercise(merged.equipment, allExercises(merged.equipment).find((x) => x.id === 'db_curl')), null);
  assert.ok(SYSTEM_PROMPT.includes('what it isolates'));
});

test('sketches: every kind of equipment has a drawing, and every exercise maps to the right one', () => {
  assert.deepEqual(Object.keys(SKETCHES).sort(), [...SKETCH_IDS].sort());
  for (const [id, sk] of Object.entries(SKETCHES)) { assert.ok(sk.name && sk.parts.length >= 2, id); for (const p of sk.parts) assert.ok(['f', 'p', 'm', 'mp', 'mr', 'c', 's', 'w', 'r'].includes(p[0]), `${id}: ${p[0]}`); }
  for (const x of EQUIPMENT) assert.ok(SKETCHES[sketchForEquipment(emptyEquipment(), x.id)?.id], `no drawing for ${x.name}`);
  assert.equal(sketchForEquipment(emptyEquipment(), 'ab_machine').id, 'ab', 'the abdominal machine uses the ab drawing');
  const eq = emptyEquipment(); Object.assign(eq.items, { leg_press: true, rack: true, cable: true, smith: true });
  const look = (id) => sketchForExercise(eq, EXERCISES.find((x) => x.id === id));
  assert.deepEqual(look('leg_press'), { id: 'leg_press', loading: undefined });
  assert.equal(look('db_bench_press').id, 'dumbbells'); assert.equal(look('bb_back_squat').id, 'rack'); assert.equal(look('bb_deadlift').id, 'barbell');
  assert.equal(look('pull_up').id, 'pullup_bar'); assert.equal(look('cable_pushdown').id, 'cable'); assert.equal(look('smith_bench_press').id, 'smith');
  assert.equal(look('push_up'), null, 'floor work needs no drawing');
  for (const x of EXERCISES.filter((e) => e.equip.length)) assert.ok(SKETCHES[sketchForExercise({ items: Object.fromEntries(EQUIPMENT.map((q) => [q.id, true])), custom: [], details: {} }, x)?.id], x.id);
  // A machine of the gym's own: by what it trains, or by what the model said it looks like; plates when it is plate-loaded.
  let n = 0;
  const res = applyEquipmentRead(eq, {
    custom: [{ name: 'Glute drive', pattern: 'glute' }, { name: 'Iso row', pattern: 'pull_h' }],
    machines: [{ ref: 'Iso row', vendor: 'Hammer Strength', how: 'Two arms move on their own.', isolates: 'Lats', loading: 'plate_loaded', sketch: 'seated_row', basis: 'memory' },
      { ref: 'leg_press', vendor: 'X', how: 'Sled.', isolates: 'Quads', loading: 'plate_loaded', looks_like: 'not_a_drawing', basis: 'memory' }],
  }, () => `cm-${++n}`);
  assert.deepEqual(sketchForEquipment(res.equipment, 'cm-1'), { id: 'glute', loading: undefined });
  assert.deepEqual(sketchForEquipment(res.equipment, 'cm-2'), { id: 'seated_row', loading: 'plate_loaded' });
  assert.deepEqual(sketchForEquipment(res.equipment, 'leg_press'), { id: 'leg_press', loading: 'plate_loaded' });
  assert.ok(!('sketch' in machineDetail(res.equipment, 'leg_press')), 'an unknown drawing name is dropped');
  assert.deepEqual(OUTPUT_SCHEMA.properties.equipment.anyOf[0].properties.machines.items.properties.looks_like.enum, SKETCH_IDS);
  assert.ok(LOOKUP_SYSTEM.includes('looks_like') && LOOKUP_SYSTEM.includes('hack_squat'));
});

test('machine lookup: the request names each machine and the answer is read leniently', () => {
  const req = JSON.parse(lookupRequest([{ ref: 'leg_press', name: 'Leg press', vendor: 'Technogym', model: 'Selection 900' }, { ref: 'cm-1', name: 'Belt squat', vendor: 'Pit Shark' }]));
  assert.equal(req.task, 'machine_lookup');
  assert.deepEqual(req.machines[1], { ref: 'cm-1', kind: 'Belt squat', vendor: 'Pit Shark', model: null });
  assert.ok(/Never invent a model name or a web address/.test(LOOKUP_SYSTEM));
  assert.deepEqual(parseLookup('Sure. [{"ref":"a","x":1}, 5, {"no_ref":true}] Thanks.'), [{ ref: 'a', x: 1 }]);
  assert.deepEqual(parseLookup('nothing found'), []); assert.deepEqual(parseLookup('[oops'), []); assert.deepEqual(parseLookup('{"ref":"a"}'), []);
});

test('cloud merge: newer main record wins, sessions combine, deletions stick', () => {
  const sess = (id, updatedAt, startedAt = updatedAt) => ({ id, updatedAt, startedAt, status: 'done', exercises: [] });
  const local = { ...emptyState(), updatedAt: 200, plan: { id: 'local' }, sessions: [sess('a', 10), sess('b', 50), sess('gone', 5)], deletedSessions: ['gone'] };
  const remote = { ...emptyState(), updatedAt: 100, plan: { id: 'remote' }, deletedSessions: ['x'] };
  const m = mergeStates(local, remote, [sess('a', 20), sess('c', 30), sess('x', 1), sess('gone', 9)]);
  assert.equal(m.state.plan.id, 'local'); assert.ok(m.pushMain);
  assert.deepEqual(m.state.sessions.map((s) => s.id), ['a', 'c', 'b']);
  assert.equal(m.state.sessions[0].updatedAt, 20, 'newer copy of a session wins');
  assert.deepEqual([...m.pushSessions], ['b']); assert.deepEqual([...m.dropSessions].sort(), ['gone', 'x']);
  const m2 = mergeStates({ ...emptyState() }, remote, [sess('c', 30)]);
  assert.equal(m2.state.plan.id, 'remote'); assert.ok(!m2.pushMain, 'a fresh device adopts the cloud copy');
  // An empty device with a newer clock must not wipe a cloud copy that has a plan...
  const early = mergeStates({ ...emptyState(), updatedAt: 999, chat: [{ id: 'm1' }] }, remote, []);
  assert.equal(early.state.plan.id, 'remote'); assert.ok(!early.pushMain);
  // ...unless the user erased everything on purpose after the cloud copy was written.
  const erased = mergeStates({ ...emptyState(), updatedAt: 999, erasedAt: 999 }, remote, []);
  assert.equal(erased.state.plan, null); assert.ok(erased.pushMain);
  const h = hydrate({ ...m.state, activeSessionId: 'missing' });
  assert.equal(h.activeSessionId, null);
});

// ---------------------------------------------------------------- updates made at once
// No model is connected in these tests, so the training rules do the work.

const W0 = { db_bench_press: { value: 20, step: 2 } };
function freshApp(over = {}) {
  const profile = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50 };
  const equipment = emptyEquipment();
  const plan = generatePlan(profile, equipment, W0);
  store.replaceState({ ...emptyState(), profile, equipment, plan, weights: { ...W0 }, ...over });
  return store.getState();
}
/** Do a whole session through the store, as the workout screen does. */
function train(dayId, repsFor = () => null, start = Date.now() - 3600e3, { review = true } = {}) {
  let s = startTraining(dayId);
  s = { ...s, id: `s-${start.toString(36)}`, startedAt: start, log: [[0, 'start', dayId]] };
  store.set({ sessions: store.getState().sessions.map((x) => (x.status === 'active' ? s : x)), activeSessionId: s.id });
  let t = start;
  while (s.status === 'active') {
    if (S.needsWeight(s)) s = S.setStartingWeight(s, 20, 2, t);
    const { ex, set } = S.current(s);
    s = S.beginSet(s, t += 1000); const r = repsFor(ex, set); if (r != null) s = S.editDraft(s, { reps: r });
    s = S.finishSet(s, t += 1000);
    if (s.phase === 'optional') s = S.endSession(s, t); // no optional extras today
  }
  store.putSession(s);
  if (review) afterWorkout(s);
  return s;
}
const benchIn = (plan) => plan.days.flatMap((d) => d.exercises).filter((x) => x.exerciseId === 'db_bench_press');

test('after a workout: the plan is updated at once, with a summary, and every change can be undone, corrected or made again', () => {
  const before = freshApp().plan;
  const reps0 = benchIn(before)[0].reps;
  const s = train('d1');
  let st = store.getState();
  const update = st.proposals.find((p) => p.sessionId === s.id);
  assert.ok(update, 'an update is written down');
  assert.equal(update.mode, 'post_session'); assert.equal(update.source, 'rules'); assert.ok(!update.checking && !update.pending);
  assert.match(update.message, /^All \d+ sets done/);
  assert.ok(update.changes.length > 0 && update.changes.every((c) => c.status === 'applied' && c.undo), 'changes are in, each with what it replaced');
  const c = update.changes.find((x) => x.exerciseId === 'db_bench_press');
  assert.equal(c.field, 'reps');
  assert.ok(benchIn(st.plan).every((x) => x.reps === reps0 + 1), 'already in the plan, nothing to accept');
  assert.equal(st.plan.lastUpdate.text, update.message);
  assert.deepEqual(queueState(st.plan).done, ['d1']);
  assert.equal(reviewSession(s.id).id, update.id, 'asking again does not double it');
  // Undo puts back what was there.
  assert.ok(undoChange(update.id, c.id));
  st = store.getState();
  assert.ok(benchIn(st.plan).every((x) => x.reps === reps0));
  assert.equal(st.proposals[0].changes.find((x) => x.id === c.id).status, 'undone');
  assert.ok(!undoChange(update.id, c.id), 'nothing to undo twice');
  // Made again after all.
  assert.ok(redoChange(update.id, c.id));
  assert.ok(benchIn(store.getState().plan).every((x) => x.reps === reps0 + 1));
  // Corrected by hand: the user's number goes in, and the record says what the update had set.
  assert.ok(editChange(update.id, c.id, reps0 + 2));
  st = store.getState();
  const e = st.proposals[0].changes.find((x) => x.id === c.id);
  assert.equal(e.status, 'edited'); assert.equal(e.value, reps0 + 2); assert.equal(e.suggested, `${reps0 + 1} reps`); assert.equal(e.to, `${reps0 + 2} reps`);
  assert.ok(benchIn(st.plan).every((x) => x.reps === reps0 + 2));
  assert.ok(undoChange(update.id, c.id), 'a corrected change can still be undone');
  assert.ok(benchIn(store.getState().plan).every((x) => x.reps === reps0));
  // After a rebuild the old list no longer reaches into the new plan.
  store.set({ plan: { ...store.getState().plan, id: 'plan_new' } });
  const other = update.changes.find((x) => x.id !== c.id);
  assert.ok(!undoChange(update.id, other.id));
  assert.equal(store.getState().proposals[0].changes.find((x) => x.id === other.id).status, 'stale');
});

test('correcting or deleting the latest workout works the plan out again; an older one leaves it alone', () => {
  const before = freshApp().plan;
  const reps0 = benchIn(before)[0].reps;
  const s1 = train('d1', () => null, Date.now() - 3 * 864e5);
  assert.ok(benchIn(store.getState().plan).every((x) => x.reps === reps0 + 1));
  // The first bench set is corrected to two reps short: the +1 rep no longer holds.
  store.putSession(S.editSet(store.sessionById(s1.id), 0, 0, { reps: reps0 - 2, load: 20, rir: null }));
  assert.equal(recomputeSession(s1.id), 'redone');
  let st = store.getState();
  assert.ok(benchIn(st.plan).every((x) => x.reps === reps0), 'the change built on the old numbers is gone');
  const u = st.proposals.filter((p) => p.sessionId === s1.id);
  assert.equal(u.length, 1); assert.ok(!u[0].changes.some((c) => c.exerciseId === 'db_bench_press'));
  assert.match(u[0].message, /under plan/);
  // A second workout makes the first one history: correcting it now only changes the record.
  const s2 = train('d2', () => null, Date.now() - 864e5);
  const planNow = JSON.stringify(store.getState().plan);
  store.putSession(S.editSet(store.sessionById(s1.id), 0, 0, { reps: reps0, load: 20, rir: null }));
  assert.equal(recomputeSession(s1.id), 'old');
  assert.equal(JSON.stringify(store.getState().plan), planNow);
  // Deleting the latest workout takes its changes back and puts its session on the list again.
  const made = store.getState().proposals.find((p) => p.sessionId === s2.id).changes.filter((c) => c.status === 'applied');
  assert.ok(made.length > 0);
  deleteWorkout(s2.id);
  st = store.getState();
  assert.ok(!st.sessions.some((x) => x.id === s2.id) && !st.proposals.some((p) => p.sessionId === s2.id));
  assert.deepEqual(queueState(st.plan).done, ['d1']);
  for (const c of made) {
    const ex = st.plan.days.flatMap((d) => d.exercises).find((x) => x.exerciseId === c.exerciseId);
    assert.notEqual(c.field === 'reps' ? ex.reps : ex.load?.value, c.value, `${c.exerciseName} is back to what it was`);
  }
  // Deleting an older workout leaves the plan alone.
  train('d2', () => null, Date.now() - 3600e3);
  const keep = JSON.stringify(store.getState().plan);
  deleteWorkout(s1.id);
  assert.equal(JSON.stringify(store.getState().plan), keep);
});

test('during a workout: a missed set changes the sets to come at once, and the change can be undone', () => {
  freshApp();
  let s = startTraining('d1');
  const target = S.current(s).set.target.reps;
  s = S.beginSet(s); s = S.editDraft(s, { reps: target - 1 });
  const done = S.finishSet(s);
  store.putSession(done);
  afterSetSaved(s, s.exercises[0].key, 0);
  let live = store.activeSession();
  assert.ok(live.hint?.applied, 'made without asking');
  assert.equal(live.exercises[0].sets[1].target.load, 18);
  store.putSession(S.undoHint(live));
  assert.equal(store.activeSession().exercises[0].sets[1].target.load, 20);
  // Putting the rep back during the rest: no change is left standing.
  store.putSession(S.adjustLast(store.activeSession(), { reps: target }));
  afterSetSaved(store.activeSession(), s.exercises[0].key, 0);
  live = store.activeSession();
  assert.equal(live.hint, null); assert.equal(live.exercises[0].sets[1].target.load, 20);
});

test('other activity: logged with the workouts, explained in words, and gone again when deleted', () => {
  freshApp();
  const act = logActivity({ type: 'run', minutes: 45, effort: 'hard' });
  let st = store.getState();
  assert.equal(st.sessions.length, 1); assert.equal(st.activeSessionId, null);
  assert.equal(store.doneWorkouts(st).length, 0, 'not counted as a workout');
  const u = st.proposals.find((p) => p.sessionId === act.id);
  assert.equal(u.mode, 'activity'); assert.deepEqual(u.changes, []);
  assert.match(u.message, /45 min run, hard effort\. It counts as work for quads, hamstrings and glutes and calves/);
  assert.equal(st.plan.lastUpdate.text, u.message);
  assert.match(activityText({ title: 'Swim', activity: 'swim', minutes: 10, effort: 'easy' }), /Too light or too short/);
  // The first session of the plan trains legs too? Whatever is next, a leg session is not offered today.
  const pick = recommend(st.plan, st.sessions, Date.now() + 2 * 3600e3);
  const legs = (d) => d.exercises.some((x) => ['squat', 'hinge', 'lunge'].includes(x.pattern) && x.tier === 'main');
  assert.ok(!legs(st.plan.days.find((d) => d.id === pick.dayId)) || pick.flags.clash);
  deleteWorkout(act.id);
  st = store.getState();
  assert.equal(st.sessions.length, 0); assert.ok(!st.proposals.some((p) => p.sessionId === act.id));
});

test('equipment taken away: the plan swaps at once; an undone swap is not forced back in', () => {
  const eq = emptyEquipment(); eq.items.leg_press = true; eq.items.rack = true;
  const profile = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50 };
  store.replaceState({ ...emptyState(), profile, equipment: eq, plan: generatePlan(profile, eq, {}) });
  assert.equal(reviewEquipment(), null, 'nothing to do while everything is there');
  const eq2 = JSON.parse(JSON.stringify(eq)); eq2.items.rack = false;
  store.set({ equipment: eq2 });
  const n = brokenExercises(store.getState().plan, eq2).length;
  assert.ok(n > 0);
  const u = reviewEquipment();
  assert.equal(u.mode, 'equipment'); assert.equal(u.changes.length, n); assert.match(u.message, /equipment list changed/);
  assert.equal(brokenExercises(store.getState().plan, eq2).length, 0);
  assert.ok(undoChange(u.id, u.changes[0].id));
  assert.equal(brokenExercises(store.getState().plan, eq2).length >= 1, true);
  assert.equal(reviewEquipment(), null, 'the user said no to that one');
  assert.ok(reviewEquipment({ force: true }), '"Swap them" still works');
  assert.equal(brokenExercises(store.getState().plan, eq2).length, 0);
});

test('older data: a workout left on the old result step carries on as a set in progress', () => {
  const st = freshApp();
  let s = S.beginSet(S.setStartingWeight(S.startSession(st.plan, 'd1'), 20, 2));
  const old = hydrate({ ...st, sessions: [{ ...s, phase: 'log', log: undefined, last: undefined }], activeSessionId: s.id });
  assert.equal(old.sessions[0].phase, 'active'); assert.equal(old.activeSessionId, s.id);
  const done = S.finishSet(old.sessions[0]);
  assert.equal(done.phase, 'rest'); assert.equal(done.exercises[0].sets[0].status, 'done'); assert.ok(Array.isArray(done.log));
  assert.deepEqual(S.readLog({ ...done, log: undefined }), []);
});

test('offline: a review that waits is shown as waiting, and dropped when no model is connected any more', () => {
  freshApp();
  const s = train('d1');
  const u = store.getState().proposals.find((p) => p.sessionId === s.id);
  store.patchUpdate(u.id, { pending: true });
  assert.ok(reviewWaiting());
  retryPending(); // no model connected: there is nobody to ask
  assert.ok(!reviewWaiting());
  assert.equal(store.getState().proposals[0].changes.length, u.changes.length, 'the rule-based update stands');
  // Data saved by the version before, with changes that were never accepted: they can still be applied.
  const st = store.getState();
  const legacy = { id: 'p-old', createdAt: 1, mode: 'coach', source: 'claude', sessionId: null, changes: [{ id: 'c-old', status: 'open', exerciseKey: st.plan.days[0].exercises[0].key, exerciseName: 'x', field: 'sets', from: '4 sets', to: '2 sets', value: 2, reason: 'r' }] };
  store.set({ proposals: [...st.proposals, legacy] });
  assert.ok(redoChange('p-old', 'c-old'));
  assert.equal(store.getState().plan.days[0].exercises[0].sets, 2);
  const made = recordUpdate({ mode: 'coach', source: 'claude', changes: [{ id: 'c-x', exerciseKey: 'nope', exerciseName: 'gone', field: 'sets', value: 3, from: '', to: '', reason: 'r' }] });
  assert.equal(made.changes[0].status, 'stale', 'a change that points at nothing is written down, not made');
});

test('optional extras: the model is told about them, can pick them, and saved data gains them on load', () => {
  const profile = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50 };
  const eq = emptyEquipment();
  const plan = generatePlan(profile, eq);
  // What the model is sent.
  assert.match(SYSTEM_PROMPT, /Optional extras\n/); assert.match(SYSTEM_PROMPT, /\[OPT-1\]/);
  const dayProps = OUTPUT_SCHEMA.properties.plan.anyOf[0].properties.days.items;
  assert.ok(dayProps.required.includes('optional_exercises'));
  assert.deepEqual(dayProps.properties.optional_exercises.items.required, ['exercise_id', 'sets', 'rep_low', 'rep_high', 'rest_seconds', 'why']);
  const req = JSON.parse(interviewRequest({ profile, equipment: eq, plan, chat: [], message: 'hi' }));
  const sent = req.current_plan.sessions[0].optional_at_the_end;
  assert.deepEqual(sent.map((x) => x.exercise_key), plan.days[0].optional.map((o) => o.key));
  assert.ok(sent.every((x) => x.why && x.sets <= 2));
  // A finished workout says which exercise was an extra and which extras were left.
  let w = S.startSession(plan, 'd1', Date.now() - 3600e3); let t = w.startedAt;
  while (w.phase !== 'optional') { if (S.needsWeight(w)) w = S.setStartingWeight(w, 20, 2, t); w = S.beginSet(w, t += 1000); w = S.finishSet(w, t += 1000); }
  w = S.addOptional(w, w.optional[0].key, t);
  while (w.phase !== 'optional') { if (S.needsWeight(w)) w = S.setStartingWeight(w, 10, 2, t); w = S.beginSet(w, t += 1000); w = S.finishSet(w, t += 1000); }
  w = S.endSession(w, t += 1000);
  const after = JSON.parse(sessionRequest({ mode: 'after_session', profile, equipment: eq, plan, session: w, past: [] }));
  assert.equal(after.session.exercises.filter((x) => x.optional_extra).length, 1);
  assert.deepEqual(after.session.optional_extras_not_taken, [plan.days[0].optional[1].name]);
  // Loading data saved by an older version of the app: the plan gains its extras, nothing else moves.
  const old = { ...emptyState(), profile, equipment: eq, plan: { ...plan, days: plan.days.map(({ optional, ...d }) => d) } };
  const loaded = hydrate(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(loaded.plan.days.map((d) => d.optional.map((o) => o.exerciseId)), plan.days.map((d) => d.optional.map((o) => o.exerciseId)));
  assert.deepEqual(loaded.plan.days.map((d) => d.exercises), plan.days.map((d) => d.exercises));
  assert.equal(loaded.plan.version, plan.version);
});

test('pairs: the switch re-pairs the saved plan, the reader knows the words, and the model is told', () => {
  const st0 = freshApp();
  const paired = (plan) => plan.days.reduce((n, d) => n + units(d.exercises).filter((u) => u.length === 2).length, 0);
  assert.equal(paired(st0.plan), 0);
  const mins = st0.plan.days.map((d) => d.estMinutes);
  // Turning it on is one saved setting; the plan follows by itself.
  store.set({ profile: { ...st0.profile, pairs: true } });
  let st = store.getState();
  assert.ok(paired(st.plan) > 0, 'the saved plan has pairs now');
  assert.ok(st.plan.days.every((d, i) => d.estMinutes <= mins[i]) && st.plan.days.some((d, i) => d.estMinutes < mins[i]), 'and its sessions are shorter');
  // A change to the plan keeps the pairs right: take one of a pair out, and its partner is on its own or re-paired by the rules.
  const day = st.plan.days[0];
  const first = units(day.exercises).find((u) => u.length === 2);
  recordUpdate({ mode: 'coach', source: 'rules', changes: [{ id: 'c-rm', exerciseKey: first[0].key, exerciseName: first[0].name, field: 'remove', value: null, from: '', to: '', reason: 'test' }] });
  st = store.getState();
  const left = st.plan.days[0].exercises;
  assert.ok(!left.some((x) => x.key === first[0].key));
  assert.ok(units(left).every((u) => u.length === 1 || (u[0].pair === u[1].pair)), 'no exercise is left pointing at a partner that is gone');
  assert.ok(left.filter((x) => x.pair).every((x) => left.filter((y) => y.pair === x.pair).length === 2));
  // Saved data from before: a profile that asks for pairs and a plan without the marks gains them on load.
  const bare = JSON.parse(JSON.stringify(st));
  for (const d of bare.plan.days) for (const x of d.exercises) delete x.pair;
  assert.ok(paired(hydrate(bare).plan) > 0);
  store.set({ profile: { ...store.getState().profile, pairs: false } });
  assert.equal(paired(store.getState().plan), 0, 'and off again');

  // The built-in reader, and what a model sends back.
  assert.equal(parseProfile('can you superset my exercises to save time').patch.pairs, true);
  assert.equal(parseProfile('pair the exercises please').patch.pairs, true);
  assert.equal(parseProfile('no supersets, one exercise at a time').patch.pairs, false);
  assert.equal(parseProfile('three times a week').patch.pairs, undefined);
  assert.equal(mergeAiProfile(emptyProfile(), { pair_exercises: true }, emptyEquipment()).pairs, true);
  assert.equal(mergeAiProfile({ ...emptyProfile(), pairs: true }, { pair_exercises: null }, emptyEquipment()).pairs, true, 'left alone when the model says nothing');
  assert.equal(mergeAiProfile({ ...emptyProfile(), limitations: 'Sore left knee' }, { limitations: '', preferences: '' }, emptyEquipment()).limitations, 'Sore left knee', 'an empty text from the model keeps what is on record');

  // The model: the rules, the switch, and the pairs of the plan and of a workout.
  assert.match(SYSTEM_PROMPT, /\[PAR-1\]/); assert.match(SYSTEM_PROMPT, /\[PAR-2\]/); assert.match(SYSTEM_PROMPT, /pair_exercises/);
  assert.ok('pair_exercises' in OUTPUT_SCHEMA.properties.profile.anyOf[0].properties);
  store.set({ profile: { ...store.getState().profile, pairs: true } });
  st = store.getState();
  const req = JSON.parse(interviewRequest({ profile: st.profile, equipment: st.equipment, plan: st.plan, chat: [], message: 'hi' }));
  assert.equal(req.profile_so_far.pair_exercises, true);
  const dayWithPair = st.plan.days.find((d) => units(d.exercises).some((u) => u.length === 2));
  const sent = req.current_plan.sessions.find((x) => x.session_id === dayWithPair.id).exercises;
  const withMate = sent.find((x) => x.paired_with);
  assert.ok(withMate && sent.some((x) => x.exercise_key === withMate.paired_with && x.paired_with === withMate.exercise_key) && withMate.rest_seconds_in_the_pair >= 30);
  const s = train(dayWithPair.id);
  const after = JSON.parse(sessionRequest({ mode: 'after_session', profile: st.profile, equipment: st.equipment, plan: st.plan, session: s, past: [] }));
  assert.ok(after.session.exercises.some((x) => x.done_in_turns_with), 'a workout says which exercises were done in turns');
  assert.ok(s.exercises.some((x) => x.pair) && s.exercises.every((x) => x.sets.every((y) => y.status === 'done')), 'and a paired workout runs to the end');
});

test('review after a workout: one the model never answered gets the rule-based update, and waits for a connection only when a model is there', () => {
  freshApp();
  // A workout whose review was cut off while the model was thinking: the page was closed.
  let s = startTraining('d1');
  let t = s.startedAt;
  while (s.status === 'active') {
    if (S.needsWeight(s)) s = S.setStartingWeight(s, 20, 2, t);
    s = S.finishSet(S.beginSet(s, t += 1000), t += 1000);
    if (s.phase === 'optional') s = S.endSession(s, t);
  }
  store.putSession(s);
  store.set({ plan: completeDay(store.getState().plan, 'd1') });
  const reps0 = store.getState().plan.days[0].exercises[0].reps;
  const u = store.addUpdate({ mode: 'post_session', source: 'claude', sessionId: s.id, message: '', changes: [], checking: 'claude', pending: false });
  assert.ok(reviewRunning(), 'shown as thinking');
  assert.equal(store.getState().plan.days[0].exercises[0].reps, reps0, 'nothing changes while the model thinks');
  retryPending(); // on the next start, with no model connected any more
  const got = store.getState().proposals.find((p) => p.id === u.id);
  assert.equal(got.source, 'rules'); assert.ok(!got.checking && !got.pending && !reviewRunning());
  assert.match(got.message, /^All \d+ sets done/);
  assert.ok(got.changes.length > 0 && got.changes.every((c) => c.status === 'applied'));
  assert.equal(store.getState().plan.days[0].exercises[0].reps, reps0 + 1, 'the plan is not left without its update');
  assert.equal(reviewSession(s.id).id, u.id, 'and it is not doubled');
  askAgain(u.id); // nobody to ask: it settles again as it was
  const again = store.getState().proposals.find((p) => p.id === u.id);
  assert.ok(!again.pending && !again.checking && again.changes.length === got.changes.length);
  // Weights set by hand before a workout land in the plan, so the walk-through leaves nothing to ask.
  const blank = store.getState().plan.days[1].exercises.find((x) => x.loadType !== 'bodyweight' && !x.load);
  setWeight(blank.exerciseId, blank.loadType, 30, 1.25);
  const filled = store.getState().plan.days[1].exercises.find((x) => x.exerciseId === blank.exerciseId);
  assert.deepEqual(filled.load, { value: 30, step: 1.25 });
});

// ---------------------------------------------------------------- the coach and the workouts on record

const yesterdayEvening = () => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(18, 0, 0, 0); return d.getTime(); };
const SET_UP = { ...emptyProfile(), goal: 'strength', months: 12, daysPerWeek: 3, minutes: 50, askedExtras: true };
/** An app whose plan was built a day ago, as in real use: a rebuild then gets an id of its own. */
const settledApp = () => freshApp({ profile: SET_UP, plan: generatePlan(SET_UP, emptyEquipment(), W0, Date.now() - 864e5) });

test('the coach is told where the training stands: the chat and a new plan both get the workouts on record', () => {
  settledApp();
  const s = train('d1', () => null, yesterdayEvening());
  const st = store.getState();
  const now = Date.now();
  const a = JSON.parse(interviewRequest({ profile: st.profile, equipment: st.equipment, plan: st.plan, chat: [{ role: 'user', text: 'hi' }], message: 'What did I train last?', sessions: st.sessions, weights: st.weights, now }));
  assert.equal(a.workouts_on_record, 1); assert.equal(a.recent_workouts[0].title, 'Upper body A'); assert.equal(a.recent_workouts[0].days_ago, 1);
  const bench = a.recent_workouts[0].exercises.find((x) => x.exercise_id === 'db_bench_press');
  const done = s.exercises.find((x) => x.exerciseId === 'db_bench_press').sets;
  assert.deepEqual(bench.reps, done.map((x) => x.actual.reps)); assert.deepEqual(bench.load, done.map((x) => x.actual.load));
  assert.equal(bench.skipped_sets, 0); assert.equal(bench.planned, `${done.length} x ${done[0].planned.reps}`);
  assert.ok(a.hours_since_muscle_group_was_trained.Chest >= 6 && a.workouts_in_last_7_days === 1);
  assert.equal(a.today.date, new Date(now).toISOString().slice(0, 10));
  assert.deepEqual(a.current_plan.list.done, ['d1']);
  assert.equal(a.next_session.session_id, 'd2'); assert.equal(a.next_session.title, 'Lower body A'); assert.ok(a.next_session.due_in_days >= 0);
  assert.equal(a.known_loads.db_bench_press, st.weights.db_bench_press.value);
  assert.equal(a.user_message, 'What did I train last?');
  // A rebuild: the plan it replaces, the records and the words that asked for it all go along.
  const b = JSON.parse(newPlanRequest({ profile: st.profile, equipment: st.equipment, weights: st.weights, plan: st.plan, sessions: st.sessions, chat: [{ role: 'user', text: 'Please regenerate my plan' }, { role: 'coach', kind: 'notice', text: 'a notice' }], now }));
  assert.equal(b.mode, 'new_plan'); assert.equal(b.recent_workouts[0].title, 'Upper body A'); assert.ok(b.recent_workouts[0].exercises.length > 2);
  assert.deepEqual(b.plan_being_replaced.list.done, ['d1']);
  // Where the cycle stands is said outright: what was trained last, what follows it, what has waited longest.
  const w = b.where_the_cycle_stands;
  assert.equal(w.last_workout.title, 'Upper body A'); assert.equal(w.last_workout.days_ago, 1); assert.ok(w.last_workout.trained.includes('Chest'));
  assert.equal(w.next_in_the_cycle.title, 'Lower body A'); assert.ok(w.next_in_the_cycle.trains.includes('Quads'));
  assert.ok(w.muscle_groups_rested_longest_first.indexOf('Quads') < w.muscle_groups_rested_longest_first.indexOf('Chest'));
  assert.deepEqual(w.workouts_newest_first, [{ title: 'Upper body A', days_ago: 1 }]);
  assert.deepEqual(b.conversation, [{ from: 'user', text: 'Please regenerate my plan' }]);
  // A first plan has nothing to carry on from, and the request shows that plainly.
  const c = JSON.parse(newPlanRequest({ profile: st.profile, equipment: st.equipment, weights: {} }));
  assert.equal(c.plan_being_replaced, null); assert.deepEqual(c.recent_workouts, []); assert.equal(c.workouts_on_record, 0); assert.equal(c.where_the_cycle_stands, null);
  assert.ok(/Start the plan where the cycle stands/.test(SYSTEM_PROMPT) && /never swap one for variety alone/.test(SYSTEM_PROMPT));
  assert.ok(/carry on from the records/.test(SYSTEM_PROMPT) && /set rebuild_plan to true/.test(SYSTEM_PROMPT) && /never say you cannot see the history/.test(SYSTEM_PROMPT));
  assert.equal(OUTPUT_SCHEMA.properties.rebuild_plan.type, 'boolean');
  assert.equal(tidy({ rebuild_plan: true }).rebuild_plan, true); assert.equal(tidy({ rebuild_plan: 'yes' }).rebuild_plan, false);
});

test('a new plan carries on after the last workout instead of starting over', () => {
  settledApp();
  const s = train('d1', () => null, yesterdayEvening()); // Upper body A
  const st = store.getState();
  const fresh = generatePlan(st.profile, st.equipment, st.weights);
  const ids = (p) => queueState(p).queue.map((d) => d.id);
  assert.deepEqual(ids(fresh), ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'], 'built from nothing, it starts at the top');
  assert.deepEqual(ids(continueFrom(fresh, st.sessions)), ['d2', 'd3', 'd4', 'd5', 'd6', 'd1'], 'the session just trained goes to the back');
  assert.equal(continueFrom(fresh, []), fresh, 'no workouts: nothing to carry on from');
  assert.equal(continueFrom(fresh, st.sessions, Date.now() + 11 * 864e5), fresh, 'after a long break it starts from the top');
  // One set is not a workout of that kind.
  const tiny = { ...s, exercises: s.exercises.map((ex, i) => ({ ...ex, sets: ex.sets.map((x, j) => (i === 0 && j === 0 ? x : { ...x, status: 'skipped', actual: null })) })) };
  assert.equal(continueFrom(fresh, [tiny]), fresh);
  // A plan cut differently: after an upper-body workout, pressing and pulling both repeat it, so legs go first.
  const part = (id, patterns) => ({ ...fresh.days[0], id, exercises: fresh.days[0].exercises.filter((x) => patterns.includes(x.pattern)) });
  const ppl = { ...fresh, days: [part('p1', ['push_h', 'push_v']), part('p2', ['pull_h', 'pull_v']), fresh.days[1]], queue: undefined };
  assert.ok(ppl.days[0].exercises.length > 0 && ppl.days[1].exercises.length > 0);
  assert.deepEqual(ids(continueFrom(ppl, st.sessions)), ['d2', 'p1', 'p2']);
  // A plan whose order was chosen with the history in view is left alone, unless it opens with the repeat.
  const lowerFirst = { ...fresh, days: [fresh.days[1], fresh.days[0], ...fresh.days.slice(2)], queue: undefined };
  assert.equal(continueFrom(lowerFirst, st.sessions, Date.now(), { gentle: true }), lowerFirst);
  assert.equal(ids(continueFrom(fresh, st.sessions, Date.now(), { gentle: true }))[0], 'd2');
  // The second upper-body session of the cycle is told apart from the first by its exercises.
  settledApp();
  const s4 = train('d4', () => null, yesterdayEvening());
  assert.equal(s4.title, 'Upper body B');
  assert.equal(ids(continueFrom(fresh, [s4]))[0], 'd5');
});

test('rebuild: the new plan starts after the last workout, keeps reps and weights, says what is next, and can be put back', async () => {
  settledApp();
  train('d1', () => null, yesterdayEvening());
  let st = store.getState();
  const old = st.plan;
  const reps = benchIn(old)[0].reps; // already one up from the workout
  await userSays('Please regenerate my plan'); // said in words, it is built at once: no button to press
  st = store.getState();
  assert.equal(st.chat.slice(-2)[0].text, 'I am rebuilding your plan with that.');
  assert.notEqual(st.plan.id, old.id); assert.equal(st.plan.version, (old.version || 1) + 1);
  assert.equal(queueState(st.plan).queue[0].id, 'd2', 'not the session trained yesterday');
  assert.ok(benchIn(st.plan).length > 0 && benchIn(st.plan).every((x) => x.reps === reps), 'the reps reached are kept');
  assert.equal(benchIn(st.plan)[0].load.value, benchIn(old)[0].load.value, 'and the weights');
  const msg = st.chat.slice(-1)[0];
  assert.equal(msg.kind, 'plan'); assert.equal(msg.replaced, true);
  assert.match(msg.text, /It carries on from your last workout \(Upper body A, yesterday\): Lower body A is next\./);
  assert.match(st.plan.lastUpdate.text, /Lower body A is next/); assert.equal(st.plan.lastUpdate.by, 'rules');
  assert.equal(st.planBefore.plan.id, old.id); assert.ok(canRestorePlan());
  assert.deepEqual(st.proposals.map((p) => p.mode), ['post_session'], 'only the review of the last workout stays, as a record');
  assert.equal(hydrate(JSON.parse(JSON.stringify(st))).planBefore.plan.id, old.id, 'the copy survives a reload');
  assert.ok(restorePlan());
  st = store.getState();
  assert.equal(st.plan.id, old.id); assert.equal(st.planBefore, null); assert.ok(st.proposals.length > 0, 'its list of changes is back too');
  assert.ok(!canRestorePlan() && !restorePlan());
  // Once a workout is done on the new plan there is no way back, and the copy is dropped.
  await buildPlan();
  assert.ok(canRestorePlan());
  train(queueState(store.getState().plan).queue[0].id);
  assert.ok(!canRestorePlan()); assert.equal(store.getState().planBefore, null);
  // A first plan is not a rebuild: nothing to put back, and the usual first message.
  store.replaceState({ ...emptyState(), profile: SET_UP, equipment: emptyEquipment() });
  await buildPlan();
  st = store.getState();
  assert.equal(st.planBefore, null); assert.ok(!st.chat.slice(-1)[0].replaced); assert.match(st.chat.slice(-1)[0].text, /^Here is my proposal: the next 6 sessions/);
  assert.equal(st.plan.lastUpdate, undefined);
});

const eveningAgo = (days) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(18, 0, 0, 0); return d.getTime(); };

test('where the cycle stands is read from all the recent workouts, not only the last one', () => {
  settledApp();
  const a = train('d1', () => null, eveningAgo(3)); // Upper body A
  const b = train('d2', () => null, eveningAgo(1)); // Lower body A
  const st = store.getState();
  const fresh = generatePlan(st.profile, st.equipment, st.weights);
  const title = (i) => fresh.days[i]?.title;
  // Upper A and lower A are done, in that order: the cycle goes on with the full-body session, not back to the top.
  assert.equal(title(cycleNext(fresh, [a, b])), 'Full body A');
  assert.equal(queueState(continueFrom(fresh, [a, b])).queue[0].title, 'Full body A');
  // A model that opens with upper A again: its muscles have waited longest, so its order may stand...
  assert.equal(continueFrom(fresh, [a, b], Date.now(), { gentle: true }), fresh);
  // ...but not when it opens with the session trained last.
  const lowerFirst = { ...fresh, days: [fresh.days[1], fresh.days[0], ...fresh.days.slice(2)], queue: undefined };
  assert.notEqual(queueState(continueFrom(lowerFirst, [a, b], Date.now(), { gentle: true })).queue[0].title, 'Lower body A');
  // A few test sets today do not hide yesterday's real workout.
  const tiny = { ...a, id: 'tiny', startedAt: Date.now() - 3600e3, exercises: a.exercises.map((ex, i) => ({ ...ex, sets: ex.sets.map((x, j) => (i === 0 && j === 0 ? x : { ...x, status: 'skipped', actual: null })) })) };
  const upperYesterday = { ...a, startedAt: eveningAgo(1) };
  assert.equal(title(cycleNext(fresh, [upperYesterday, tiny])), 'Lower body A');
  // Half a session still counts as that session trained.
  const half = { ...upperYesterday, exercises: upperYesterday.exercises.map((ex, i) => (i < 2 ? ex : { ...ex, sets: ex.sets.map((x) => ({ ...x, status: 'skipped', actual: null })) })) };
  assert.equal(title(cycleNext(fresh, [half])), 'Lower body A');
  assert.equal(cycleNext(fresh, []), -1); assert.equal(cycleNext(fresh, [a], Date.now() + 20 * 864e5), -1);
});

test('weights: what the records show is never lost, on load or in a new plan, and a truly new exercise is named', async () => {
  settledApp();
  const s = train('d1', () => null, eveningAgo(1));
  let st = store.getState();
  const lifted = s.exercises.filter((x) => x.loadType !== 'bodyweight').map((x) => x.exerciseId);
  assert.ok(lifted.length >= 3);
  // Saved data whose list of weights has holes, and whose plan lost them: loading puts both right from the workouts.
  const holed = JSON.parse(JSON.stringify(st));
  holed.weights = {};
  for (const d of holed.plan.days) for (const ex of d.exercises) if (ex.loadType !== 'bodyweight') ex.load = null;
  const back = hydrate(holed);
  assert.ok(lifted.every((id) => back.weights[id].value === 20 && back.weights[id].by === 'records'), JSON.stringify(back.weights));
  assert.ok(back.plan.days[0].exercises.filter((x) => lifted.includes(x.exerciseId)).every((x) => x.load.value === 20));
  // The saved list wins over the records, and the plan over old workouts.
  const k = knownWeights({ [lifted[0]]: { value: 30, step: 2 } }, [s], { days: [{ exercises: [{ exerciseId: lifted[1], loadType: 'dumbbell', load: { value: 24, step: 2 } }] }] });
  assert.equal(k[lifted[0]].value, 30); assert.equal(k[lifted[1]].value, 24); assert.equal(k[lifted[2]].value, 20);
  assert.equal(fillLoads(st.plan, st.weights), st.plan, 'nothing missing, nothing touched');
  // A rebuild from data with holes still comes back with every weight the workouts show.
  store.replaceState(holed);
  await buildPlan();
  st = store.getState();
  const entries = st.plan.days.flatMap((d) => d.exercises);
  assert.ok(entries.filter((x) => lifted.includes(x.exerciseId)).every((x) => x.load?.value === 20), 'weights from the workouts are in the new plan');
  const blank = [...new Set(entries.filter((x) => !x.load && x.loadType !== 'bodyweight').map((x) => x.name))];
  assert.ok(blank.length > 0, 'exercises never done have no weight');
  const said = st.chat.slice(-1)[0].text;
  assert.match(said, /new to you, so (it has|they have) no weight yet: /);
  for (const name of blank) assert.ok(said.includes(name), name);
  assert.ok(/never swap one for variety alone/.test(SYSTEM_PROMPT) && /so its weight in known_loads carries over/.test(SYSTEM_PROMPT));
});

test('coach screen: only the conversation in progress shows, back to the last long pause', () => {
  const t = Date.now();
  const msg = (minAgo) => ({ at: t - minAgo * 60000, text: 'x' });
  assert.equal(recentCount([]), 0);
  assert.equal(recentCount([msg(1)]), 1);
  assert.equal(recentCount(Array.from({ length: 30 }, (_, i) => msg(30 - i))), 4, 'four at most');
  assert.equal(recentCount([msg(600), msg(599), msg(3), msg(2), msg(1)]), 3, 'yesterday stays out');
  assert.equal(recentCount([msg(600), msg(599), msg(1)]), 2, 'a lone new message keeps the one before it in view');
});

test('progress of an exercise: every time reps were added or the weight went up, newest first, and nothing else', () => {
  // What the plan asked for on each day (reps, load), with one set done each time.
  const workout = (id, daysAgo, reps, load, status = 'done') => ({
    id, status, startedAt: eveningAgo(daysAgo),
    exercises: [{ exerciseId: 'db_bench_press', loadType: 'dumbbell', sets: [{ status: 'done', planned: { reps, load }, actual: { reps, load: load ?? 18 } }, { status: 'skipped', planned: { reps, load }, actual: null }] },
      { exerciseId: 'db_row', loadType: 'dumbbell', sets: [{ status: 'done', planned: { reps: 10, load: 24 }, actual: { reps: 10, load: 24 } }] }],
  });
  const all = [
    workout('a', 15, 8, null), // the first time: no weight in the plan yet, 18 kg chosen on the day
    workout('b', 12, 8, 18),
    workout('c', 9, 9, 18),
    workout('d', 6, 10, 18),
    workout('e', 3, 8, 20), // more weight, and the reps start again lower
    workout('f', 1, 8, 20), // nothing moved
    workout('now', 0, 9, 20, 'active'),
    { id: 'run', kind: 'activity', status: 'done', startedAt: eveningAgo(2) },
  ];
  const steps = progressSteps(all, 'db_bench_press', { reps: 9, load: 20 });
  assert.deepEqual(steps.map((s) => [new Date(s.at).getDate() === new Date(eveningAgo(1)).getDate(), stepText(s, 'dumbbell'), stepLine(s, 'dumbbell')]), [
    [true, '+1 rep', '8 → 9 reps'], // earned in the last workout, already in the plan
    [false, '+2 kg', '18 → 20 kg, reps 10 → 8'],
    [false, '+1 rep', '9 → 10 reps'],
    [false, '+1 rep', '8 → 9 reps'],
  ], 'four steps: the first day and the day nothing moved are not steps');
  assert.equal(steps[1].at, eveningAgo(6), 'a step is dated by the workout that earned it');
  // Without the target as it stands, only steps between workouts show; the workout in progress is left out by its id.
  assert.equal(progressSteps(all, 'db_bench_press').length, 3);
  assert.equal(progressSteps([...all, { ...workout('g', 0.5, 9, 20), startedAt: Date.now() - 3600e3 }], 'db_bench_press', { reps: 9, load: 20 }, { skip: 'g' }).length, 4);
  // A step back is a step too, and other units read right.
  const back = progressSteps([workout('x', 5, 10, 22), workout('y', 2, 10, 20)], 'db_bench_press', { reps: 10, load: 20 });
  assert.equal(stepText(back[0], 'dumbbell'), '−2 kg'); assert.equal(stepLine(back[0], 'dumbbell'), '22 → 20 kg');
  assert.equal(stepText({ load: { by: 5, from: 40, to: 45 } }, 'machine'), '+5'); assert.equal(stepLine({ load: { by: 5, from: 40, to: 45 } }, 'machine'), '40 → 45');
  assert.equal(stepLine({ load: { by: 2.5, from: 0, to: 2.5 } }, 'bodyweight'), '0 → 2.5 kg added'); assert.equal(stepText({ reps: { by: -2, from: 10, to: 8 } }), '−2 reps');
  assert.deepEqual(progressSteps(all, 'db_row', { reps: 10, load: 24 }), [], 'an exercise that has not moved shows nothing');
  assert.deepEqual(progressSteps(all, 'never_done', { reps: 8, load: 10 }), []); assert.deepEqual(progressSteps(null, 'x'), []);
});

test('supersets: the coach reads the wish from plain words and is told to build plans for them', () => {
  for (const t of ['I like supersets', 'I like to alternate exercises', 'alternating mode please', 'superset what you can', 'I do not like sitting around between sets', 'I hate waiting around', 'pair exercises to save time'])
    assert.equal(parseProfile(t).patch.pairs, true, t);
  assert.equal(parseProfile('no supersets please').patch.pairs, false);
  for (const t of ['my knee hurts, I cannot stand lunges', 'I rest 2 minutes between sets', 'three times a week']) assert.equal(parseProfile(t).patch.pairs, undefined, t);
  assert.ok(/superset mode \(rules PAR-1, PAR-2 and PAR-3\)/.test(SYSTEM_PROMPT) && /build the plan for it/.test(SYSTEM_PROMPT) && /not push-only and pull-only days/.test(SYSTEM_PROMPT));
  assert.ok(/The plan must still make sense as training/.test(SYSTEM_PROMPT) && /do not like waiting around between sets/.test(SYSTEM_PROMPT));
  const made = generatePlan({ ...SET_UP, pairs: true }, emptyEquipment(), W0);
  assert.equal(made.forPairs, true); assert.ok(!generatePlan(SET_UP, emptyEquipment(), W0).forPairs);
});

test('the chat alone updates the plan: a change to what it is built on rebuilds it at once, and the old plan is kept', async () => {
  settledApp();
  train('d1', () => null, eveningAgo(1));
  const old = store.getState().plan;
  await userSays('Make it four days a week');
  let st = store.getState();
  assert.equal(st.profile.daysPerWeek, 4); assert.notEqual(st.plan.id, old.id); assert.equal(st.plan.perWeek, 4);
  assert.equal(st.planBefore.plan.id, old.id); assert.ok(canRestorePlan());
  assert.ok(!st.chat.some((m) => m.kind === 'assumptions'), 'no summary card and no button on the way');
  assert.match(st.chat.slice(-2)[0].text, /4 days a week\. I am rebuilding your plan with that\./);
  assert.equal(st.chat.slice(-1)[0].kind, 'plan');
  // Supersets, said in words.
  const before = st.plan.id;
  await userSays('I hate sitting around between sets');
  st = store.getState();
  assert.equal(st.profile.pairs, true); assert.notEqual(st.plan.id, before); assert.equal(st.plan.forPairs, true);
  assert.ok(st.plan.days.every((d) => d.exercises.some((x) => x.pair)));
  // Something that does not shape the plan leaves it alone, and so does small talk.
  const kept = st.plan.id;
  await userSays('thanks, that looks good');
  assert.equal(store.getState().plan.id, kept);
  // The very first plan still waits for a tap on the summary of what it is built on.
  store.replaceState({ ...emptyState(), profile: { ...SET_UP, askedExtras: true }, equipment: emptyEquipment() });
  await userSays('I can do 45 minutes');
  st = store.getState();
  assert.equal(st.plan, null); assert.equal(st.chat.slice(-1)[0].kind, 'assumptions');
});

test('a model decides the training: its week, its supersets and a small overrun stand; the settings are preferences', () => {
  const eq = emptyEquipment();
  const profile = { ...SET_UP, pairs: true }; // the setting says three sessions a week, 50 minutes
  const ex = (id, role, next = false, sets = 3) => ({ exercise_id: id, role, sets, rep_low: 8, rep_high: 10, rest_seconds: 90, superset_with_next: next });
  const day = (title, rest, list) => ({ week: 1, title, rest_days_after: rest, exercises: list, optional_exercises: [] });
  const raw = { notes: [], days: [
    day('Upper', 0, [ex('db_bench_press', 'main', true), ex('db_row', 'main'), ex('db_shoulder_press', 'secondary'), ex('pull_up', 'secondary', true), ex('db_curl', 'accessory'), ex('db_lateral_raise', 'accessory', true)]),
    day('Lower', 1, [ex('goblet_squat', 'main', true), ex('db_rdl', 'main'), ex('db_calf_raise', 'accessory')]),
    day('Upper again', 0, [ex('incline_db_press', 'main'), ex('chin_up', 'main')]),
    day('Lower again', 2, [ex('db_reverse_lunge', 'main'), ex('db_calf_raise', 'accessory')]),
  ] };
  const { plan } = normalizePlan(raw, profile, eq, {});
  assert.equal(plan.perWeek, 4, 'four sessions in seven days, by its own rest days, although the setting says three');
  const d1 = plan.days[0].exercises;
  assert.ok(d1[0].pair && d1[0].pair === d1[1].pair, 'the superset the model marked');
  assert.ok(!d1[2].pair, 'the rule would pair these two; the model did not, so they stay apart');
  assert.ok(d1[3].pair && d1[3].pair === d1[4].pair, 'a pair the model chose, whatever the rule thinks of it');
  assert.ok(!d1[5].pair, 'the last exercise has no next');
  const d2 = plan.days[1].exercises;
  assert.ok(d2[0].pair && d2[0].pair === d2[1].pair, 'the model may even superset a squat: its call');
  // The user's switch still rules: off means no supersets, on brings the model's choice back.
  const off = fillPairs(plan, { pairs: false });
  assert.ok(off.days.every((d) => d.exercises.every((x) => !x.pair)));
  const on = fillPairs(off, { pairs: true });
  assert.deepEqual(on.days[0].exercises.map((x) => !!x.pair), [true, true, false, true, true, false]);
  // Time: a session a little over the preferred minutes stands, one far over is cut back.
  const long = (n) => ({ ...plan, minutes: 50, days: [{ ...plan.days[0], exercises: Array.from({ length: n }, (_, i) => ({ ...d1[2], key: `k${i}`, tier: i < 2 ? 'main' : 'accessory', sets: 3, chosen: null })) }] });
  const mins = (p) => dayMinutes(p.days[0].exercises);
  const sizes = [4, 5, 6, 7, 8].map((n) => [n, mins(long(n))]);
  const near = sizes.find(([, m]) => m > 50 && m <= 55); const far = sizes.find(([, m]) => m > 56);
  assert.ok(near && far, JSON.stringify(sizes));
  assert.equal(fitPlan(long(near[0]), {}, { slack: 0.1 }).days[0].exercises.length, near[0], 'a few minutes over is the model\'s call');
  assert.ok(mins(fitPlan(long(far[0]), {}, { slack: 0.1 })) <= 50, 'a clear overrun is cut back to the minutes');
  assert.ok(mins(fitPlan(long(near[0]), {})) <= 50, 'a rule-built plan keeps to the minutes exactly');
  assert.ok(/They are the user's preferences, and you are the coach: you decide what the training is/.test(SYSTEM_PROMPT) && /You choose the supersets yourself/.test(SYSTEM_PROMPT) && /no button for the user to press/.test(SYSTEM_PROMPT));
  assert.equal(OUTPUT_SCHEMA.properties.plan.anyOf[0].properties.days.items.properties.exercises.items.properties.superset_with_next.type, 'boolean');
});

// ---------------------------------------------------------------- nothing a workout earned is lost

import { catchUp, earnedTarget, applyPlanChange as applyChange, undoPlanChange as undoChangeTo, fromAiChanges as readChanges, describeChange as sayChange } from '../js/domain/progression.js';
import { handEntry } from '../js/domain/planner.js';
import { levelWithRecords } from '../js/ai/coach.js';
import { MOVES, BODY, moveFor, frameAt, motion } from '../js/domain/moves.js';
import { substitutesFor, PATTERNS } from '../js/domain/catalog.js';

test('catch-up: a plan that missed what a workout earned takes that step, once, and leaves settled things alone', () => {
  settledApp();
  const s = train('d1', () => null, yesterdayEvening());
  let st = store.getState();
  assert.ok(st.sessions.find((x) => x.id === s.id).settled, 'a review that reached the plan settles the workout');
  const reps = benchIn(st.plan)[0].reps; // one up from the workout
  // The step is lost, as a rebuild used to lose it: reps back at the bottom, and no review on record for the workout.
  const lost = JSON.parse(JSON.stringify(st.plan));
  for (const d of lost.days) for (const ex of d.exercises) ex.reps = ex.repLo;
  const open = st.sessions.map((x) => ({ ...x, settled: false }));
  const res = catchUp(lost, open, st.weights);
  assert.equal(benchIn(res.plan)[0].reps, reps); assert.ok(benchIn(res.plan).every((x) => x.reps === reps), 'wherever the exercise is in the plan');
  assert.ok(res.moved.some((m) => m.exerciseId === 'db_bench_press' && m.text === `Dumbbell bench press ${reps} reps`));
  assert.deepEqual(res.seen, [s.id]);
  assert.equal(benchIn(lost)[0].reps, benchIn(lost)[0].repLo, 'the plan handed in is not changed');
  assert.equal(catchUp(lost, st.sessions, st.weights).moved.length, 0, 'a workout that has been through its review is not worked in again');
  const level = hydrate(JSON.parse(JSON.stringify(st))); // as the app loads it: weights chosen in the workout are in the plan
  assert.equal(catchUp(level.plan, open, level.weights).moved.length, 0, 'a plan that is level stays as it is');
  assert.equal(catchUp(res.plan, open, res.weights).moved.length, 0, 'and the step is taken once');
  // A weight set after the workout, by a review or by hand, means the matter is settled.
  const later = { ...st.weights, db_bench_press: { ...st.weights.db_bench_press, value: st.weights.db_bench_press.value + 2, at: Date.now() } };
  assert.ok(!catchUp(lost, open, later).moved.some((m) => m.exerciseId === 'db_bench_press'));
  // An exercise that is new to a plan picks up where its own last workout left it, review or not.
  assert.ok(catchUp(lost, st.sessions, st.weights, { fresh: new Set(['db_bench_press']) }).moved.some((m) => m.exerciseId === 'db_bench_press'));
  // A lighter comeback workout says nothing.
  assert.equal(catchUp(lost, open.map((x) => ({ ...x, easePct: 10 })), st.weights).moved.length, 0);
});

test('catch-up: the top of the range earns more weight, and what the workout shows is read by the same rules as a review', () => {
  settledApp();
  const p0 = store.getState().plan;
  const b0 = benchIn(p0)[0];
  const s = train('d1', (ex) => ex.repHi, yesterdayEvening(), { review: false }); // done, but its review never reached the plan
  let st = store.getState();
  assert.deepEqual(earnedTarget(s.exercises.find((x) => x.exerciseId === 'db_bench_press')), { reps: b0.repLo, load: b0.load.value + b0.load.step });
  const res = catchUp(st.plan, st.sessions, st.weights);
  const b1 = benchIn(res.plan)[0];
  assert.equal(b1.load.value, b0.load.value + b0.load.step); assert.equal(b1.reps, b1.repLo);
  assert.equal(res.weights.db_bench_press.value, b1.load.value, 'the weight on record follows');
  assert.match(res.moved.find((m) => m.exerciseId === 'db_bench_press').text, /^Dumbbell bench press 22 kg, \d+ reps$/);
  // A set short of the target earns nothing; a set added by hand is not held against the plan.
  const ex = JSON.parse(JSON.stringify(s.exercises.find((x) => x.exerciseId === 'db_bench_press')));
  const planned = ex.sets[0].planned.reps;
  for (const set of ex.sets) set.actual.reps = planned;
  assert.equal(earnedTarget(ex).reps, planned + 1);
  ex.sets.push({ planned: { reps: planned, load: 20 }, target: { reps: planned, load: 20 }, actual: { reps: planned - 3, load: 20, rir: null }, status: 'done', extra: true });
  assert.equal(earnedTarget(ex).reps, planned + 1, 'a short extra set changes nothing');
  ex.sets[0].actual.reps = planned - 1;
  assert.deepEqual(earnedTarget(ex), { reps: planned, load: 20 }, 'short on a planned set: hold');
  // When the app starts, the plan is brought level, and says so.
  levelWithRecords();
  st = store.getState();
  assert.equal(benchIn(st.plan)[0].load.value, 22); assert.equal(st.plan.lastUpdate.by, 'rules');
  assert.match(st.plan.lastUpdate.text, /^Caught up with your last workouts: /);
  assert.ok(st.sessions.every((x) => x.settled));
  const v = st.plan.version;
  levelWithRecords();
  assert.equal(store.getState().plan.version, v, 'nothing to do the second time');
});

test('a rebuild takes in a workout whose review never arrived, says so, and does not count it twice', async () => {
  settledApp();
  const p0 = store.getState().plan;
  train('d1', () => null, yesterdayEvening(), { review: false });
  await buildPlan();
  let st = store.getState();
  assert.equal(benchIn(st.plan)[0].reps, benchIn(p0)[0].reps + 1);
  assert.match(st.chat.slice(-1)[0].text, /targets? takes? the step your last workouts earned: /);
  assert.match(st.plan.lastUpdate.text, /Dumbbell bench press \d+ reps/);
  assert.ok(st.sessions.every((x) => x.settled));
  await buildPlan();
  st = store.getState();
  assert.equal(benchIn(st.plan)[0].reps, benchIn(p0)[0].reps + 1, 'the second rebuild keeps it, and adds nothing');
  assert.doesNotMatch(st.chat.slice(-1)[0].text, /step your last workouts earned/);
  // The workout was done on a plan that is gone: it gets a plain summary, and no second review against the new plan.
  const u = reviewSession(st.sessions[0].id);
  assert.equal(u.source, 'rules'); assert.deepEqual(u.changes, []); assert.match(u.message, /The plan was rebuilt after this workout, and its results are in the new plan\./);
});

// ---------------------------------------------------------------- added by hand, and a busy machine

test('workout: a set or an exercise added by hand is extra work, on record but never held against the plan', () => {
  settledApp();
  const st = store.getState();
  let s = S.startSession(st.plan, 'd1', 1000);
  let t = 1000;
  const doSet = (reps) => { if (S.needsWeight(s)) s = S.setStartingWeight(s, 20, 2, t); s = S.beginSet(s, t += 1000); if (reps != null) s = S.editDraft(s, { reps }); s = S.finishSet(s, t += 1000); };
  const n0 = s.exercises[0].sets.length;
  doSet();
  s = S.addSet(s, 0, t += 10);
  const extra = s.exercises[0].sets[n0];
  assert.ok(extra.extra); assert.equal(extra.status, 'pending'); assert.equal(extra.target.load, s.exercises[0].sets[0].actual.load); assert.equal(extra.target.reps, s.exercises[0].sets[0].target.reps);
  assert.equal(S.counts(s).total, S.counts(S.startSession(st.plan, 'd1', 1000)).total + 1);
  // An exercise from the catalog joins the end. In the plan elsewhere, it is done as the plan has it.
  const crunch = allExercises(st.equipment).find((x) => x.id === 'crunch');
  const entry = handEntry(crunch, { plan: st.plan, profile: st.profile, equipment: st.equipment, weights: st.weights });
  assert.ok(entry.sets >= 1 && entry.sets <= 3 && entry.reps === entry.repLo && entry.load.value === 0);
  const inPlan = st.plan.days[1].exercises[0];
  const same = handEntry(allExercises(st.equipment).find((x) => x.id === inPlan.exerciseId), { plan: st.plan, profile: st.profile, equipment: st.equipment, weights: st.weights });
  assert.deepEqual([same.sets, same.reps, same.repLo, same.repHi, same.restSec], [inPlan.sets, inPlan.reps, inPlan.repLo, inPlan.repHi, inPlan.restSec]);
  const before = s.exercises.length;
  s = S.addExercise(s, entry, t += 10);
  const added = s.exercises[before];
  assert.ok(added.added && added.exerciseId === 'crunch' && added.sets.length === entry.sets && !added.pair && !added.optional);
  assert.equal(S.addExercise(s, entry, t), s, 'not twice while it still has sets to do');
  assert.match(S.readLog(s).map((l) => l.text).join('\n'), /one more set added by hand[\s\S]*Crunch added by hand/);
  // Ended now, what was added and not done leaves no trace.
  const cut = S.endSession(s, t + 5);
  assert.equal(cut.exercises[0].sets.length, n0); assert.ok(!cut.exercises.some((x) => x.added));
  // Done: every planned set on target, the extra one short. The plan still moves on, and the summary says what was extra.
  while (s.status === 'active' && s.phase !== 'optional') { const { ex, set } = S.current(s); doSet(set.extra ? set.target.reps - 3 : null); if (ex.added && !s.exercises.some((x) => x.sets.some((q) => q.status === 'pending'))) break; }
  if (s.status === 'active') s = S.endSession(s, t += 10);
  const first = S.exerciseSummary(s.exercises[0]);
  assert.match(first.plan, new RegExp(`^${n0} × `)); assert.ok(first.notes.includes('1 extra set')); assert.notEqual(first.verdict, 'below plan');
  assert.ok(S.exerciseSummary(s.exercises.find((x) => x.added)).notes.includes('Added by hand'));
  const up = earnedTarget(s.exercises[0]);
  assert.equal(up.reps, s.exercises[0].sets[0].planned.reps + 1, 'the short extra set did not cost the step');
  // The model is told which work was added by hand.
  const body = JSON.parse(sessionRequest({ mode: 'after_session', profile: st.profile, equipment: st.equipment, plan: st.plan, session: s, past: [s] }));
  assert.equal(body.session.exercises[0].sets[n0].added_by_hand, true); assert.equal(body.session.exercises.find((x) => x.exercise_id === 'crunch').added_by_hand, true);
  assert.equal(body.recent_workouts[0].exercises[0].extra_sets_added_by_hand, 1); assert.equal(body.recent_workouts[0].exercises[0].skipped_sets, 0);
  assert.match(SYSTEM_PROMPT, /marked added_by_hand was added by the user during the workout, on top of the plan/);
});

test('workout: with every planned set done, an added set or exercise comes up at once; a skipped extra set just goes', () => {
  settledApp();
  const st = store.getState();
  let s = S.startSession(st.plan, 'd1', 1000);
  let t = 1000;
  while (s.phase !== 'optional' && s.status === 'active') { if (S.needsWeight(s)) s = S.setStartingWeight(s, 20, 2, t); s = S.finishSet(S.beginSet(s, t += 1000), t += 1000); }
  assert.equal(s.phase, 'optional', 'the session has optional extras, so it waits');
  const last = S.lastSet(s);
  let more = S.addSet(s, last.exIdx, t += 10);
  assert.equal(more.phase, 'ready'); assert.equal(more.cursor.ex, last.exIdx); assert.ok(S.current(more).set.extra);
  const n = more.exercises[last.exIdx].sets.length;
  more = S.skipSet(more, t += 10);
  assert.equal(more.exercises[last.exIdx].sets.length, n - 1, 'skipped, the extra set is simply gone');
  assert.equal(more.phase, 'optional', 'and the workout is back on its last step');
  const entry = handEntry(allExercises(st.equipment).find((x) => x.id === 'crunch'), { plan: st.plan, profile: st.profile, equipment: st.equipment });
  const plus = S.addExercise(s, entry, t += 10);
  assert.equal(plus.phase, 'ready'); assert.equal(S.current(plus).ex.exerciseId, 'crunch');
  // During a rest for the move to the next station, one more set of the exercise just done takes over, with its own rest.
  let r = S.startSession(st.plan, 'd1', 1000);
  if (S.needsWeight(r)) r = S.setStartingWeight(r, 20, 2, 1000);
  const firstKey = r.exercises[0].key;
  let u = 1000;
  while (S.current(r).ex.key === firstKey) { if (S.needsWeight(r)) r = S.setStartingWeight(r, 20, 2, u); r = S.finishSet(S.beginSet(r, u += 1000), u += 1000); }
  assert.ok(r.rest.betweenExercises);
  const back = S.addSet(r, 0, u + 5, { go: true });
  assert.equal(back.cursor.ex, 0); assert.equal(back.phase, 'rest'); assert.ok(!back.rest.betweenExercises); assert.equal(back.rest.plannedSec, back.exercises[0].restSec);
});

test('machine busy: an optional extra can be done in the meantime, and the exercise is next after it', () => {
  settledApp();
  const st = store.getState();
  let s = S.startSession(st.plan, 'd1', 1000);
  const offer = S.optionalLeft(s);
  assert.ok(offer.length > 0);
  const cur = S.current(s).ex.key;
  s = S.optionalNow(s, offer[0].key, 2000);
  assert.equal(S.current(s).ex.exerciseId, offer[0].exerciseId); assert.ok(S.current(s).ex.optional); assert.equal(s.phase, 'ready');
  assert.equal(s.exercises[s.cursor.ex + 1].key, cur); assert.equal(s.exercises[s.cursor.ex + 1].postponed, 1);
  assert.ok(!S.optionalLeft(s).some((o) => o.key === offer[0].key), 'it is no longer on offer');
  let t = 2000;
  while (S.current(s).ex.optional) { if (S.needsWeight(s)) s = S.setStartingWeight(s, 10, 2, t); s = S.finishSet(S.beginSet(s, t += 1000), t += 1000); }
  assert.equal(S.current(s).ex.key, cur, 'then the exercise that was put aside');
  // It works for the last exercise left too, where "come back later" has nothing to offer.
  let e = S.startSession(st.plan, 'd1', 1000);
  while (S.hasOthers(e)) e = S.dropExercise(e, 1500);
  assert.ok(!S.hasOthers(e)); assert.equal(S.postponeExercise(e), e);
  const o = S.optionalLeft(e)[0];
  const via = S.optionalNow(e, o.key, 2000);
  assert.equal(S.current(via).ex.exerciseId, o.exerciseId); assert.ok(S.hasOthers(via));
});

// ---------------------------------------------------------------- machines: the abdominal machine, makers, variants

test('equipment: the abdominal machine is in the catalog, a maker can be named in plain words, and a variant is a machine of its own', () => {
  assert.ok(EQUIPMENT.some((x) => x.id === 'ab_machine' && x.name === 'Abdominal machine'));
  assert.deepEqual(parseEquipmentText('Abdominal from Life Fitness'), { add: ['ab_machine'], off: [], custom: [], unknown: [], machines: [{ ref: 'ab_machine', vendor: 'Life Fitness' }] });
  assert.deepEqual(parseEquipmentText('life fitness ab crunch machine').machines, [{ ref: 'ab_machine', vendor: 'Life Fitness' }]);
  let n = 0;
  const got = applyEquipmentRead(emptyEquipment(), parseEquipmentText('Abdominal from Life Fitness'), () => `cm-${++n}`);
  assert.equal(got.equipment.items.ab_machine, true); assert.equal(machineDetail(got.equipment, 'ab_machine').vendor, 'Life Fitness');
  const core = allExercises(got.equipment).filter((x) => x.pattern === 'core' && x.equip.every((id) => isAvailable(got.equipment, id))).sort((a, b) => a.rank - b.rank);
  assert.equal(core[0].id, 'ab_machine_crunch', 'with the machine there, it is the first choice for the core');
  // A leg extension and an iso-lateral one are two machines: the second is kept under its own name, with its maker.
  const two = parseEquipmentText('Leg extension and an iso-lateral leg extension from Hammer Strength');
  assert.deepEqual(two.add, ['leg_extension']); assert.deepEqual(two.custom, [{ name: 'Iso-lateral leg extension', pattern: 'knee_ext' }]);
  assert.deepEqual(two.machines, [{ ref: 'Iso-lateral leg extension', vendor: 'Hammer Strength' }]);
  const gym = applyEquipmentRead(emptyEquipment(), two, () => `cm-${++n}`).equipment;
  const subs = substitutesFor(gym, 'leg_extension');
  assert.equal(subs[0].name, 'Iso-lateral leg extension'); assert.ok(subs[0].close, 'so "Machine busy?" offers it first, as the same movement');
  assert.deepEqual(parseEquipmentText('incline chest press').custom, [{ name: 'Incline chest press', pattern: 'push_h' }]);
  assert.deepEqual(parseEquipmentText('no incline chest press').custom, [], 'a machine the gym lacks is not added');
  assert.deepEqual(parseEquipmentText('an incline bench and cables').custom, [], 'a bench or a cable station serves many movements, so it stays what it is');
  assert.match(SYSTEM_PROMPT, /iso-lateral, plate-loaded or incline version, also goes in custom under its own name/);
});

// ---------------------------------------------------------------- exercises in motion

test('motion: every exercise has a drawing that moves, bones keep their length, and nothing leaves the frame', () => {
  for (const x of EXERCISES) assert.ok(MOVES[moveFor(x)], `no move for ${x.id}`);
  for (const p of Object.keys(PATTERNS)) assert.ok(MOVES[moveFor({ id: 'ex_cm-1', name: 'Some machine', pattern: p })], `no move for a machine that trains ${p}`);
  assert.equal(moveFor({ id: 'ex_cm-2', name: 'Hip abduction', pattern: 'glute' }), 'abduction');
  assert.equal(moveFor({ id: 'ex_cm-3', name: 'Seated leg curl', pattern: 'knee_flex' }), 'leg_curl_seated');
  assert.equal(moveFor({ id: 'ex_cm-4', name: 'Iso-lateral leg extension', pattern: 'knee_ext' }), 'leg_extension');
  assert.equal(moveFor(null), null);
  const bones = [BODY.torso, BODY.neck, BODY.thigh, BODY.shin, BODY.upper, BODY.fore];
  for (const id of Object.keys(MOVES)) {
    const scale = (MOVES[id].fit || [1])[0];
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const frame = frameAt(id, t);
      for (const it of frame) {
        const pts = it.k === 'circle' ? [[it.p[0] - it.r, it.p[1] - it.r], [it.p[0] + it.r, it.p[1] + it.r]] : it.l.flat();
        for (const [x, y] of pts) assert.ok(Number.isFinite(x) && Number.isFinite(y) && x >= 2 && x <= 118 && y >= 2 && y <= 86.5, `${id} at ${t}: ${x.toFixed(1)}, ${y.toFixed(1)} is outside`);
        // Seen from the side, the first two bones of the torso, an arm or a leg are always a known length.
        if (MOVES[id].view !== 'front' && it.layer === 'body' && it.k === 'path') {
          const line = it.l[0];
          for (let i = 1; i < Math.min(line.length, 3); i++) {
            const len = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) / scale;
            assert.ok(bones.some((b) => Math.abs(b - len) < 0.2), `${id} at ${t}: a bone of ${len.toFixed(1)}`);
          }
        }
      }
    }
    const m = motion(id);
    assert.ok(m.parts.some((p) => (p.d || p.at).length > 1), `${id} does not move`);
    for (const p of m.parts) assert.ok([1, m.steps + 1].includes((p.d || p.at).length));
  }
  assert.equal(motion('no_such_move'), null);
  // A machine loaded with plates is drawn with plates.
  assert.ok(motion('leg_extension', { plates: true }).parts.length !== motion('leg_extension').parts.length);
});

// ---------------------------------------------------------------- the whole plan, after every workout

test('after a workout the model is asked to think the whole plan through, and can add an exercise or ask for a rebuild', () => {
  settledApp();
  const st = store.getState();
  const s = train('d1', () => null, yesterdayEvening(), { review: false });
  const now = store.getState();
  assert.match(SYSTEM_PROMPT, /Second, the whole plan\. After every workout the rest of the plan is thought through again/);
  assert.match(SYSTEM_PROMPT, /It is just as right when this look changes nothing beyond new weights and reps/);
  assert.ok(OUTPUT_SCHEMA.properties.changes.items.properties.field.enum.includes('add'));
  const after = JSON.parse(sessionRequest({ mode: 'after_session', profile: now.profile, equipment: now.equipment, plan: now.plan, session: s, past: now.sessions, chat: [{ role: 'user', text: 'More ab work please' }], weights: now.weights }));
  assert.equal(after.current_plan.sessions.length, now.plan.days.length, 'every session of the plan goes along');
  assert.equal(after.recent_workouts.length, 1); assert.ok(after.weekly_sets_in_the_plan.by_muscle_group.Chest > 0); assert.ok(Array.isArray(after.weekly_sets_in_the_plan.below_range));
  assert.deepEqual(after.conversation, [{ from: 'user', text: 'More ab work please' }]); assert.equal(after.known_loads.db_bench_press, 20);
  const during = JSON.parse(sessionRequest({ mode: 'in_session', profile: now.profile, equipment: now.equipment, plan: now.plan, session: s, past: now.sessions }));
  assert.ok(!('recent_workouts' in during) && !('weekly_sets_in_the_plan' in during), 'a set in the middle of a workout does not carry all that');
  // "add": a new exercise in another session than the one just trained.
  const day = now.plan.days[1];
  const anchor = day.exercises[0];
  const raw = [
    { exercise_key: anchor.key, field: 'add', new_value: 2, new_exercise_id: 'crunch', reason: 'More ab work was asked for.' },
    { exercise_key: anchor.key, field: 'add', new_value: null, new_exercise_id: anchor.exerciseId, reason: 'Already there.' },
    { exercise_key: anchor.key, field: 'add', new_value: 2, new_exercise_id: 'leg_press', reason: 'No such machine here.' },
  ];
  const changes = readChanges(raw, { plan: now.plan, equipment: now.equipment, mode: 'after_session' });
  assert.equal(changes.length, 1, 'nothing twice in a session, nothing the gym cannot do');
  assert.deepEqual(sayChange(changes[0]), { what: 'Added to', text: `${day.title}, 2 sets` }); assert.equal(changes[0].exerciseName, 'Crunch');
  const done = applyChange(now.plan, changes[0], now.equipment, now.weights);
  const d1 = done.plan.days[1];
  assert.equal(d1.exercises.length, day.exercises.length + 1); assert.equal(d1.exercises[1].exerciseId, 'crunch'); assert.equal(d1.exercises[1].sets, 2);
  assert.ok(d1.estMinutes >= day.estMinutes); assert.equal(new Set(done.plan.days.flatMap((d) => d.exercises.map((x) => x.key))).size, done.plan.days.flatMap((d) => d.exercises).length, 'its key is its own');
  assert.equal(applyChange(done.plan, changes[0], now.equipment, done.weights).touched, 0, 'not added twice');
  const back = undoChangeTo(done.plan, { ...changes[0], status: 'applied', undo: done.undo }, done.weights);
  assert.equal(back.touched, 1); assert.deepEqual(back.plan.days[1].exercises.map((x) => x.exerciseId), day.exercises.map((x) => x.exerciseId));
  assert.equal(tidy({ rebuild_plan: true }).rebuild_plan, true);
  assert.equal(JSON.parse(newPlanRequest({ profile: st.profile, equipment: st.equipment, weights: st.weights, plan: st.plan, why: 'The split no longer fits.' })).rebuild_reason, 'The split no longer fits.');
});

test('supplements: with no model connected, the chat writes the plan from the rules, and "no caffeine" is heard', async () => {
  settledApp();
  const { id, version } = store.getState().plan;
  await userSays('Write my supplement plan');
  let st = store.getState();
  assert.equal(st.supplements.source, 'rules');
  assert.deepEqual(st.supplements.items.map((x) => x.name), ['Creatine monohydrate', 'Protein powder', 'Caffeine']);
  let msg = st.chat.slice(-1)[0];
  assert.equal(msg.supps, true, 'the message links to the plan it wrote');
  assert.match(msg.text, /^I wrote your supplement plan from the training rules: Creatine monohydrate, Protein powder and 1 more\./);
  assert.deepEqual([st.plan.id, st.plan.version], [id, version], 'the training plan is not touched');
  await userSays('no caffeine for me please');
  st = store.getState();
  msg = st.chat.slice(-1)[0];
  assert.equal(st.supplements.prefs.noCaffeine, true);
  assert.deepEqual(st.supplements.items.map((x) => x.name), ['Creatine monohydrate', 'Protein powder']);
  assert.match(msg.text, /^I went through your supplement plan again from the training rules: Creatine monohydrate and Protein powder\./);
  // The button on the Supplements screen says the same thing in the chat.
  store.set({ supplements: { ...st.supplements, prefs: { ...st.supplements.prefs, weightKg: 90, littleSun: true } } });
  await writeSupplements();
  st = store.getState();
  assert.equal(st.chat.slice(-2)[0].text, 'Go through my supplement plan again');
  assert.deepEqual(st.supplements.items.map((x) => x.name), ['Creatine monohydrate', 'Protein powder', 'Vitamin D']);
  assert.match(st.supplements.items[1].why, /about 145 g for you/);
  assert.deepEqual([st.plan.id, st.plan.version], [id, version]);
  // Words about training still reach the training side.
  await userSays('Make it four days a week');
  assert.equal(store.getState().profile.daysPerWeek, 4);
});

// ---------------------------------------------------------------- one exercise in two sessions, the step, the weight ahead, the machine list

import { postSessionChanges, applyPlanChange, undoPlanChange } from '../js/domain/progression.js';
import { rememberStep } from '../js/ai/coach.js';
import { machinesExport } from '../js/domain/catalog.js';

test('progression: a step earned in one session never takes a rep off the same exercise in another', () => {
  // Cable fly is in two sessions: 9 reps in a range of 8-12 in one, 11 reps in a range of 10-15 in the other.
  const entry = (key, reps, repLo, repHi) => ({ key, exerciseId: 'cable_fly', name: 'Cable fly', pattern: 'chest_fly', tier: 'accessory', equipment: 'Cable station', zone: 'Cable area', loadType: 'machine', sets: 3, reps, repLo, repHi, restSec: 75, load: { value: 10, step: 2.5 } });
  const plan = { id: 'p', version: 1, minutes: 60, days: [{ id: 'd1', title: 'A', exercises: [entry('d1e1', 9, 8, 12)] }, { id: 'd2', title: 'B', exercises: [entry('d2e1', 11, 10, 15)] }] };
  const did = (key, reps, repLo, repHi) => ({ id: 's', startedAt: 1, easePct: 0, exercises: [{ key, exerciseId: 'cable_fly', name: 'Cable fly', loadType: 'machine', repLo, repHi, step: 2.5, sets: [reps, reps, reps].map((r) => ({ status: 'done', planned: { reps: r, load: 10 }, target: { reps: r, load: 10 }, actual: { reps: r, load: 10, rir: null } })) }] });
  const fly = (p, key) => p.days.flatMap((d) => d.exercises).find((x) => x.key === key);

  // Session A done as planned, 9-9-9: A goes to 10. B, at 11 in its own range, keeps its 11 and its range.
  const [a] = postSessionChanges(did('d1e1', 9, 8, 12), plan, []);
  assert.equal(a.field, 'reps'); assert.equal(a.value, 10); assert.deepEqual(a.range, [8, 12]);
  const afterA = applyPlanChange(plan, a, emptyEquipment(), {});
  assert.equal(fly(afterA.plan, 'd1e1').reps, 10);
  assert.equal(fly(afterA.plan, 'd2e1').reps, 11, 'the other session keeps the reps it has reached');
  assert.deepEqual([fly(afterA.plan, 'd2e1').repLo, fly(afterA.plan, 'd2e1').repHi], [10, 15], 'and its range is not stretched');
  assert.equal(afterA.touched, 1);
  const back = undoPlanChange(afterA.plan, { ...a, undo: afterA.undo, status: 'applied' }, {});
  assert.equal(fly(back.plan, 'd1e1').reps, 9); assert.equal(fly(back.plan, 'd2e1').reps, 11);

  // Session B done as planned, 11-11-11: it is read against its own entry, and goes to 12. A, behind it, comes up inside its range.
  const [b] = postSessionChanges(did('d2e1', 11, 10, 15), plan, []);
  assert.equal(b.from, '11 reps'); assert.equal(b.value, 12);
  const afterB = applyPlanChange(plan, b, emptyEquipment(), {});
  assert.equal(fly(afterB.plan, 'd2e1').reps, 12);
  assert.equal(fly(afterB.plan, 'd1e1').reps, 12, 'the same exercise elsewhere follows up, as far as its own range goes');
  assert.deepEqual([fly(afterB.plan, 'd1e1').repLo, fly(afterB.plan, 'd1e1').repHi], [8, 12]);

  // The top of A's range on every set: the weight goes up everywhere, and each entry starts again at the bottom of its own range.
  const top = { ...plan, days: [{ ...plan.days[0], exercises: [entry('d1e1', 12, 8, 12)] }, plan.days[1]] };
  const [c] = postSessionChanges(did('d1e1', 12, 8, 12), top, []);
  assert.equal(c.field, 'load'); assert.equal(c.value, 12.5); assert.equal(c.reps, 8);
  const afterC = applyPlanChange(top, c, emptyEquipment(), {});
  assert.deepEqual([fly(afterC.plan, 'd1e1').reps, fly(afterC.plan, 'd2e1').reps], [8, 10]);
  assert.deepEqual([fly(afterC.plan, 'd1e1').load.value, fly(afterC.plan, 'd2e1').load.value], [12.5, 12.5]);
  const backC = undoPlanChange(afterC.plan, { ...c, undo: afterC.undo, status: 'applied' }, afterC.weights);
  assert.deepEqual([fly(backC.plan, 'd1e1').reps, fly(backC.plan, 'd2e1').reps, fly(backC.plan, 'd2e1').load.value], [12, 11, 10]);

  // A change from before this rule (no range on it) is made as it always was.
  const old = applyPlanChange(plan, { ...a, range: undefined }, emptyEquipment(), {});
  assert.equal(fly(old.plan, 'd2e1').reps, 10);
});

test('workout: the weight for the sets to come and the smallest step can be changed by hand, and the step stays changed', () => {
  freshApp();
  let s = startTraining('d1');
  const key = s.exercises.find((x) => x.exerciseId === 'db_bench_press').key;
  s = S.goToExercise(s, s.exercises.findIndex((x) => x.key === key));
  const bench = () => s.exercises.find((x) => x.key === key);
  assert.equal(bench().step, 2);
  // Before a set: 22 instead of 20, in steps of 1 from now on.
  s = S.setLoadAhead(s, 22, 1);
  store.putSession(s, rememberStep('db_bench_press', 1));
  assert.ok(bench().sets.every((st) => st.target.load === 22 && st.planned.load === 20), 'the sets to come take the weight; the plan of the day is still on record');
  assert.equal(bench().step, 1);
  assert.equal(store.getState().weights.db_bench_press.step, 1);
  assert.ok(benchIn(store.getState().plan).every((x) => x.load.step === 1 && x.load.value === 20), 'the plan takes the step, and keeps its weight until the workout is judged');
  assert.ok(S.readLog(s).some((e) => /weight for the sets to come 22, step 1/.test(e.text)));
  // A set that is already done keeps what was lifted.
  s = S.finishSet(S.beginSet(s));
  s = S.setLoadAhead(s, 24, null);
  assert.deepEqual(bench().sets.map((st) => st.actual?.load ?? st.target.load), [22, 24, 24, 24].slice(0, bench().sets.length));
  assert.equal(bench().step, 1, 'no step given: it stays');
  // A suggestion on screen for these sets gives way to the weight set by hand.
  const hinted = S.applyHint(s, { id: 'h', source: 'rules', changes: [{ id: 'c', exerciseKey: key, field: 'load', value: 18, reason: 'lighter', setIndexes: [1, 2, 3] }] });
  assert.ok(hinted.hint?.applied);
  assert.equal(S.setLoadAhead(hinted, 21, null).hint, null);

  // The step changed on the Weights screen while a workout runs reaches the workout, so the next set saved does not put the old one back.
  store.putSession(s);
  setWeight('db_bench_press', 'per_dumbbell', 20, 2.5);
  const live = store.activeSession();
  assert.equal(live.exercises.find((x) => x.key === key).step, 2.5);
  assert.ok(S.readLog(live).some((e) => /smallest step now 2.5/.test(e.text)));
  assert.equal(S.setStep(live, 'db_bench_press', 2.5), live, 'nothing to change, nothing written');
  assert.deepEqual(rememberStep('db_bench_press', 2.5), {}, 'and nothing to save');
  assert.deepEqual(rememberStep('db_bench_press', 0), {});
  // An exercise with no weight on record yet: there is nothing to write the step into, and nothing breaks.
  assert.deepEqual(rememberStep('no_such_lift', 5), {});
});

test('equipment: the kneeling leg curl is in the catalog with a move of its own, and the machine list can be saved as a file', () => {
  const lift = EXERCISES.find((x) => x.id === 'kneeling_leg_curl');
  assert.ok(lift && lift.pattern === 'knee_flex' && lift.equip[0] === 'kneeling_leg_curl');
  assert.equal(moveFor(lift), 'leg_curl_kneeling');
  assert.equal(moveFor({ id: 'ex_cm-9', name: 'Iso-lateral kneeling leg curl', pattern: 'knee_flex' }), 'leg_curl_kneeling', "a gym's own machine by that name is shown kneeling too");
  assert.equal(moveFor({ id: 'ex_cm-8', name: 'Leg curl', pattern: 'knee_flex' }), 'leg_curl');
  assert.deepEqual(parseEquipmentText('We have a kneeling leg curl and a leg curl').add.sort(), ['kneeling_leg_curl', 'leg_curl']);
  assert.equal(sketchForEquipment({ ...emptyEquipment(), items: { kneeling_leg_curl: true } }, 'kneeling_leg_curl').id, 'leg_curl');
  // One leg works at a time, from straight down to behind the thigh, and the other knee stays put.
  const a = frameAt('leg_curl_kneeling', 0); const b = frameAt('leg_curl_kneeling', 1);
  assert.ok(a.length > 5 && JSON.stringify(a) !== JSON.stringify(b));

  let eq = { ...emptyEquipment(), items: { kneeling_leg_curl: true, leg_press: false }, custom: [{ id: 'cm-1', name: 'Iso-lateral leg extension', pattern: 'knee_ext' }] };
  eq = { ...eq, details: { kneeling_leg_curl: { vendor: 'Hammer Strength', model: 'Iso-Lateral Kneeling Leg Curl', loading: 'plate_loaded', how: 'One leg at a time.', basis: 'web', source: 'https://example.com/klc' } } };
  const file = machinesExport(eq, { moveOf: moveFor, now: Date.UTC(2026, 11, 14) });
  assert.equal(file.app, 'Seria'); assert.equal(file.file, 'machines'); assert.equal(file.exported_at, '2026-12-14T00:00:00.000Z');
  assert.deepEqual(file.machines.map((m) => m.id).sort(), ['cm-1', 'kneeling_leg_curl', 'leg_press'], 'the machines on the list, and none of the free weights');
  const klc = file.machines.find((m) => m.id === 'kneeling_leg_curl');
  assert.deepEqual([klc.maker, klc.model, klc.loading, klc.known_from, klc.source, klc.drawn_as, klc.trains, klc.available], ['Hammer Strength', 'Iso-Lateral Kneeling Leg Curl', 'plate_loaded', 'web', 'https://example.com/klc', 'leg_curl', 'Leg curl', true]);
  assert.deepEqual(klc.exercises, [{ id: 'kneeling_leg_curl', name: 'Kneeling leg curl, one leg at a time', animation: 'leg_curl_kneeling' }]);
  const own = file.machines.find((m) => m.id === 'cm-1');
  assert.deepEqual([own.from_catalog, own.movement, own.maker, own.exercises.length, own.exercises[0].animation], [false, 'knee_ext', null, 1, 'leg_extension']);
  assert.equal(file.machines.find((m) => m.id === 'leg_press').available, false);
  assert.ok(!/weights|sessions|profile/.test(JSON.stringify(file)), 'nothing about the training');
});
