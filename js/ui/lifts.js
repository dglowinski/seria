// The history of one exercise, and of one machine: every time it was done,
// with the sets, the best set, and a small chart of how the strongest set of
// each workout has moved, in weight and in reps. Shown as a screen of its own from the History and
// Equipment tabs, and as a sheet during a workout, so the workout stays put.
//
// It stays out of the way: one line ("Last time: ...") where an exercise is
// shown, and the full history a tap away. With nothing on record, nothing shows.

import { html, useState, useStore, Sheet, go, plural } from './kit.js';
import { exerciseHistory, historyStats, historySeries, machineHistory, exercisesOnRecord, machinesOnRecord } from '../domain/records.js';
import { fmtLoadShort, num } from '../domain/planner.js';
import { equipmentList, exerciseById } from '../domain/catalog.js';

const FEW = 6; // workouts listed before "Show all"
const POINTS = 30; // the chart shows at most this many, the newest

const thisYear = new Date().getFullYear();
export const day = (ts) => new Date(ts).toLocaleDateString('en-GB', new Date(ts).getFullYear() === thisYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });

/** The weight of a set, in the exercise's own unit: "40 kg", "setting 7", "+5 kg", or nothing for plain bodyweight. */
const loadText = (loadType, load) => (loadType === 'bodyweight' ? (load ? `+${num(load)} kg` : '') : load == null ? '' : fmtLoadShort(loadType, load));

/** The sets of one workout in a line: "8, 8, 7 × 40 kg", or "8 × 40 kg · 8, 7 × 37.5 kg" when the weight changed. */
export function setsText(entry) {
  return entry.groups.map((g) => {
    const w = loadText(entry.loadType, g.load);
    return `${g.reps.join(', ')}${w ? (entry.loadType === 'bodyweight' ? ` reps ${w}` : ` × ${w}`) : ' reps'}`;
  }).join(' · ');
}

/** One set as "40 kg × 8" or "12 reps". */
const topText = (loadType, top, by) => (by === 'reps' ? `${top.reps} reps` : `${loadText(loadType, top.load)} × ${top.reps}`);

/** How it moved against the time before: "+2.5 kg" on the strongest set, or "+1 rep" in all at the same weight. */
function deltaText(entry) {
  const d = entry.delta;
  if (!d) return '';
  const sign = (n) => (n > 0 ? '+' : '−');
  if (d.load) return `${sign(d.load)}${num(Math.abs(d.load))}${entry.loadType === 'machine' ? '' : ' kg'}`;
  return `${sign(d.reps)}${Math.abs(d.reps)} rep${Math.abs(d.reps) === 1 ? '' : 's'}`;
}

/**
 * The strongest set of each workout over time. An exercise with a weight gets
 * two small charts on one time line: the weight above, the reps of that set
 * below, each with its own scale. So a month of adding reps at one weight shows
 * as a climb, not as a flat line. An exercise without a weight has the reps
 * alone. One series each, so the captions name them and there is no legend.
 * Touch or point at the chart to read a workout; the list under it holds every
 * number.
 */
function Chart({ series, entries, loadType, by }) {
  const pts = series.slice(-POINTS);
  const [pick, setPick] = useState(pts.length - 1);
  if (pts.length < 2) return null;
  const both = by === 'load'; // weight above, reps below
  const W = 320; const L = 10; const R = 10; const T = 22;
  const A = 86; // height of the upper chart's plot
  const GAP = 34; // room between the two for the lower one's label
  // Each chart says its range once, above its top line, where no point can sit: the top line is the high end, the bottom line the low end.
  const Bh = both ? 40 : 0; // height of the lower chart's plot
  const H = T + A + (both ? GAP + Bh : 0) + 24;
  const span = (list) => [Math.min(...list), Math.max(...list)];
  const [lo, hi] = span(pts.map((p) => p.value));
  const [rlo, rhi] = span(pts.map((p) => p.reps));
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const scale = (top, height, min, max) => (v) => (max === min ? top + height / 2 : top + ((max - v) * height) / (max - min));
  const y = scale(T, A, lo, hi);
  const topB = T + A + GAP;
  const yr = scale(topB, Bh, rlo, rhi);
  const at = Math.min(pick, pts.length - 1);
  const sel = pts[at];
  const entry = entries.find((e) => e.at === sel.at);
  const unit = (v) => (by === 'reps' ? `${v} reps` : loadText(loadType, v) || `${num(v)}`);
  const r = (i) => (i === at ? 5.5 : pts.length > 16 ? 3 : 4);
  const near = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    setPick(Math.min(pts.length - 1, Math.max(0, Math.round(((px - L) / (W - L - R)) * (pts.length - 1)))));
  };
  const first = pts[0]; const last = pts[pts.length - 1];
  const label = `Strongest set of each workout, ${pts.length} workouts: from ${topText(loadType, first, by)} on ${day(first.at)} to ${topText(loadType, last, by)} on ${day(last.at)}`;
  return html`<figure class="chart" data-testid="lift-chart">
    <figcaption class="small muted">Strongest set of each workout${both ? ': weight above, reps below' : ''}${series.length > pts.length ? `, the last ${pts.length}` : ''}</figcaption>
    <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${label} onPointerDown=${near} onPointerMove=${near}>
      <line class="chart-grid" x1=${L} x2=${W - R} y1=${y(hi)} y2=${y(hi)} />
      ${hi !== lo && html`<line class="chart-grid" x1=${L} x2=${W - R} y1=${y(lo)} y2=${y(lo)} />`}
      <text class="chart-text" data-testid="lift-chart-range" x=${L} y=${y(hi) - 6}>${hi === lo ? unit(hi) : `${unit(lo)} to ${unit(hi)}`}</text>
      ${both && html`
        <line class="chart-grid" x1=${L} x2=${W - R} y1=${yr(rhi)} y2=${yr(rhi)} />
        ${rhi !== rlo && html`<line class="chart-grid" x1=${L} x2=${W - R} y1=${yr(rlo)} y2=${yr(rlo)} />`}
        <text class="chart-text" data-testid="lift-chart-reps" x=${L} y=${yr(rhi) - 6}>${rhi === rlo ? `${rhi} reps` : `${rlo} to ${rhi} reps`}</text>`}
      <text class="chart-text" x=${W - R} y=${H - 4} text-anchor="end">${day(last.at)}</text>
      <text class="chart-text" x=${L} y=${H - 4}>${day(first.at)}</text>
      <line class="chart-mark" x1=${x(at)} x2=${x(at)} y1=${T - 6} y2=${H - 18} />
      <polyline class="chart-line" points=${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')} />
      ${pts.map((p, i) => html`<circle class="chart-dot" cx=${x(i)} cy=${y(p.value)} r=${r(i)} />`)}
      ${both && html`<polyline class="chart-line" points=${pts.map((p, i) => `${x(i).toFixed(1)},${yr(p.reps).toFixed(1)}`).join(' ')} />
        ${pts.map((p, i) => html`<circle class="chart-rep" cx=${x(i)} cy=${yr(p.reps)} r=${r(i)} />`)}`}
    </svg>
    <p class="small" data-testid="lift-chart-read" aria-live="polite"><b>${day(sel.at)}</b> <span class="muted">·</span> ${topText(loadType, sel, by)}${entry && entry.sets.length > 1 ? html` <span class="muted">· all sets: ${setsText(entry)}</span>` : ''}</p>
  </figure>`;
}

/**
 * Everything on record for one exercise.
 * @param {object} props
 * @param {string} props.exerciseId
 * @param {string} [props.skip] a session to leave out: the workout in progress
 * @param {boolean} [props.links] rows open the workout they come from
 */
export function ExerciseHistory({ exerciseId, skip = null, links = false }) {
  const state = useStore();
  const [all, setAll] = useState(false);
  const entries = exerciseHistory(state.sessions, exerciseId, { skip });
  const stats = historyStats(entries);
  if (!stats) return html`<p class="note small" data-testid="lift-empty">Nothing on record yet. It shows up here after the first workout with it.</p>`;
  const rows = all ? entries : entries.slice(0, FEW);
  return html`<div class="stack" data-testid="lift-history">
    <div class="metrics">
      <div><strong data-testid="lift-times">${stats.times}</strong><small>${stats.times === 1 ? 'workout' : 'workouts'}, since ${day(stats.first)}</small></div>
      <div><strong data-testid="lift-best">${topText(stats.loadType, stats.best, stats.by)}</strong><small>best set, ${day(stats.best.at)}</small></div>
    </div>
    <${Chart} series=${historySeries(entries)} entries=${entries} loadType=${stats.loadType} by=${stats.by} />
    <div class="stack tight" data-testid="lift-rows">
      ${rows.map((e) => {
        const body = html`<span class="stack tight grow"><b>${setsText(e)}</b>
          <span class="sub">${day(e.at)} · ${e.title}${e.planned ? ` · plan ${e.planned.sets} × ${e.planned.reps}${loadText(e.loadType, e.planned.load) ? ` ${e.loadType === 'bodyweight' ? '' : 'at '}${loadText(e.loadType, e.planned.load)}` : ''}` : ''}${e.swappedFrom ? ` · swapped in for ${e.swappedFrom}` : ''}${e.added ? ' · added by hand' : ''}${e.optional ? ' · optional extra' : ''}</span></span>
          ${e.delta && html`<span class=${`tag ${(e.delta.load || e.delta.reps) > 0 ? 'good' : ''}`}>${deltaText(e)}</span>`}`;
        return links ? html`<button class="row" data-testid="lift-row" onClick=${() => go('session', e.sessionId)}>${body}</button>`
          : html`<div class="row" data-testid="lift-row">${body}</div>`;
      })}
    </div>
    ${entries.length > FEW && html`<button class="cta ghost" data-testid="lift-all" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? 'Show fewer' : `Show all ${entries.length} workouts`}</button>`}
  </div>`;
}

/** The history as a sheet, for the workout screen. */
export function HistorySheet({ exerciseId, name, skip, onClose }) {
  return html`<${Sheet} title=${`${name}: history`} onClose=${onClose}>
    <${ExerciseHistory} exerciseId=${exerciseId} skip=${skip} />
  <//>`;
}

/**
 * One quiet line where an exercise is shown: what was done the last time, and
 * the way to the whole history. Nothing at all with no history.
 */
export function LastTime({ sessions, exerciseId, skip = null, onOpen }) {
  const entries = exerciseHistory(sessions, exerciseId, { skip });
  if (!entries.length) return null;
  const e = entries[0];
  return html`<div class="past" data-testid="last-time">
    <div class="spread"><span><span class="past-title">Last time, ${day(e.at)}:</span> ${setsText(e)}</span>
      <button class="past-more" data-testid="open-history" aria-label="See the whole history of this exercise" onClick=${onOpen}>History${entries.length > 1 ? ` (${entries.length})` : ''}</button></div>
  </div>`;
}

/** The screen for one exercise, reached from the History tab and from a session of the plan. */
export function LiftScreen({ exerciseId }) {
  const state = useStore();
  const name = exerciseById(state.equipment, exerciseId)?.name || exercisesOnRecord(state.sessions).find((x) => x.exerciseId === exerciseId)?.name || 'Exercise';
  return html`<main class="main with-tabs">
    <div class="stack tight"><p class="eyebrow">History · exercise</p><h2 data-testid="lift-name">${name}</h2></div>
    <${ExerciseHistory} exerciseId=${exerciseId} links />
  </main>`;
}

/** The screen for one machine: what was done on it. One exercise shows in full; several are listed, each a tap away. */
export function GearScreen({ equipmentId }) {
  const state = useStore();
  const item = equipmentList(state.equipment).find((x) => x.id === equipmentId);
  const h = machineHistory(state.sessions, state.equipment, equipmentId);
  if (!item) return html`<main class="main with-tabs"><p class="muted">That machine is not on your list any more.</p><a class="link" href="#history-machines">Back to the machines</a></main>`;
  return html`<main class="main with-tabs">
    <div class="stack tight"><p class="eyebrow">History · ${item.kind === 'basic' ? 'equipment' : 'machine'}</p><h2 data-testid="gear-name">${item.name}</h2>
      ${h.entries.length > 0 && html`<p class="muted" data-testid="gear-summary">Used in ${plural(h.workouts, 'workout')}, last on ${day(h.last)}.${h.exercises.length > 1 ? ` ${h.exercises.length} exercises use it.` : ''}</p>`}</div>
    ${!h.entries.length && html`<p class="note small" data-testid="gear-empty">Nothing on record yet. It shows up here after the first workout that uses it.</p>`}
    ${h.exercises.length === 1 && html`<h3>${h.exercises[0].name}</h3><${ExerciseHistory} exerciseId=${h.exercises[0].exerciseId} links />`}
    ${h.exercises.length > 1 && html`<div class="stack" data-testid="gear-exercises">
      ${h.exercises.map((x) => html`<${LiftRow} x=${x} />`)}
    </div>
    <div class="stack tight" data-testid="gear-recent">
      <h3>Latest on it</h3>
      ${h.entries.slice(0, 8).map((e) => html`<button class="row" data-testid="lift-row" onClick=${() => go('session', e.sessionId)}>
        <span class="stack tight grow"><b>${e.name}</b><span class="sub">${day(e.at)} · ${setsText(e)}</span></span>
        ${e.delta && html`<span class=${`tag ${(e.delta.load || e.delta.reps) > 0 ? 'good' : ''}`}>${deltaText(e)}</span>`}</button>`)}
    </div>`}
  </main>`;
}

/** One exercise in a list: how often, and what was done last. */
function LiftRow({ x }) {
  return html`<button class="row" data-testid="lift-link" data-id=${x.exerciseId} onClick=${() => go('lift', x.exerciseId)}>
    <span class="stack tight grow"><b>${x.name}</b><span class="sub">${x.times === 1 ? 'Once' : `${x.times} times`} · last ${day(x.last)}: ${setsText(x.lastEntry)}</span></span>
    <span class="accent">Open</span></button>`;
}

/** Every exercise on record, for the History tab. */
export function LiftList() {
  const state = useStore();
  const [q, setQ] = useState('');
  const all = exercisesOnRecord(state.sessions);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((x) => words.every((w) => x.name.toLowerCase().includes(w)));
  return html`<div class="stack" data-testid="lift-list">
    ${all.length > 8 && html`<input id="lift-search" class="input" type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Search exercises" aria-label="Search exercises" autocomplete="off" />`}
    ${list.map((x) => html`<${LiftRow} x=${x} />`)}
    ${!list.length && html`<p class="note small">${all.length ? 'No exercise on record matches that.' : 'No exercise on record yet.'}</p>`}
  </div>`;
}

/** Every piece of equipment with something on record, for the History tab. */
export function GearList() {
  const state = useStore();
  const list = machinesOnRecord(state.sessions, state.equipment);
  return html`<div class="stack" data-testid="gear-list">
    ${list.map((m) => html`<button class="row" data-testid="gear-link" data-id=${m.id} onClick=${() => go('gear', m.id)}>
      <span class="stack tight grow"><b>${m.name}</b><span class="sub">${m.exercises.length === 1 ? m.exercises[0].name : plural(m.exercises.length, 'exercise')} · ${m.times === 1 ? 'once' : `${m.times} times`} · last ${day(m.last)}</span></span>
      <span class="accent">Open</span></button>`)}
    ${!list.length && html`<p class="note small">Nothing on record yet for the equipment on your list.</p>`}
  </div>`;
}

/** Does this piece of equipment have anything on record? For the link on the Equipment tab. */
export const hasGearHistory = (state, id) => machineHistory(state.sessions, state.equipment, id).entries.length > 0;
