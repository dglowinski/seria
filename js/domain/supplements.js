// The supplement plan: what to take, how much, when and why. It sits next to
// the training plan. The rules here write a short, cautious one (rules SUP-1
// to SUP-6); a connected model can write it instead, from the same rules and
// from what the user says. Either way the user can add, change or take off any
// line by hand, and what was taken off is not put back.

import { SUPPLEMENTS } from './rules.js';

/** When a supplement is taken. The first four are every day; the last two only on training days. */
export const WHEN = {
  any: { label: 'Every day, any time', group: 'Every day' },
  morning: { label: 'Every morning', group: 'Every day' },
  meal: { label: 'Every day, with a meal', group: 'Every day' },
  evening: { label: 'Every evening', group: 'Every day' },
  pre: { label: 'Before training', group: 'On training days' },
  post: { label: 'After training', group: 'On training days' },
};
export const GROUPS = ['Every day', 'On training days'];

export const NOTICE = 'General guidance for healthy adults, not medical advice. If you take medication, are pregnant or have a health condition, ask a doctor or pharmacist first.';

export const emptySupplements = () => ({
  // Preferences the plan is written from. Like the training settings, the coach weighs them; they are not switches.
  prefs: { weightKg: null, noCaffeine: false, littleSun: false, littleFish: false },
  items: [], // { id, name, dose, when, why, caution, optional, by }
  note: '', // one line on the plan as a whole
  source: null, // who wrote it: 'rules', 'claude' or 'openai'; null while there is none
  at: 0,
  removed: [], // names the user took off, so they are not put back
});

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const sameName = (a, b) => clean(a, 80).toLowerCase() === clean(b, 80).toLowerCase();
const key = (name) => clean(name, 80).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
const round = (v, to) => Math.round(v / to) * to;

/** Saved data of any age, made whole. */
export function hydrateSupplements(raw) {
  const base = emptySupplements();
  if (!raw || typeof raw !== 'object') return base;
  const prefs = { ...base.prefs, ...(raw.prefs && typeof raw.prefs === 'object' ? raw.prefs : {}) };
  const kg = Number(prefs.weightKg);
  prefs.weightKg = Number.isFinite(kg) && kg >= 30 && kg <= 250 ? kg : null;
  for (const k of ['noCaffeine', 'littleSun', 'littleFish']) prefs[k] = prefs[k] === true;
  const items = (Array.isArray(raw.items) ? raw.items : []).map((x) => cleanItem(x, x?.by || 'hand')).filter(Boolean);
  return {
    prefs, items, note: clean(raw.note, 400), source: raw.source || null, at: Number(raw.at) || 0,
    removed: (Array.isArray(raw.removed) ? raw.removed : []).map((n) => clean(n, 60)).filter(Boolean).slice(-30),
  };
}

/** One line of the plan, checked field by field. Returns null when it has no name. */
export function cleanItem(x, by) {
  const name = clean(x?.name, 60);
  if (!name) return null;
  return {
    id: x.id || key(name), name, dose: clean(x.dose, 80), when: WHEN[x.when] ? x.when : 'any',
    why: clean(x.why, 240), caution: clean(x.caution, 240), optional: x.optional === true, by,
  };
}

/** The lines the rules write, from the preferences (rules SUP-2 to SUP-5). */
export function ruleItems(prefs = {}) {
  const S = SUPPLEMENTS;
  const kg = prefs.weightKg;
  const out = [{
    name: 'Creatine monohydrate', dose: `${S.creatineG[0]} to ${S.creatineG[1]} g`, when: 'any',
    why: 'The best-studied supplement for strength and muscle. It builds up over three to four weeks, so take it on rest days too. No loading phase needed.',
    caution: 'With kidney disease, ask a doctor first.',
  }, {
    name: 'Protein powder', dose: `${S.proteinServingG[0]} to ${S.proteinServingG[1]} g of protein, only on days food falls short`, when: 'post',
    why: `Food comes first. Aim for about ${S.proteinPerKg} g of protein per kg of body weight a day${kg ? `, about ${round(kg * S.proteinPerKg, 5)} g for you` : ''}. Powder only fills the gap, and the time of day matters little.`,
    caution: '', optional: true,
  }];
  if (!prefs.noCaffeine) {
    out.push({
      name: 'Caffeine', dose: kg ? `about ${round(kg * S.caffeinePerKg, 10)} mg (${S.caffeinePerKg} mg per kg), 30 to 60 min before` : `150 to 200 mg (about ${S.caffeinePerKg} mg per kg), 30 to 60 min before`, when: 'pre',
      why: 'A strong coffee or a tablet before training helps most people do a little more. Skip it if you train late.',
      caution: `Not within ${S.caffeineCutoffHours} hours of bedtime, and no more than ${S.caffeineDayMaxMg} mg a day from everything. Not when pregnant or with heart or blood-pressure trouble.`,
      optional: true,
    });
  }
  if (prefs.littleSun) {
    out.push({
      name: 'Vitamin D', dose: `${S.vitaminDIU[0]} to ${S.vitaminDIU[1]} IU (${S.vitaminDIU[0] / 40} to ${S.vitaminDIU[1] / 40} µg)`, when: 'meal',
      why: 'For health in the months with little sun, not for lifting. A blood test tells you whether you need it.',
      caution: `Do not go above ${S.vitaminDMaxIU} IU a day without a doctor.`,
    });
  }
  if (prefs.littleFish) {
    out.push({
      name: 'Omega-3 (fish or algae oil)', dose: `${S.omega3Mg[0]} to ${S.omega3Mg[1]} mg of EPA and DHA together`, when: 'meal',
      why: 'For health when you rarely eat oily fish, not for lifting. Read the label for EPA and DHA, not for the oil as a whole.',
      caution: 'On blood-thinning medication, ask a doctor first.',
    });
  }
  return out;
}

export const RULES_NOTE = 'Kept short on purpose: training, food and sleep do most of the work. BCAAs, glutamine, testosterone boosters and fat burners are left out because the evidence does not support them.';

/**
 * A newly written plan takes the place of the old one. From the rules, the
 * user's own lines stay as they are and what the user took off stays off. A
 * model was shown both and told to respect them, so its list is taken as the
 * plan; a line that was the user's stays marked as theirs.
 */
function settle(current, lines, source, note, trust) {
  const mine = current.items.filter((x) => x.by === 'hand');
  const isMine = (x) => mine.some((m) => sameName(m.name, x.name));
  let fresh = lines.map((x) => cleanItem(x, source)).filter(Boolean);
  if (trust) fresh = fresh.map((x) => (isMine(x) ? { ...x, by: 'hand' } : x));
  else {
    // The user's version of a line stands where the rules would put theirs; the user's other lines follow.
    const kept = fresh.filter((x) => !current.removed.some((n) => sameName(n, x.name))).map((x) => mine.find((m) => sameName(m.name, x.name)) || x);
    fresh = [...kept, ...mine.filter((m) => !kept.includes(m))];
  }
  const seen = new Set();
  const items = fresh.filter((x) => { const k = x.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12)
    .map((x, i, all) => ({ ...x, id: all.findIndex((y) => y.id === x.id) === i ? x.id : `${x.id}-${i}` }));
  const removed = trust ? current.removed.filter((n) => !items.some((x) => sameName(x.name, n))) : current.removed;
  return { ...current, items, removed, note: clean(note, 400), source, at: Date.now() };
}

/** The plan as the training rules write it. */
export function buildSupplements(current = emptySupplements()) {
  const cur = hydrateSupplements(current);
  return settle(cur, ruleItems(cur.prefs), 'rules', RULES_NOTE, false);
}

/**
 * The plan as a model wrote it: { items: [{ name, dose, when, why, caution, optional }], note }.
 * Returns null when the answer holds no usable line, so an empty answer never wipes a plan.
 */
export function fromAiSupplements(raw, source, current = emptySupplements()) {
  const lines = Array.isArray(raw?.items) ? raw.items.filter((x) => x && typeof x === 'object') : [];
  const next = settle(hydrateSupplements(current), lines, source, raw?.note || '', true);
  return next.items.length ? next : null;
}

/** Add a line by hand, or change one. A line that was changed by hand becomes the user's own. */
export function saveItem(current, item) {
  const cur = hydrateSupplements(current);
  const line = cleanItem({ ...item, id: item.id || `own-${key(item.name)}` }, 'hand');
  if (!line) return cur;
  const at = cur.items.findIndex((x) => x.id === item.id);
  const others = cur.items.filter((x, i) => i !== at);
  if (others.some((x) => x.id === line.id)) line.id = `${line.id}-${Date.now().toString(36)}`;
  const items = at >= 0 ? cur.items.map((x, i) => (i === at ? { ...x, ...line, why: x.why, caution: x.caution, optional: x.optional } : x)) : [...cur.items, line];
  return { ...cur, items, removed: cur.removed.filter((n) => !sameName(n, line.name)), at: Date.now() };
}

/** Take a line off. Its name is remembered as not wanted, so the coach does not put it back. */
export function removeItem(current, id) {
  const cur = hydrateSupplements(current);
  const gone = cur.items.find((x) => x.id === id);
  if (!gone) return cur;
  return { ...cur, items: cur.items.filter((x) => x.id !== id), removed: [...cur.removed.filter((n) => !sameName(n, gone.name)), gone.name].slice(-30), at: Date.now() };
}

/** The lines in the order they are shown: every day first, then training days, each with its heading. */
export function grouped(items) {
  return GROUPS.map((g) => ({ group: g, items: items.filter((x) => WHEN[x.when].group === g) })).filter((x) => x.items.length);
}

/** One short line for the Plan tab: "Creatine, protein powder and 1 more". */
export function shortList(items) {
  const names = items.map((x) => x.name.replace(/\s*\(.*\)$/, ''));
  if (!names.length) return '';
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** What the model is told about the plan as it stands. */
export function supplementsOut(sup) {
  const cur = hydrateSupplements(sup);
  return {
    body_weight_kg: cur.prefs.weightKg, no_caffeine: cur.prefs.noCaffeine, little_sun: cur.prefs.littleSun, rarely_eats_oily_fish: cur.prefs.littleFish,
    current_plan: cur.items.map((x) => ({ name: x.name, dose: x.dose, when: x.when, ...(x.by === 'hand' ? { added_by_user: true } : {}) })),
    taken_off_by_user: cur.removed,
  };
}
