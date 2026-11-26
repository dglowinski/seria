// Checks the published app at its real address, in a phone-sized headless Chrome.
//   node scripts/check-live.mjs [url]
// Writes report/live-check.json. Needs Google Chrome and a network connection.
import { chromium, devices } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const URL_ = (process.argv[2] || 'https://dglowinski.github.io/seria/').replace(/\/?$/, '/');
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail: ok ? '' : String(detail) }); console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${ok || !detail ? '' : `  (${detail})`}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });

try {
  const res = await page.goto(URL_, { waitUntil: 'load' });
  check('the address answers over HTTPS', res.ok() && page.url().startsWith('https://'), `${res.status()} ${page.url()}`);
  await page.getByRole('heading', { name: /No plan yet/ }).waitFor({ timeout: 15000 });
  check('the app starts on the plan screen', true);

  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  const dims = await page.evaluate(async (icons) => Promise.all(icons.map((i) => new Promise((done) => { const im = new Image(); im.onload = () => done(`${im.naturalWidth}`); im.onerror = () => done('broken'); im.src = i.src; }))), manifest.icons);
  check('install files: manifest in standalone mode, icons load', manifest.display === 'standalone' && dims.join() === '192,512,512', `${manifest.display} ${dims.join()}`);

  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  const real = installabilityErrors.filter((e) => e.errorId !== 'in-incognito'); // the test browser has no profile; a phone does
  check('Chrome finds nothing that blocks "Install app"', real.length === 0, JSON.stringify(real));

  const sw = await page.evaluate(async () => (await fetch('sw.js', { cache: 'no-store' })).text());
  const version = (sw.match(/const VERSION = '([^']+)'/) || [])[1];
  check('the offline cache is stamped with the release it came from', /^seria-[0-9a-f]{8}$/.test(version), version);

  const leaked = await page.evaluate(async () => {
    const out = [];
    for (const f of ['README.md', 'package.json', 'tests/domain.test.js', 'seria-design.html', 'report/report.html', 'scripts/serve.mjs']) {
      const r = await fetch(f, { cache: 'no-store' });
      if (r.ok) out.push(f);
    }
    return out;
  });
  check('only the app is published, not tests, scripts or the report', leaked.length === 0, leaked.join(', '));

  const sdk = await page.evaluate(async () => { const r = await fetch('vendor/anthropic-sdk.js'); return r.ok && Number(r.headers.get('content-length') || 1) > 0; });
  check('the Claude SDK file is there for when a key is added', sdk);
  // Asked for while still online: the SDK files are fetched on first use, not kept for offline.
  check('the OpenAI SDK file is there too', await page.evaluate(async () => (await fetch('vendor/openai-sdk.js')).ok));

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('seria-')), null, { timeout: 20000 });
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  check('the offline worker is running', await page.evaluate(() => !!navigator.serviceWorker.controller));

  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { name: /No plan yet/ }).waitFor({ timeout: 15000 });
  // Still offline: describe the gym in free text; the built-in reader saves it.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Equipment' }).click();
  await page.getByTestId('add-machine').click();
  await page.fill('#gym-text', 'These are from Technogym: lat pulldown and leg press. Also a hip abductor. No barbell.');
  await page.getByTestId('read-gym').click();
  await page.getByTestId('gym-result').waitFor({ timeout: 8000 });
  const eq = await page.evaluate(() => JSON.parse(localStorage.getItem('seria.state.v1')).equipment);
  check('offline, a typed description of the gym is read and saved', eq.items.lat_pulldown === true && eq.items.leg_press === true && eq.items.barbell === false && eq.custom.length === 1 && eq.custom[0].pattern === 'glute', JSON.stringify(eq));
  check('offline, a named maker is noted on its machines', eq.details?.leg_press?.vendor === 'Technogym' && eq.details?.lat_pulldown?.basis === 'stated' && Object.keys(eq.details).length === 2, JSON.stringify(eq.details));

  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Plan' }).click();
  await page.getByRole('button', { name: 'Talk to the coach' }).click();
  await page.fill('#coach-input', "I want to build strength. I've trained for a year. Mondays, Wednesdays and Fridays, 50 minutes.");
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText(/movements you want to skip/).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'No, nothing' }).click();
  await page.getByTestId('build-plan').click();
  await page.getByTestId('open-plan').click();
  await page.getByRole('heading', { name: 'Your plan' }).waitFor({ timeout: 8000 });
  const made = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('seria.state.v1')).plan; return `${p.perWeek}/${p.days.length}/${p.days.map((d) => d.restAfter).join('')}`; });
  check('with the network off it still starts and builds a plan: sessions with rest days, no fixed weekdays', made === '3/6/112112', made);
  const extras = await page.evaluate(() => JSON.parse(localStorage.getItem('seria.state.v1')).plan.days.map((d) => (d.optional || []).length));
  check('every session lists optional extras for the end, and the next one names them', extras.length === 6 && extras.every((n) => n >= 1 && n <= 2) && /^Optional at the end: \w/.test(await page.getByTestId('up-next-optional').textContent().catch(() => '')), extras.join());
  check('the plan reads as a list with one "Train now" button', (await page.getByTestId('rest-gap').count()) === 5 && (await page.getByTestId('train-now').textContent()).trim() === 'Train now');

  // Pairs: one switch on the plan; the saved plan follows.
  await page.getByTestId('pairs-toggle').click();
  const paired = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('seria.state.v1')); return [s.profile.pairs, s.plan.days.filter((d) => d.exercises.some((x) => x.pair)).length]; });
  check('exercises can be paired to save time with one switch on the plan', paired[0] === true && paired[1] >= 4 && (await page.getByTestId('pairs-toggle').getAttribute('aria-checked')) === 'true', paired.join());

  // One full set, still offline. First the offer to enter the missing weights, with a step of 1 typed by hand.
  await page.getByTestId('train-now').click();
  await page.getByTestId('weights-first').waitFor({ timeout: 5000 });
  const offered = (await page.getByTestId('weights-first-count').textContent()).trim();
  await page.fill('#first-weight', '20');
  await page.getByTestId('first-step-other').click();
  await page.locator('#first-step-value').pressSequentially('1', { delay: 60 });
  await sleep(250);
  const stepKept = (await page.inputValue('#first-step-value')) === '1';
  await page.getByTestId('weights-first-save').click();
  await page.waitForFunction(() => /^2 of/.test(document.querySelector('[data-testid=weights-first-count]')?.textContent || ''), null, { timeout: 5000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('seria.state.v1')).weights.db_bench_press);
  check('starting a session offers to enter the missing weights first, and a step of 1 can be typed', /^1 of \d+$/.test(offered) && stepKept && saved?.value === 20 && saved?.step === 1, `${offered} ${JSON.stringify(saved)}`);
  await page.getByTestId('weights-skip').click();
  const main = page.getByTestId('main-action');
  await main.waitFor();
  // The exercise that is up is shown by the figure in 3D, from the offline copy: nothing can be fetched now.
  const in3d = await page.waitForFunction(() => document.querySelector('[data-testid=motion]')?.dataset.three === '1' && document.querySelector('[data-testid=motion]').dataset.on === '1', null, { timeout: 12000 }).then(() => true, () => false);
  // The share of the picture that is bright: the figure's skin, shorts and shoes, not the dark floor. Asked again until a frame has been drawn.
  const brightShare = () => page.getByTestId('motion').locator('canvas').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] + d[i + 1] + d[i + 2] > 380) n++; return n / (d.length / 4); });
  let lit = 0;
  for (let i = 0; in3d && i < 40 && lit <= 0.004; i++) { lit = await brightShare(); if (lit <= 0.004) await sleep(100); }
  const drawingSeen = (await page.getByTestId('motion').getAttribute('data-move').catch(() => '')) === 'bench_db' && in3d && lit > 0.004;
  // Tapped, it opens large and can be turned.
  await page.getByTestId('motion').click();
  const big = page.getByTestId('motion-big');
  const opened = await big.waitFor({ timeout: 5000 }).then(() => true, () => false);
  let turned = false;
  if (opened) {
    const box = await big.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2, { steps: 6 }); await page.mouse.up();
    turned = Math.abs(Number(await big.getAttribute('data-turn'))) > 40;
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  }
  // A station that is taken, and work added by hand, all with the network off.
  await page.getByTestId('busy').click();
  const busyOk = await page.getByTestId('swap-other').isVisible() && (await page.getByTestId('busy-optional').count()) === 1;
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('more').click();
  const canAdd = (await page.getByTestId('add-set').count()) >= 1 && (await page.getByTestId('add-exercise').count()) === 1;
  await page.getByTestId('add-set').first().click();
  const extraSets = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('seria.state.v1')); const w = s.sessions.find((x) => x.id === s.activeSessionId); return w.exercises[w.cursor.ex].sets.filter((x) => x.extra).length; });
  const words = [(await page.getByTestId('now-word').textContent()).trim()];
  for (const label of ['Start set', 'Finish set']) {
    await page.waitForFunction((l) => document.querySelector('[data-testid=main-action]')?.textContent.trim() === l, label, { timeout: 5000 });
    if (label === 'Finish set') words.push((await page.getByTestId('now-word').textContent()).trim());
    await main.click();
  }
  check('the band at the top of the workout says what to do: "Ready", then "Train" while the set runs', words.join() === 'Ready,Train', words.join());
  check('offline, the workout shows the first exercise done by the figure in 3D, playing', drawingSeen, `3d ${in3d} lit ${lit}`);
  check('a tap opens the figure large, and a drag turns it around', opened && turned);
  check('"Machine busy?" offers an optional extra in the meantime, and any other exercise or machine', busyOk);
  check('a set can be added by hand during the workout', canAdd && extraSets === 1, `${canAdd} ${extraSets}`);
  await page.getByTestId('rest-timer').waitFor({ timeout: 5000 });
  await page.reload();
  await page.getByTestId('rest-timer').waitFor({ timeout: 15000 });
  check('a set can be logged offline with one tap and survives a reload mid-rest', /^\d\d:\d\d$/.test((await page.getByTestId('rest-timer').textContent()).trim()) && (await page.getByTestId('last-set').count()) === 1);
  check('the workout shows a small clock for the whole session', /^\d\d:\d\d$/.test((await page.getByTestId('total-time').textContent().catch(() => '')).trim()), await page.getByTestId('total-time').textContent().catch(() => 'no clock'));
  // The list of exercises: a finished one opens from it, so its sets can be corrected at any time.
  await page.getByTestId('progress').click();
  const rowsSeen = await page.getByTestId('overview-row').count();
  check('the list of exercises in a workout opens, with a row for each', rowsSeen >= 3 && /A finished one opens/.test(await page.getByRole('dialog').textContent()), String(rowsSeen));
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  check('the new screens are in the release: weights, activities, the long view, optional extras, pairs, the model thinking', await page.evaluate(async () => {
    const [w, p] = await Promise.all([fetch('js/ui/weights.js').then((r) => r.text()), fetch('js/ui/plan.js').then((r) => r.text())]);
    const k = await fetch('js/ui/workout.js').then((r) => r.text());
    return w.includes('What you lift now') && p.includes('Log another activity') && p.includes('The long view') && k.includes('Feel like a bit more?')
      && p.includes('Build a plan made for supersets') && p.includes('is thinking') && w.includes('Weights for this session');
  }));

  // A rebuild, still offline: asked for in words, built from what is on record, and it can be put back.
  await page.getByRole('button', { name: 'End workout' }).click();
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await page.getByRole('heading', { name: 'Workout saved' }).waitFor({ timeout: 8000 });
  const read = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('seria.state.v1')); return { id: s.plan.id, before: s.planBefore?.plan?.id || null, version: s.plan.version, said: s.chat[s.chat.length - 1], note: s.plan.lastUpdate?.text || '' }; });
  const was = await read();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Coach' }).click();
  await page.fill('#coach-input', 'Please regenerate my plan');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByTestId('restore-plan').waitFor({ timeout: 8000 }); // said in the chat, built at once: no button
  const now = await read();
  check('asking the coach for a new plan in the chat builds one with no button, says which session is next, and keeps the old plan', now.id !== was.id && now.before === was.id && now.version === was.version + 1
    && now.said.kind === 'plan' && now.said.replaced === true && / is next\.| starts with /.test(now.said.text) && now.note.length > 20, JSON.stringify(now));
  await page.getByTestId('restore-plan').click();
  const back = await read();
  check('"Put the old plan back" undoes the rebuild', back.id === was.id && back.before === null && (await page.getByTestId('restore-plan').count()) === 0, JSON.stringify(back));
  check('the release is version 1.12.0, and the coach is sent the workouts on record and where the cycle stands', await page.evaluate(async () => {
    const [v, p, s] = await Promise.all(['js/ui/prefs.js', 'js/ai/prompts.js', 'js/domain/schedule.js'].map((f) => fetch(f).then((r) => r.text())));
    return v.includes("APP_VERSION = '1.12.0'") && p.includes('plan_being_replaced') && p.includes('recent_workouts: done.slice') && p.includes('rebuild_plan')
      && p.includes('where_the_cycle_stands') && p.includes('never swap one for variety alone') && s.includes('export function cycleNext')
      && p.includes('you are the coach: you decide what the training is') && p.includes('superset_with_next');
  }));
  check('the release has what 1.10 added: catch-up with the records, the whole plan after every workout, the abdominal machine, a move for every exercise', await page.evaluate(async () => {
    const [g, p, c, m] = await Promise.all(['js/domain/progression.js', 'js/ai/prompts.js', 'js/domain/catalog.js', 'js/domain/moves.js'].map((f) => fetch(f).then((r) => r.text())));
    return g.includes('export function catchUp') && p.includes('Second, the whole plan.') && p.includes('weekly_sets_in_the_plan') && c.includes("id: 'ab_machine'") && c.includes('Life Fitness')
      && m.includes('export const MOVES') && m.includes('export function moveFor');
  }));
  await context.setOffline(false);
  check('the release has what 1.11 added: the exercises in 3D, the modelled figure, and the flat drawings to fall back on', await page.evaluate(async () => {
    const [m3, st, mo, sw, pr] = await Promise.all(['js/domain/moves3d.js', 'js/ui/stage3d.js', 'js/ui/motion.js', 'sw.js', 'js/ui/prefs.js'].map((f) => fetch(f).then((r) => r.text())));
    const fig = await fetch('assets/figure.bin').then((r) => r.arrayBuffer());
    const kit = await fetch('vendor/three-kit.js');
    return m3.includes('export function scene3') && st.includes('export function openStage') && mo.includes('function Drawing(') && mo.includes('function Figure(') && sw.includes("'assets/figure.bin'") && pr.includes('pref-3d')
      && fig.byteLength > 100000 && String.fromCharCode(...new Uint8Array(fig, 0, 4)) === 'SFIG' && kit.ok;
  }));
  check('the release has what 1.12 added: history by exercise and machine, the supplement plan with its rules, a finished exercise that opens, the workout clock', await page.evaluate(async () => {
    const [rec, sup, li, su, wo, sw, ru, pr] = await Promise.all(['js/domain/records.js', 'js/domain/supplements.js', 'js/ui/lifts.js', 'js/ui/supps.js', 'js/ui/workout.js', 'sw.js', 'js/domain/rules.js', 'js/ai/prompts.js'].map((f) => fetch(f).then((r) => r.text())));
    return rec.includes('export function exerciseHistory') && rec.includes('export function machineHistory') && sup.includes('export function buildSupplements') && li.includes('export function LiftScreen')
      && su.includes('export function SuppsScreen') && wo.includes('data-testid="total-time"') && wo.includes('look-set') && sw.includes("'js/ui/supps.js'") && ru.includes("id: 'SUP-2'") && ru.includes('kreider2017')
      && pr.includes('supplement_plan: supplementsOut(supplements)');
  }));
  // Back online: the offline worker's own file is not kept in the offline copy, so it is read from the network.
  check('a new release loads by itself, and is fetched past the browser cache', await page.evaluate(async () => {
    const [a, w] = await Promise.all(['js/app.js', 'sw.js'].map((f) => fetch(f).then((r) => r.text())));
    return a.includes("addEventListener('controllerchange'") && w.includes("cache: 'reload'") && w.includes("cache: 'no-cache'");
  }));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Plan' }).click();
  check('the plan screen shows the version that is running', (await page.getByTestId('app-version').textContent().catch(() => '')).trim() === 'Seria 1.12.0');
  // Progress in the exercise box: nothing while the target has not moved, then a step once the weight goes up.
  await page.getByTestId('plan-session').filter({ hasText: 'Upper body A' }).first().click();
  await page.getByTestId('start-day').waitFor({ timeout: 8000 });
  const box = page.getByTestId('day-exercise').first();
  const quiet = (await box.getByTestId('past').count()) === 0;
  // Every exercise in the preview has its picture in 3D: still in the list, playing once it is opened large.
  const pics = await page.getByTestId('day-exercise').count() === await page.locator('[data-testid=day-exercise] [data-testid=motion][data-three="1"]').count();
  const still = (await box.getByTestId('motion').getAttribute('data-on')) === '0';
  await box.getByTestId('motion').click();
  const large = page.getByTestId('motion-big');
  const plays = await page.waitForFunction(() => document.querySelector('[data-testid=motion-big]')?.dataset.on === '1', null, { timeout: 5000 }).then(() => true, () => false);
  check('every exercise in the session preview has a 3D picture of how it is done: still in the list, playing when opened large', pics && still && plays && (await large.getAttribute('data-move')) === 'bench_db');
  if (plays) await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await box.getByTestId('edit-weight').click();
  await page.fill('#weight-value', '22');
  await page.getByTestId('weight-save').click();
  await box.getByTestId('past').waitFor({ timeout: 5000 }).catch(() => {});
  check('an exercise box shows its progress: nothing until the target moves, then the step, with what changed', quiet && (await box.getByTestId('past-row').count()) === 1 && /^Progress: the last step/.test(await box.getByTestId('past').textContent())
    && /20 → 22 kg\s*\+2 kg$/.test((await box.getByTestId('past-row').first().textContent()).replace(/\s+/g, ' ')), await box.textContent().catch(() => 'no box'));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Plan' }).click();
  check('the Plan tab has a "Rebuild plan" button', /^Rebuild plan/.test(await page.getByTestId('rebuild-plan').textContent().catch(() => '')));
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  check('supersets can be switched in Settings too, and the plan built since is made for them', (await page.locator('#pref-pairs').getAttribute('aria-checked').catch(() => null)) === 'true'
    && /Supersets/.test(await page.locator('main').textContent()));
  check('Settings has the switch between the 3D figure and the flat drawings, on', (await page.locator('#pref-3d').getAttribute('aria-checked').catch(() => null)) === 'true');
  // The supplement plan: written by the training rules here, since no model is connected.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Plan' }).click();
  await page.getByTestId('supps-link').click();
  await page.getByTestId('supp-write').click();
  await page.getByTestId('supp-item').first().waitFor({ timeout: 5000 }).catch(() => {});
  check('the Plan tab leads to the supplement plan, which is written in one tap and says it is not medical advice', (await page.getByTestId('supp-item').count()) >= 2
    && /Creatine monohydrate/.test(await page.getByTestId('supp-item').first().textContent().catch(() => '')) && /not medical advice/.test(await page.getByTestId('supp-notice').textContent().catch(() => '')));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'History' }).click();
  const doneAny = await page.evaluate(() => JSON.parse(localStorage.getItem('seria.state.v1')).sessions.some((x) => x.status === 'done' && x.kind !== 'activity'));
  await page.getByText(doneAny ? 'Exercises' : 'Nothing logged yet').first().waitFor({ timeout: 5000 }).catch(() => {});
  const views = await page.getByTestId('history-views').count();
  check('History offers its three views once a workout is on record', views === (doneAny ? 1 : 0), `${views} ${doneAny}`);
  check('no script errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('the check ran to the end', false, String(e.message).split('\n')[0]);
}
await browser.close();

const failed = results.filter((r) => !r.ok).length;
const out = { url: URL_, ranAt: new Date().toISOString(), browser: 'Google Chrome (headless), Pixel 7 profile', total: results.length, passed: results.length - failed, results };
writeFileSync(fileURLToPath(new URL('../report/live-check.json', import.meta.url)), `${JSON.stringify(out, null, 2)}\n`);
console.log(`\n${out.passed} of ${out.total} live checks passed at ${URL_}`);
process.exit(failed ? 1 : 0);
