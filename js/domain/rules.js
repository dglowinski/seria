// Training rules library.
//
// One versioned set of rules, with sources. The plan generator, the in-session
// and after-session adjustments, and the prompt sent to Claude all read from
// this file, so they cannot drift apart. docs/training-rules.md is generated
// from it (npm run rules-doc).
//
// Bump RULES_VERSION when a number or a rule changes. Plans and sessions store
// the version they were made with.

export const RULES_VERSION = '1.8.0';
export const RULES_UPDATED = '2026-11-26';

export const SOURCES = {
  acsm2009: {
    short: 'ACSM 2009',
    cite: 'American College of Sports Medicine. Progression models in resistance training for healthy adults. Med Sci Sports Exerc. 2009;41(3):687-708.',
    url: 'https://doi.org/10.1249/MSS.0b013e3181915670',
  },
  schoenfeld2017volume: {
    short: 'Schoenfeld 2017 (volume)',
    cite: 'Schoenfeld BJ, Ogborn D, Krieger JW. Dose-response relationship between weekly resistance training volume and increases in muscle mass: a systematic review and meta-analysis. J Sports Sci. 2017;35(11):1073-1082.',
    url: 'https://doi.org/10.1080/02640414.2016.1210197',
  },
  ralston2017: {
    short: 'Ralston 2017',
    cite: 'Ralston GW, Kilgore L, Wyatt FB, Baker JS. The effect of weekly set volume on strength gain: a meta-analysis. Sports Med. 2017;47(12):2585-2601.',
    url: 'https://doi.org/10.1007/s40279-017-0762-7',
  },
  schoenfeld2016frequency: {
    short: 'Schoenfeld 2016 (frequency)',
    cite: 'Schoenfeld BJ, Ogborn D, Krieger JW. Effects of resistance training frequency on measures of muscle hypertrophy: a systematic review and meta-analysis. Sports Med. 2016;46(11):1689-1697.',
    url: 'https://doi.org/10.1007/s40279-016-0543-8',
  },
  grgic2018frequency: {
    short: 'Grgic 2018 (frequency)',
    cite: 'Grgic J, Schoenfeld BJ, Davies TB, Lazinica B, Krieger JW, Pedisic Z. Effect of resistance training frequency on gains in muscular strength: a systematic review and meta-analysis. Sports Med. 2018;48(5):1207-1220.',
    url: 'https://doi.org/10.1007/s40279-018-0872-x',
  },
  schoenfeld2017load: {
    short: 'Schoenfeld 2017 (load)',
    cite: 'Schoenfeld BJ, Grgic J, Ogborn D, Krieger JW. Strength and hypertrophy adaptations between low- vs. high-load resistance training: a systematic review and meta-analysis. J Strength Cond Res. 2017;31(12):3508-3523.',
    url: 'https://doi.org/10.1519/JSC.0000000000002200',
  },
  schoenfeld2016rest: {
    short: 'Schoenfeld 2016 (rest)',
    cite: 'Schoenfeld BJ, Pope ZK, Benik FM, et al. Longer interset rest periods enhance muscle strength and hypertrophy in resistance-trained men. J Strength Cond Res. 2016;30(7):1805-1812.',
    url: 'https://doi.org/10.1519/JSC.0000000000001272',
  },
  grgic2018rest: {
    short: 'Grgic 2018 (rest)',
    cite: 'Grgic J, Schoenfeld BJ, Skrepnik M, Davies TB, Mikulic P. Effects of rest interval duration in resistance training on measures of muscular strength: a systematic review. Sports Med. 2018;48(1):137-151.',
    url: 'https://doi.org/10.1007/s40279-017-0788-x',
  },
  zourdos2016: {
    short: 'Zourdos 2016',
    cite: 'Zourdos MC, Klemp A, Dolan C, et al. Novel resistance training-specific rating of perceived exertion scale measuring repetitions in reserve. J Strength Cond Res. 2016;30(1):267-275.',
    url: 'https://doi.org/10.1519/JSC.0000000000001049',
  },
  helms2016: {
    short: 'Helms 2016',
    cite: 'Helms ER, Cronin J, Storey A, Zourdos MC. Application of the repetitions in reserve-based rating of perceived exertion scale for resistance training. Strength Cond J. 2016;38(4):42-49.',
    url: 'https://doi.org/10.1519/SSC.0000000000000218',
  },
  garber2011: {
    short: 'ACSM 2011',
    cite: 'Garber CE, Blissmer B, Deschenes MR, et al. Quantity and quality of exercise for developing and maintaining cardiorespiratory, musculoskeletal, and neuromotor fitness in apparently healthy adults: guidance for prescribing exercise. Med Sci Sports Exerc. 2011;43(7):1334-1359.',
    url: 'https://doi.org/10.1249/MSS.0b013e318213fefb',
  },
  wilson2012: {
    short: 'Wilson 2012',
    cite: 'Wilson JM, Marin PJ, Rhea MR, Wilson SMC, Loenneke JP, Anderson JC. Concurrent training: a meta-analysis examining interference of aerobic and resistance exercises. J Strength Cond Res. 2012;26(8):2293-2307.',
    url: 'https://doi.org/10.1519/JSC.0b013e31823a3e2d',
  },
  simao2012: {
    short: 'Simão 2012',
    cite: 'Simão R, de Salles BF, Figueiredo T, Dias I, Willardson JM. Exercise order in resistance training. Sports Med. 2012;42(3):251-265.',
    url: 'https://doi.org/10.2165/11597240-000000000-00000',
  },
  zhang2025: {
    short: 'Zhang 2025',
    cite: 'Zhang X, Weakley J, Li H, Li Z, García-Ramos A. Superset versus traditional resistance training prescriptions: a systematic review and meta-analysis exploring acute and chronic effects on mechanical, metabolic, and perceptual variables. Sports Med. 2025.',
    url: 'https://doi.org/10.1007/s40279-025-02176-8',
  },
  iversen2021: {
    short: 'Iversen 2021',
    cite: 'Iversen VM, Norum M, Schoenfeld BJ, Fimland MS. No time to lift? Designing time-efficient training programs for strength and hypertrophy: a narrative review. Sports Med. 2021;51(10):2079-2095.',
    url: 'https://doi.org/10.1007/s40279-021-01490-1',
  },
  robbins2010: {
    short: 'Robbins 2010',
    cite: 'Robbins DW, Young WB, Behm DG, Payne WR. Agonist-antagonist paired set resistance training: a brief review. J Strength Cond Res. 2010;24(10):2873-2882.',
    url: 'https://doi.org/10.1519/JSC.0b013e3181f00bfc',
  },
  kreider2017: {
    short: 'ISSN 2017 (creatine)',
    cite: 'Kreider RB, Kalman DS, Antonio J, et al. International Society of Sports Nutrition position stand: safety and efficacy of creatine supplementation in exercise, sport, and medicine. J Int Soc Sports Nutr. 2017;14:18.',
    url: 'https://doi.org/10.1186/s12970-017-0173-z',
  },
  jager2017: {
    short: 'ISSN 2017 (protein)',
    cite: 'Jäger R, Kerksick CM, Campbell BI, et al. International Society of Sports Nutrition position stand: protein and exercise. J Int Soc Sports Nutr. 2017;14:20.',
    url: 'https://doi.org/10.1186/s12970-017-0177-8',
  },
  morton2018: {
    short: 'Morton 2018',
    cite: 'Morton RW, Murphy KT, McKellar SR, et al. A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults. Br J Sports Med. 2018;52(6):376-384.',
    url: 'https://doi.org/10.1136/bjsports-2017-097608',
  },
  guest2021: {
    short: 'ISSN 2021 (caffeine)',
    cite: 'Guest NS, VanDusseldorp TA, Nelson MT, et al. International Society of Sports Nutrition position stand: caffeine and exercise performance. J Int Soc Sports Nutr. 2021;18(1):1.',
    url: 'https://doi.org/10.1186/s12970-020-00383-4',
  },
  efsa2015caffeine: {
    short: 'EFSA 2015 (caffeine)',
    cite: 'EFSA Panel on Dietetic Products, Nutrition and Allergies. Scientific Opinion on the safety of caffeine. EFSA Journal. 2015;13(5):4102.',
    url: 'https://doi.org/10.2903/j.efsa.2015.4102',
  },
  maughan2018: {
    short: 'IOC 2018',
    cite: 'Maughan RJ, Burke LM, Dvorak J, et al. IOC consensus statement: dietary supplements and the high-performance athlete. Br J Sports Med. 2018;52(7):439-455.',
    url: 'https://doi.org/10.1136/bjsports-2018-099027',
  },
  holick2011: {
    short: 'Endocrine Society 2011',
    cite: 'Holick MF, Binkley NC, Bischoff-Ferrari HA, et al. Evaluation, treatment, and prevention of vitamin D deficiency: an Endocrine Society clinical practice guideline. J Clin Endocrinol Metab. 2011;96(7):1911-1930.',
    url: 'https://doi.org/10.1210/jc.2011-0385',
  },
  efsa2012vitd: {
    short: 'EFSA 2012 (vitamin D)',
    cite: 'EFSA Panel on Dietetic Products, Nutrition and Allergies. Scientific Opinion on the Tolerable Upper Intake Level of vitamin D. EFSA Journal. 2012;10(7):2813.',
    url: 'https://doi.org/10.2903/j.efsa.2012.2813',
  },
  efsa2010fats: {
    short: 'EFSA 2010 (fats)',
    cite: 'EFSA Panel on Dietetic Products, Nutrition and Allergies. Scientific Opinion on Dietary Reference Values for fats, including saturated fatty acids, polyunsaturated fatty acids, monounsaturated fatty acids, trans fatty acids, and cholesterol. EFSA Journal. 2010;8(3):1461.',
    url: 'https://doi.org/10.2903/j.efsa.2010.1461',
  },
  practice: {
    short: 'App convention',
    cite: 'Practical convention chosen for this app. Not taken from a study; change it if it does not suit you.',
  },
};

// ---------------------------------------------------------------- parameters

export const GOALS = {
  strength: { label: 'Strength', blurb: 'Lift heavier over time' },
  muscle: { label: 'Muscle', blurb: 'Build muscle size' },
  general: { label: 'General fitness', blurb: 'Stay strong and healthy' },
  endurance: { label: 'Muscular endurance', blurb: 'More reps, shorter rests' },
};

// Experience is stored in months of regular training.
export const LEVELS = [
  { id: 'novice', label: 'Novice', maxMonths: 6 },
  { id: 'intermediate', label: 'Intermediate', maxMonths: 24 },
  { id: 'advanced', label: 'Advanced', maxMonths: Infinity },
];

export function levelFor(months) {
  const m = Number.isFinite(months) ? months : 0;
  return LEVELS.find((l) => m < l.maxMonths).id;
}

// Sets, rep range and rest (seconds) by goal and by the role an exercise plays
// in the session: main = first heavy compound lifts, secondary = further
// compound lifts, accessory = single-joint and core work.
export const PRESCRIPTION = {
  strength: {
    main: { sets: 4, repLo: 4, repHi: 6, rest: 180 },
    secondary: { sets: 3, repLo: 6, repHi: 8, rest: 150 },
    accessory: { sets: 3, repLo: 8, repHi: 12, rest: 90 },
  },
  muscle: {
    main: { sets: 3, repLo: 6, repHi: 10, rest: 150 },
    secondary: { sets: 3, repLo: 8, repHi: 12, rest: 120 },
    accessory: { sets: 3, repLo: 10, repHi: 15, rest: 75 },
  },
  general: {
    main: { sets: 3, repLo: 8, repHi: 12, rest: 120 },
    secondary: { sets: 2, repLo: 8, repHi: 12, rest: 90 },
    accessory: { sets: 2, repLo: 10, repHi: 15, rest: 60 },
  },
  endurance: {
    main: { sets: 3, repLo: 12, repHi: 15, rest: 75 },
    secondary: { sets: 2, repLo: 12, repHi: 20, rest: 60 },
    accessory: { sets: 2, repLo: 15, repHi: 20, rest: 45 },
  },
};

// Low reps (5 and under) are kept for barbell lifts. Dumbbell, machine and
// bodyweight work uses at least this rep range.
export const NON_BARBELL_MIN_RANGE = { repLo: 6, repHi: 8 };

// Novices start with fewer hard sets and a little more left in the tank.
export const NOVICE = { maxSetsPerExercise: 3, minRepLo: 6 };

// How close to failure a working set should end (reps in reserve).
export const TARGET_RIR = { novice: [2, 3], intermediate: [1, 3], advanced: [1, 2] };

// Weekly hard sets per muscle group that the plan aims for, when time allows.
export const WEEKLY_SETS = { novice: [6, 10], intermediate: [10, 16], advanced: [12, 20] };

// How the week is split, by training days per week.
export const SPLITS = {
  1: ['full'],
  2: ['full', 'fullB'],
  3: ['upper', 'lower', 'full'],
  4: ['upper', 'lower', 'upper', 'lower'],
  5: ['upper', 'lower', 'push', 'pull', 'legs'],
  6: ['push', 'pull', 'legs', 'push', 'pull', 'legs'],
};
export const MAX_DAYS = 6; // keep at least one full rest day a week

// The plan is a running list of sessions with rests between them, laid out this
// many weeks ahead. More weeks ahead fit in more exercises: the main lifts come
// back every week, the rest take turns.
export const RUN = { minWeeks: 1, maxWeeks: 4 };
export const CYCLE = RUN; // older name, still used by saved data
export const defaultRunWeeks = (perWeek) => (perWeek >= 5 ? 1 : 2);
export const defaultCycleWeeks = defaultRunWeeks;

// Deciding what to train today when the user turns up on any day.
export const SCHEDULE = {
  recoverHours: 48, // before the same muscle group is trained hard again
  breakDays: 10, // after this long away, ease back in
  easePct: 10,
};

// Other activity logged next to the gym plan: a run, a ride, a game. What it
// loads, and how much of it counts as real work for those muscles.
const LEGS = ['Quads', 'Hamstrings and glutes', 'Calves'];
export const ACTIVITIES = {
  run: { label: 'Run', groups: LEGS },
  bike: { label: 'Bike ride', groups: LEGS },
  hike: { label: 'Hike or long walk', groups: LEGS },
  team: { label: 'Team or racket sport', groups: LEGS },
  swim: { label: 'Swim', groups: ['Back', 'Shoulders'] },
  row: { label: 'Rowing', groups: ['Back', 'Quads', 'Hamstrings and glutes'] },
  climb: { label: 'Climbing', groups: ['Back', 'Biceps'] },
  other: { label: 'Something else', groups: [] },
};
export const EFFORTS = { easy: { label: 'Easy', factor: 0.5 }, moderate: { label: 'Moderate', factor: 1 }, hard: { label: 'Hard', factor: 1.5 } };
// Minutes at a moderate effort from which an activity counts as work for its muscles.
export const ACTIVITY = { countsFromMin: 30 };

/** The muscle groups an activity loaded enough to need recovery, or [] when it was too light. */
export function activityGroups(a) {
  const kind = ACTIVITIES[a?.activity];
  const factor = EFFORTS[a?.effort]?.factor ?? 1;
  if (!kind || (Number(a.minutes) || 0) * factor < ACTIVITY.countsFromMin) return [];
  return kind.groups;
}

export const DAY_TITLES = {
  full: 'Full body', fullB: 'Full body', upper: 'Upper body', lower: 'Lower body',
  push: 'Push', pull: 'Pull', legs: 'Legs',
};

// Slots for each kind of day, in the order they are done and, from the end,
// the order they are dropped when time is short. Multi-joint lifts come first.
export const TEMPLATES = {
  upper: [['push_h', 'main'], ['pull_h', 'main'], ['push_v', 'secondary'], ['pull_v', 'secondary'], ['biceps', 'accessory'], ['triceps', 'accessory'], ['delt_side', 'accessory']],
  lower: [['squat', 'main'], ['hinge', 'main'], ['lunge', 'secondary'], ['knee_flex', 'accessory'], ['calf', 'accessory'], ['core', 'accessory']],
  full: [['squat', 'main'], ['push_h', 'main'], ['pull_v', 'secondary'], ['hinge', 'secondary'], ['push_v', 'accessory'], ['core', 'accessory']],
  fullB: [['hinge', 'main'], ['push_v', 'main'], ['pull_h', 'secondary'], ['lunge', 'secondary'], ['push_h', 'accessory'], ['biceps', 'accessory']],
  push: [['push_h', 'main'], ['push_v', 'main'], ['chest_fly', 'accessory'], ['delt_side', 'accessory'], ['triceps', 'accessory']],
  pull: [['pull_v', 'main'], ['pull_h', 'main'], ['delt_rear', 'accessory'], ['biceps', 'accessory'], ['core', 'accessory']],
  legs: [['squat', 'main'], ['hinge', 'main'], ['lunge', 'secondary'], ['knee_ext', 'accessory'], ['knee_flex', 'accessory'], ['calf', 'accessory']],
};

// When a slot has nothing available, try these patterns instead.
export const PATTERN_FALLBACK = {
  pull_v: ['pull_h'], pull_h: ['pull_v'], push_v: ['push_h', 'delt_side'], push_h: ['push_v', 'chest_fly'],
  squat: ['lunge', 'knee_ext'], lunge: ['squat', 'knee_ext'], hinge: ['glute', 'knee_flex'], knee_flex: ['glute', 'hinge'],
  knee_ext: ['lunge', 'squat'], chest_fly: ['push_h'], delt_rear: ['pull_h'], delt_side: ['push_v'],
  biceps: ['pull_v'], triceps: ['push_h'], calf: [], core: [], glute: ['hinge'],
};

// Time model for a session, in seconds. The day estimate covers the warm-up,
// every set, the rests between sets and the walk to the next station.
export const TIME = {
  warmupGeneralSec: 300, // easy cardio and mobility
  warmupRampSec: 180, // two lighter ramp-up sets before the first lift
  setBaseSec: 10, // getting into position
  secPerRep: 3.5,
  transitionSec: 120, // change station, set up, includes the rest
  minExercises: 3, // never trim a day below this
  minSets: 2,
};

// Optional extras: exercises listed with a session that can be added at the
// end on a day with time and energy left. They sit outside the time budget.
export const OPTIONAL = { perSession: 2, sets: 2 };

// Pairs: two neighbouring exercises that use different muscles, done in turns,
// so one rests while the other works. Off unless the user turns them on.
export const PAIRS = {
  restShare: 0.45, // rest after each set, as a share of the longer of the two planned rests
  minRestSec: 30, // never less: time to get to the other station
  never: ['squat', 'hinge'], // heavy whole-body lifts keep their full rest
  maxTierGap: 1, // a main lift is not paired with single-joint work
  // A week built for pairs keeps opposite muscle groups in the same session: upper and lower days, not
  // push-only and pull-only ones, where hardly anything has a partner. Weekly sets stay about the same.
  splits: { 5: ['upper', 'lower', 'upper', 'lower', 'full'], 6: ['upper', 'lower', 'upper', 'lower', 'upper', 'lower'] },
  // The muscles each movement loads. Two movements can share a rest when these do not overlap.
  works: {
    push_h: ['chest', 'front delts', 'triceps'], push_v: ['front delts', 'side delts', 'triceps'], chest_fly: ['chest', 'front delts'],
    triceps: ['triceps'], delt_side: ['side delts'],
    pull_h: ['back', 'biceps', 'rear delts'], pull_v: ['back', 'biceps', 'rear delts'], biceps: ['biceps'], delt_rear: ['rear delts'],
    squat: ['quads', 'glutes', 'lower back'], hinge: ['hamstrings', 'glutes', 'lower back'], lunge: ['quads', 'glutes'],
    glute: ['glutes', 'hamstrings'], knee_ext: ['quads'], knee_flex: ['hamstrings'], calf: ['calves'], core: ['core'],
  },
  // Core work steadies every big lift, so it is paired only with these single-joint movements.
  withCore: ['biceps', 'triceps', 'delt_side', 'delt_rear', 'chest_fly', 'knee_ext', 'knee_flex', 'calf'],
  // Which side of the body a movement is on, for telling opposite muscles from ones that are just far apart.
  side: {
    push_h: 'push', push_v: 'push', chest_fly: 'push', triceps: 'push', delt_side: 'push',
    pull_h: 'pull', pull_v: 'pull', biceps: 'pull', delt_rear: 'pull',
    knee_ext: 'front of the legs', lunge: 'front of the legs', knee_flex: 'back of the legs', glute: 'back of the legs',
  },
};

// Progression and result reading.
export const PROGRESSION = {
  // Raise the load when every set reaches the top of the rep range.
  increasePctMin: 2,
  increasePctMax: 10,
  // In a session: a set this many reps short asks for a bigger drop.
  bigMissReps: 2,
  smallDropPct: 5,
  bigDropPct: 10,
  // In a session: this much in reserve at full reps means the load is light.
  lightRir: 4,
  // After a session: a shortfall counts when the total reps missed reach this.
  shortfallReps: 2,
  // The same shortfall at the same load two sessions running means back off.
  deloadPct: 10,
  // Smallest change the plates allow, by load type (kg).
  defaultStep: { per_dumbbell: 2, total: 2.5, machine: 5, bodyweight: 2.5 },
};

export const LOAD_TYPES = {
  per_dumbbell: { label: 'per dumbbell', unit: 'kg', pick: 'Weight of one dumbbell' },
  total: { label: 'total', unit: 'kg', pick: 'Total weight, bar included' },
  machine: { label: 'machine setting', unit: '', pick: 'Number on the weight stack or pin' },
  bodyweight: { label: 'bodyweight', unit: 'kg', pick: 'Extra weight added (0 for none)' },
};

// Supplements (rules SUP-1 to SUP-6). The numbers a supplement plan is written from.
export const SUPPLEMENTS = {
  creatineG: [3, 5], // grams a day
  proteinPerKg: 1.6, // grams of protein per kg of body weight a day, food and powder together
  proteinServingG: [20, 40], // grams of protein in one serving
  caffeinePerKg: 3, // mg per kg of body weight, before training
  caffeineDayMaxMg: 400, // from everything in a day
  caffeineCutoffHours: 6, // not this close to bedtime
  vitaminDIU: [1000, 2000], // a day, in months with little sun
  vitaminDMaxIU: 4000, // not above this without a doctor
  omega3Mg: [250, 500], // EPA and DHA together, a day
};

// ---------------------------------------------------------------- the rules
// Each rule says what the app does and where the idea comes from. "uses" names
// the parameters above that carry the rule into the code.

export const RULES = [
  {
    id: 'SEL-1', area: 'Exercise selection',
    text: 'Pick exercises only from equipment marked available. Free weights, benches and a pull-up bar count as available unless the user turns them off.',
    sources: ['practice'], uses: ['equipment list'],
  },
  {
    id: 'SEL-2', area: 'Exercise selection',
    text: 'Cover the big movement patterns across the week: squat, hip hinge, horizontal and vertical push, horizontal and vertical pull. Single-joint work fills the time that is left.',
    sources: ['acsm2009', 'practice'], uses: ['TEMPLATES'],
  },
  {
    id: 'SEL-3', area: 'Exercise selection',
    text: 'Within a session, do multi-joint lifts before single-joint lifts, and the lifts that matter most for the goal first, while the lifter is fresh.',
    sources: ['acsm2009', 'simao2012'], uses: ['TEMPLATES order'],
  },
  {
    id: 'SEL-4', area: 'Exercise selection',
    text: 'Leave out movements the user wants to skip or that clash with a stated limitation, and include the exercises the user asks for when the equipment allows. This is not medical advice; pain is a reason to stop and see a professional.',
    sources: ['practice'], uses: ['profile.avoid', 'profile.include', 'profile.avoidTags'],
  },
  {
    id: 'FRQ-1', area: 'Weekly layout',
    text: 'Train each major muscle group at least twice a week when the number of days allows. With 3 days this means upper, lower, full body; with 4, upper and lower twice.',
    sources: ['schoenfeld2016frequency', 'grgic2018frequency'], uses: ['SPLITS'],
  },
  {
    id: 'FRQ-2', area: 'Weekly layout',
    text: 'Plan at most 6 training days so one full rest day stays in the week.',
    sources: ['practice'], uses: ['MAX_DAYS'],
  },
  {
    id: 'RUN-1', area: 'A plan that moves',
    text: 'The plan is a running list, not a calendar: train this, rest so many days, train that. It is laid out a couple of weeks ahead. The main lifts come back every week so they can progress, while secondary and accessory exercises take turns, so what did not fit one week is trained the next.',
    sources: ['acsm2009', 'practice'], uses: ['RUN', 'restPattern()'],
  },
  {
    id: 'RUN-2', area: 'A plan that moves',
    text: 'The list is updated after every workout from what was recorded. When the last session on it is done, the next run is planned: by the connected model from the results so far, or by repeating the run with its exercises taking turns.',
    sources: ['practice'], uses: ['schedule.js', 'coach.js'],
  },
  {
    id: 'REC-1', area: 'Training on any day',
    text: 'Leave about 48 hours before training the same muscle group hard again. Any session can be done on any day: when the next one on the list would repeat a muscle group trained in the last 48 hours, a session that lets it recover goes first.',
    sources: ['garber2011'], uses: ['SCHEDULE.recoverHours'],
  },
  {
    id: 'REC-2', area: 'Training on any day',
    text: 'Training on the planned day just starts the next session. On any other day, or when a session is picked by hand or skipped, the rest of the list is put in the order that spaces the muscle groups best, and the user sees it before starting. A skipped session comes back in the next run.',
    sources: ['practice'], uses: ['recommend()'],
  },
  {
    id: 'REC-3', area: 'Training on any day',
    text: 'After 10 or more days without training, the first session back uses about 10% less load. The plan keeps its numbers.',
    sources: ['practice'], uses: ['SCHEDULE.breakDays', 'SCHEDULE.easePct'],
  },
  {
    id: 'REC-4', area: 'Training on any day',
    text: 'Other activity counts toward recovery. A run, ride, hike, game or swim that adds up to about 30 minutes at a moderate effort (less when hard, more when easy) counts as work for the muscles it uses, mostly the legs. Sessions that train those muscles hard wait about 48 hours, as after a gym session. Short, easy activity changes nothing.',
    sources: ['wilson2012', 'garber2011', 'practice'], uses: ['ACTIVITIES', 'ACTIVITY.countsFromMin', 'activityGroups()'],
  },
  {
    id: 'VOL-1', area: 'Volume',
    text: 'More weekly sets per muscle group bring more muscle growth, with 10 or more sets a week doing better than fewer. Strength also gains more from medium and high weekly set counts than from low ones. The app\'s own targets, built on that: 6-10 weekly sets per muscle group for novices, 10-16 for intermediates and 12-20 for advanced lifters. The time budget comes first; the plan screen shows where a week falls short of the target.',
    sources: ['schoenfeld2017volume', 'ralston2017', 'practice'], uses: ['WEEKLY_SETS', 'PRESCRIPTION.sets', 'weeklySets()'],
  },
  {
    id: 'VOL-2', area: 'Volume',
    text: 'Novices do at most 3 working sets per exercise. Add volume later, not on day one.',
    sources: ['acsm2009'], uses: ['NOVICE'],
  },
  {
    id: 'INT-1', area: 'Intensity',
    text: 'Strength: heavy loads, 4-6 reps on the main barbell lifts. Muscle: 6-12 reps on compound lifts, 10-15 on single-joint lifts. General fitness: 8-12. Muscular endurance: 12-20 with lighter loads.',
    sources: ['acsm2009', 'schoenfeld2017load'], uses: ['PRESCRIPTION.repLo/repHi'],
  },
  {
    id: 'INT-2', area: 'Intensity',
    text: 'Muscle grows across a wide range of loads as long as sets are hard, while maximal strength gains favour heavier loads. So the rep range follows the goal, and effort is kept high in every range.',
    sources: ['schoenfeld2017load'], uses: ['PRESCRIPTION'],
  },
  {
    id: 'INT-3', area: 'Intensity',
    text: 'End working sets with about 1-3 reps in reserve (novices 2-3). Reps in reserve is the number of extra reps the lifter could still have done with good form.',
    sources: ['zourdos2016', 'helms2016'], uses: ['TARGET_RIR'],
  },
  {
    id: 'EFF-1', area: 'Intensity',
    text: 'Sets before the last one stop at the target, with reps in reserve. The last set of an exercise may go past the target, to about one rep short of failure (two for novices on the main lifts). The extra reps are recorded: they show when the lifter is ready for more.',
    sources: ['helms2016', 'practice'], uses: ['effortCue()'],
  },
  {
    id: 'INT-4', area: 'Intensity',
    text: 'Keep sets of 5 reps and under for barbell lifts. Dumbbell, machine and bodyweight exercises use at least 6-8 reps, and novices do not go below 6 reps on any lift.',
    sources: ['practice'], uses: ['NON_BARBELL_MIN_RANGE', 'NOVICE'],
  },
  {
    id: 'RST-1', area: 'Rest',
    text: 'Rest longer between heavy compound sets: 2-3 minutes or more for strength work. Longer rests (about 3 minutes against 1) also gave more strength and muscle in trained men. Single-joint and endurance work can use 45-90 seconds.',
    sources: ['acsm2009', 'schoenfeld2016rest', 'grgic2018rest'], uses: ['PRESCRIPTION.rest'],
  },
  {
    id: 'TIM-1', area: 'Session time',
    text: 'The time shown for a day counts a 5 minute general warm-up, 3 minutes of lighter ramp-up sets, every working set, the rests, and 2 minutes to move between stations. When a day runs over the budget, drop the last single-joint exercises first, then cut sets, and never go below 3 exercises or 2 sets.',
    sources: ['practice'], uses: ['TIME'],
  },
  {
    id: 'OPT-1', area: 'Optional extras',
    text: 'Each session lists up to two optional exercises for the end, for days with time and energy left. They train the same part of the body as the session, so they add sets without tiring what the next session needs fresh. The choice, in order: what was left out of that session for time; a big muscle group that is under its weekly set target; a small muscle group with no direct work that week; then more single-joint work for what was just trained. They are done for 2 sets, are not counted in the session time, and skipping them changes nothing. When done, they are recorded and progress like any other exercise.',
    sources: ['schoenfeld2017volume', 'practice'], uses: ['OPTIONAL', 'fillOptional()'],
  },
  {
    id: 'PAR-1', area: 'Supersets',
    text: 'Supersets are off unless the user turns them on. A superset here is a pair: two neighbouring exercises that use different muscles, done in turns: a set of one, a short rest, a set of the other. Good pairs are opposite muscles (a press with a row, biceps with triceps, leg extension with leg curl) or exercises far apart on the body. Exercises that share a muscle are never paired, because the second one loses reps. Squats and hip hinges are never paired, nor are the main lifts of a strength plan: the heaviest lifts keep their full rest. Core work is paired only with single-joint lifts. Trained this way, sessions take clearly less time for the same sets, and over weeks strength and muscle gains were no different from doing one exercise at a time. The sets feel harder, and both stations have to be free.',
    sources: ['zhang2025', 'iversen2021', 'robbins2010'], uses: ['PAIRS', 'pairUp()'],
  },
  {
    id: 'PAR-2', area: 'Supersets',
    text: 'In a pair, the rest after each set is 45% of the longer of the two planned rests, and never under 30 seconds, which is the time to get to the other station. With the other exercise\'s set in between, each muscle still waits at least its planned rest before it works again. The session time is counted this way. During a workout a pair can be split for the day when one of the two stations is taken.',
    sources: ['robbins2010', 'practice'], uses: ['PAIRS.restShare', 'PAIRS.minRestSec', 'pairRestSec()'],
  },
  {
    id: 'PAR-3', area: 'Supersets',
    text: 'With supersets on, a plan is built for them, not just paired where two exercises happen to meet. The week is split into sessions that hold opposite muscle groups: upper-body and lower-body days, not push-only and pull-only days, where hardly anything has a partner. Inside a session each exercise is put next to a partner where the training allows, opposite muscles first. This is a way to train as much as a way to save time: some people would rather do a set of something else than sit through a rest. The training still comes first: compound lifts before single-joint work, full rest for squats, hip hinges and the main lifts of a strength plan, and no pair that shares a muscle.',
    sources: ['zhang2025', 'robbins2010', 'practice'], uses: ['PAIRS.splits', 'weekSplit()', 'arrangeForPairs()'],
  },
  {
    id: 'LOD-1', area: 'Starting weight',
    text: 'With no history for an exercise, the user picks a starting weight: one they could lift for about 2 reps more than the target with good form. Loads are recorded as weight per dumbbell, total weight (bar included), machine setting, or bodyweight plus added weight.',
    sources: ['helms2016', 'practice'], uses: ['LOAD_TYPES'],
  },
  {
    id: 'PRG-1', area: 'Progression',
    text: 'Double progression. Keep the load and add reps until every set reaches the top of the rep range, then raise the load by the smallest step the equipment allows (roughly 2-10%) and go back to the bottom of the range.',
    sources: ['acsm2009'], uses: ['PROGRESSION.increasePct*', 'PROGRESSION.defaultStep'],
  },
  {
    id: 'PRG-2', area: 'Progression',
    text: 'When every set hits its target but not yet the top of the range, add one rep to the target next time and keep the load.',
    sources: ['practice'], uses: ['repLo/repHi'],
  },
  {
    id: 'PRG-3', area: 'Progression',
    text: 'What a workout earned is never lost. A plan that is rebuilt, or that the review of a workout never reached, takes the step that workout earned by rules PRG-1 and PRG-2, once. An exercise that comes back into a plan picks up where its own last workout left it, not at the bottom of its range. A weight set after the workout, by a review or by hand, settles the matter and is left alone.',
    sources: ['practice'], uses: ['history', 'repLo/repHi'],
  },
  {
    id: 'ADJ-1', area: 'Reading results',
    text: 'During a session: if a set ends short of its target with no reps in reserve, lower the load for the sets still to come, by about 5% for a miss of one rep and about 10% for two or more. If a set hits its target with 4 or more reps in reserve, raise the load one step for the remaining sets.',
    sources: ['helms2016', 'zourdos2016', 'practice'], uses: ['PROGRESSION.bigMissReps', 'smallDropPct', 'bigDropPct', 'lightRir'],
  },
  {
    id: 'ADJ-2', area: 'Reading results',
    text: 'After a session: one off day changes nothing. If the same exercise falls short of its target at the same load in two sessions running, lower the load by about 10% and build back up.',
    sources: ['acsm2009', 'practice'], uses: ['PROGRESSION.shortfallReps', 'deloadPct'],
  },
  {
    id: 'ADJ-3', area: 'Reading results',
    text: 'Judge only what was recorded: planned against done reps and load, reps in reserve when given, skipped sets, and earlier sessions of the same exercise. If the records do not justify a change, make none. Changes are made at once and listed with their reasons; each can be undone or corrected by hand.',
    sources: ['practice'], uses: ['history'],
  },
  {
    id: 'ADJ-4', area: 'Reading results',
    text: 'After every workout the whole plan is thought through again, not only the exercises just done: whether each exercise still earns its place, the sets a week for each muscle group, the time the sessions really take, the order and the rest days. A connected model does this. It may change any session, add an exercise to one, or ask for the plan to be built anew, which is rare. It is just as right for this look to change nothing beyond weights and reps: a plan that works is left as it is. With no model connected, the training rules move weights and reps only.',
    sources: ['practice'], uses: ['history', 'WEEKLY_SETS'],
  },
  {
    id: 'ADJ-5', area: 'Reading results',
    text: 'The plan is where a workout starts, not a fence around it. A set or an exercise added by hand during a workout goes on record and counts toward the week and toward recovery, but it is never held against the plan: a short extra set costs nothing, and work that was added and not done leaves no trace.',
    sources: ['practice'], uses: ['history'],
  },
  {
    id: 'SUB-1', area: 'Substitutes',
    text: 'When a machine is busy or missing, swap to an exercise with the same movement pattern on available equipment, and keep the sets, reps and rest. The swap applies to that session only unless the user changes the plan.',
    sources: ['practice'], uses: ['exercise patterns'],
  },
  {
    id: 'SUP-1', area: 'Supplements',
    text: 'Supplements come after training, food and sleep, and most do nothing. The plan holds only what the evidence supports for lifting, in the doses the evidence used, and says why each one is there. It is general guidance for healthy adults, not medical advice: with a health condition, medication or pregnancy, ask a doctor or pharmacist first.',
    sources: ['maughan2018', 'practice'], uses: ['SUPPLEMENTS'],
  },
  {
    id: 'SUP-2', area: 'Supplements',
    text: 'Creatine monohydrate, 3 to 5 g every day, at any time of day. It is the best-studied supplement for strength and muscle. It works by building up over three to four weeks, so it is taken on rest days too and needs no loading phase. Not for people with kidney disease unless a doctor agrees.',
    sources: ['kreider2017', 'maughan2018'], uses: ['SUPPLEMENTS.creatineG'],
  },
  {
    id: 'SUP-3', area: 'Supplements',
    text: 'Protein: about 1.6 g per kg of body weight a day, from food first. Protein powder only fills the gap on days food falls short, 20 to 40 g of protein a serving. More than that total adds little.',
    sources: ['morton2018', 'jager2017'], uses: ['SUPPLEMENTS.proteinPerKg', 'SUPPLEMENTS.proteinServingG'],
  },
  {
    id: 'SUP-4', area: 'Supplements',
    text: 'Caffeine is optional: about 3 mg per kg of body weight, 30 to 60 minutes before training, from coffee or a tablet. Not within 6 hours of bedtime, no more than 400 mg a day from everything, and not at all for someone who says no to it, is pregnant, or has heart or blood-pressure trouble.',
    sources: ['guest2021', 'efsa2015caffeine'], uses: ['SUPPLEMENTS.caffeinePerKg', 'SUPPLEMENTS.caffeineDayMaxMg'],
  },
  {
    id: 'SUP-5', area: 'Supplements',
    text: 'Vitamin D and omega-3 are for health, not for lifting, and only for those who are short of them: vitamin D, 1000 to 2000 IU a day in months with little sun (a blood test settles it; not above 4000 IU a day without a doctor), and omega-3, 250 to 500 mg of EPA and DHA a day for someone who rarely eats oily fish.',
    sources: ['holick2011', 'efsa2012vitd', 'efsa2010fats'], uses: ['SUPPLEMENTS.vitaminDIU', 'SUPPLEMENTS.omega3Mg'],
  },
  {
    id: 'SUP-6', area: 'Supplements',
    text: 'Left out on purpose: BCAAs and glutamine (nothing they do is left once protein is enough), testosterone boosters, fat burners and pre-workout blends with undisclosed doses. What the user takes already and adds by hand stays on the list; what the user takes off is not put back.',
    sources: ['maughan2018', 'jager2017', 'practice'], uses: ['supplement plan'],
  },
];

export function setSeconds(reps) {
  return TIME.setBaseSec + reps * TIME.secPerRep;
}

/** Sets, reps and rest for one exercise, after the goal, level and load-type rules. */
export function prescribe(goal, tier, level, loadType) {
  const base = (PRESCRIPTION[goal] || PRESCRIPTION.general)[tier] || PRESCRIPTION.general.accessory;
  let { sets, repLo, repHi, rest } = base;
  if (loadType !== 'total') {
    repLo = Math.max(repLo, NON_BARBELL_MIN_RANGE.repLo);
    repHi = Math.max(repHi, NON_BARBELL_MIN_RANGE.repHi);
  }
  if (level === 'novice') {
    sets = Math.min(sets, NOVICE.maxSetsPerExercise);
    if (repLo < NOVICE.minRepLo) {
      repHi = Math.max(repHi, NOVICE.minRepLo + 2);
      repLo = NOVICE.minRepLo;
    }
  }
  return { sets, repLo, repHi, rest };
}

/** The whole library as plain text, for the prompt sent to Claude. */
export function rulesAsText() {
  const lines = [`Training rules library, version ${RULES_VERSION} (${RULES_UPDATED}).`, ''];
  let area = '';
  for (const r of RULES) {
    if (r.area !== area) {
      area = r.area;
      lines.push(`## ${area}`);
    }
    lines.push(`- [${r.id}] ${r.text} (Source: ${r.sources.map((s) => SOURCES[s].short).join('; ')})`);
  }
  lines.push('', '## Numbers the app uses');
  lines.push('Sets x reps, rest between sets, by goal and role (main / secondary / accessory):');
  for (const [goal, tiers] of Object.entries(PRESCRIPTION)) {
    const parts = Object.entries(tiers).map(([t, p]) => `${t} ${p.sets} x ${p.repLo}-${p.repHi}, rest ${p.rest}s`);
    lines.push(`- ${goal}: ${parts.join(' | ')}`);
  }
  lines.push(`Sessions in one week, by sessions per week: ${Object.entries(SPLITS).map(([d, s]) => `${d}: ${s.map((k) => DAY_TITLES[k]).join(', ')}`).join(' | ')}.`);
  lines.push(`Planned ahead: ${RUN.minWeeks}-${RUN.maxWeeks} weeks of sessions. Recovery: ${SCHEDULE.recoverHours} h per muscle group. Coming back after ${SCHEDULE.breakDays}+ days: ${SCHEDULE.easePct}% lighter.`);
  lines.push(`Time model: warm-up ${(TIME.warmupGeneralSec + TIME.warmupRampSec) / 60} min, each set ${TIME.setBaseSec}s + ${TIME.secPerRep}s per rep, ${TIME.transitionSec}s between exercises.`);
  lines.push(`Default load steps (kg): ${Object.entries(PROGRESSION.defaultStep).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
  lines.push(`Supplements: creatine ${SUPPLEMENTS.creatineG.join('-')} g a day; protein ${SUPPLEMENTS.proteinPerKg} g per kg a day in all, ${SUPPLEMENTS.proteinServingG.join('-')} g a serving; caffeine ${SUPPLEMENTS.caffeinePerKg} mg per kg before training, at most ${SUPPLEMENTS.caffeineDayMaxMg} mg a day; vitamin D ${SUPPLEMENTS.vitaminDIU.join('-')} IU a day; omega-3 ${SUPPLEMENTS.omega3Mg.join('-')} mg EPA and DHA a day.`);
  lines.push(`Optional extras: up to ${OPTIONAL.perSession} per session, ${OPTIONAL.sets} sets each, outside the time budget.`);
  lines.push(`Supersets (pairs), when the user has them on: rest after each set ${Math.round(PAIRS.restShare * 100)}% of the longer planned rest, at least ${PAIRS.minRestSec}s. Never paired: ${PAIRS.never.join(', ')}, and the main lifts of a strength plan. Sessions in a week built for pairs: ${Object.entries(PAIRS.splits).map(([d, s]) => `${d}: ${s.map((k) => DAY_TITLES[k]).join(', ')}`).join(' | ')}; other numbers of sessions as above.`);
  return lines.join('\n');
}
