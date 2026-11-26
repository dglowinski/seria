// The supplement plan: what to take, how much, when and why. The coach writes
// it (a connected model, or the training rules) from a few preferences set
// here and from what was said in the chat. Any line can be changed, added or
// taken off by hand, and the chat changes it too.

import { html, useState, useStore, useSignal, Sheet, NumberInput, toast } from './kit.js';
import * as store from '../store.js';
import { WHEN, NOTICE, grouped, saveItem, removeItem, hydrateSupplements } from '../domain/supplements.js';
import { writeSupplements, isBusy, onBusy } from '../ai/coach.js';
import { aiReady, aiName, sourceName } from '../ai/ai.js';

const PREFS = [
  ['noCaffeine', 'No caffeine', 'Leave caffeine out'],
  ['littleSun', 'Little sun', 'Winter, or days spent indoors'],
  ['littleFish', 'Rarely eat oily fish', 'Salmon, mackerel, sardines less than once a week'],
];

/** Add a line of your own, or change one. */
function ItemSheet({ item, onClose }) {
  const [name, setName] = useState(item?.name || '');
  const [dose, setDose] = useState(item?.dose || '');
  const [when, setWhen] = useState(item?.when || 'any');
  const [sure, setSure] = useState(false);
  const save = () => {
    if (!name.trim()) { toast('Give it a name'); document.getElementById('supp-name')?.focus(); return; }
    store.set({ supplements: saveItem(store.getState().supplements, { id: item?.id, name, dose, when }) });
    toast(item ? 'Changed' : `${name.trim()} added`);
    onClose();
  };
  const remove = () => { store.set({ supplements: removeItem(store.getState().supplements, item.id) }); toast(`${item.name} taken off`); onClose(); };
  return html`<${Sheet} title=${item ? 'Change this line' : 'Add your own'} onClose=${onClose}>
    ${!item && html`<p class="small muted">Something you take already, or want on the list. The coach sees it and leaves it alone.</p>`}
    <label class="field"><span>What</span>
      <input id="supp-name" class="input" value=${name} onInput=${(e) => setName(e.target.value)} placeholder="For example: Magnesium" maxlength="60" autocomplete="off" /></label>
    <label class="field"><span>How much</span>
      <input id="supp-dose" class="input" value=${dose} onInput=${(e) => setDose(e.target.value)} placeholder="For example: 300 mg" maxlength="80" autocomplete="off" /></label>
    <label class="field"><span>When</span>
      <select id="supp-when" class="input" value=${when} onChange=${(e) => setWhen(e.target.value)}>
        ${Object.entries(WHEN).map(([id, w]) => html`<option value=${id}>${w.label}</option>`)}
      </select></label>
    <button class="cta" data-testid="supp-save" onClick=${save}>${item ? 'Save' : 'Add to my plan'}</button>
    ${item && !sure && html`<button class="cta danger" data-testid="supp-remove" onClick=${() => setSure(true)}>Take it off the plan</button>`}
    ${item && sure && html`<div class="note warn small"><b>Take ${item.name} off?</b>The coach will not put it back unless you ask for it. You can add it again by hand any time.
      <div class="chips" style="margin-top:8px"><button class="chip danger" data-testid="supp-remove-yes" onClick=${remove}>Yes, take it off</button><button class="chip" onClick=${() => setSure(false)}>Keep it</button></div></div>`}
  <//>`;
}

export function SuppsScreen() {
  const state = useStore();
  useSignal(onBusy);
  const [sheet, setSheet] = useState(null);
  const [asked, setAsked] = useState(false); // the plan was asked for from this screen
  const sup = hydrateSupplements(state.supplements);
  const busy = isBusy();
  const has = sup.items.length > 0;
  const setPref = (patch) => store.set({ supplements: { ...sup, prefs: { ...sup.prefs, ...patch } } });
  const who = aiReady() ? aiName() : 'the training rules';
  const write = () => { if (!busy) { setAsked(true); writeSupplements(); } };

  return html`<main class="main with-tabs">
    <div class="stack tight"><p class="eyebrow">Supplements</p><h2>${has ? 'Your supplement plan' : 'No supplement plan yet'}</h2>
      ${sup.source && html`<span class="tag" style="align-self:flex-start" data-testid="supp-source">From ${sourceName(sup.source)}</span>`}</div>
    ${!has && html`<p class="muted">A short list of what is worth taking for your training: how much, when and why. Most supplements do nothing, so expect few lines. Set what applies to you below, then have it written.</p>`}
    ${busy && asked && html`<div class="note thinking small" data-testid="supp-busy" role="status"><b><span class="dots" aria-hidden="true"><span></span><span></span><span></span></span>${aiName()} is writing your supplement plan</b>It shows here when it answers.</div>`}

    ${grouped(sup.items).map((g) => html`<section class="stack" data-testid="supp-group">
      <h3>${g.group}</h3>
      ${g.items.map((x) => html`<div class="panel" style="border-radius:16px;padding:14px;gap:6px" data-testid="supp-item" data-id=${x.id}>
        <div class="spread"><h4>${x.name}</h4><span class="chips" style="flex-wrap:nowrap">${x.optional && html`<span class="tag">optional</span>`}${x.by === 'hand' && html`<span class="tag">yours</span>`}</span></div>
        <p><b data-testid="supp-dose">${x.dose || 'Dose not set'}</b> <span class="muted small">· ${WHEN[x.when].label.toLowerCase()}</span></p>
        ${x.why && html`<p class="small">${x.why}</p>`}
        ${x.caution && html`<p class="small muted" data-testid="supp-caution">${x.caution}</p>`}
        <div class="chips"><button class="chip" data-testid="supp-edit" aria-label=${`Change ${x.name}`} onClick=${() => setSheet({ item: x })}>Change</button></div>
      </div>`)}
    </section>`)}
    ${has && sup.note && html`<p class="small muted" data-testid="supp-note">${sup.note}</p>`}

    <section class="stack" data-testid="supp-prefs">
      <div class="stack tight"><h3>About you</h3>
        <p class="small muted">The coach writes the plan from these. They are preferences, not switches: say more in the chat, such as what you take already or what you will not take.</p></div>
      <label class="field"><span>Body weight in kg, for the doses (optional)</span>
        <${NumberInput} id="supp-weight" wide value=${sup.prefs.weightKg} min=${30} onChange=${(v) => setPref({ weightKg: v > 250 ? null : Math.round(v * 10) / 10 })} label="Body weight in kg" placeholder="kg" /></label>
      ${PREFS.map(([k, label, hint]) => html`<div class="row">
        <span class="stack tight"><b>${label}</b><span class="sub">${hint}</span></span>
        <button class=${`chip ${sup.prefs[k] ? 'on' : ''}`} role="switch" aria-checked=${!!sup.prefs[k]} aria-label=${label} data-testid=${`supp-pref-${k}`} onClick=${() => setPref({ [k]: !sup.prefs[k] })}>${sup.prefs[k] ? 'Yes' : 'No'}</button>
      </div>`)}
    </section>

    <button class="cta" data-testid="supp-write" disabled=${busy} onClick=${write}>${has || sup.source ? `Have ${who} go through it again` : `Have ${who} write it`}</button>
    <button class="cta ghost" data-testid="supp-add" onClick=${() => setSheet({ item: null })}>Add your own</button>
    <p class="small muted">Or just tell the coach: <a class="link" href="#coach">"I already take magnesium", "no caffeine", "why creatine?"</a></p>
    <p class="note small" data-testid="supp-notice">${NOTICE}</p>
    <p class="small muted">The doses come from the <a class="link" href="#rules">training rules</a>, which name their sources.</p>
    ${sheet && html`<${ItemSheet} item=${sheet.item} onClose=${() => setSheet(null)} />`}
  </main>`;
}
