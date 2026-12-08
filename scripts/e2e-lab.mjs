// End-to-end test of the IN-PERSON version (researchers' laptop, no server) in headless Chrome.
// Builds the app, serves the production build locally and drives the lab screen:
// calibration → locked pilot/main → demo session (practice + main trials, replay, interruption,
// reload/resume, stop) → session list → ZIP export → withdrawal (delete).
//
//   node scripts/e2e-lab.mjs [--full]      (--full answers all 49 main trials; default answers 6 then stops)

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const FULL = process.argv.includes('--full');
const PORT = 5192;
const BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok });
  log(ok ? 'PASS' : 'FAIL', name, typeof detail === 'string' ? detail : JSON.stringify(detail));
};

const build = spawn('npx', ['vite', 'build'], { stdio: 'ignore' });
await new Promise((res, rej) => build.on('exit', (c) => (c === 0 ? res() : rej(new Error('vite build failed')))));
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
process.on('exit', () => server.kill('SIGTERM'));
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
const requests = [];
const errors = [];
const page = await ctx.newPage();
page.on('request', (r) => requests.push(r.url()));
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let nextPrompt = null;
page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept(nextPrompt ?? '') : d.accept()));
const btn = (text) => page.locator('button', { hasText: text });
const state = () =>
  page.evaluate(() => {
    const r = [...document.querySelectorAll('button[data-response]')];
    const ov = document.querySelector('.stim-overlay');
    return { enabled: r.length > 0 && r.every((b) => !b.disabled), overlay: ov && !ov.hidden ? ov.innerText : null, labels: [...document.querySelectorAll('.bar-label')].map((l) => l.textContent) };
  });
async function waitFor(pred, timeout, what) {
  const t0 = Date.now();
  for (;;) {
    const s = await state();
    if (pred(s)) return s;
    if (Date.now() - t0 > timeout) throw new Error(`timeout: ${what} ${JSON.stringify(s)}`);
    await page.waitForTimeout(50);
  }
}
async function answer(n, opts = {}) {
  const s0 = await waitFor((s) => s.labels.some((l) => l.includes('Running')) || s.overlay, 30000, `trial ${n} start`);
  if (!s0.overlay && s0.enabled) check(`trial ${n}: answers disabled while bars run`, false);
  if (opts.blur) {
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const s = await waitFor((x) => x.overlay, 5000, 'interruption');
    check('focus loss during a pair → pair shown again from the start', s.overlay.includes('interrupted'));
    await btn('Continue').click();
  }
  await waitFor((s) => s.enabled, 40000, `trial ${n} answers`);
  if (opts.replay) {
    await btn('Replay').click();
    await waitFor((x) => x.labels[0]?.includes('Running'), 5000, 'replay');
    await waitFor((x) => x.enabled, 15000, 'answers after replay');
  }
  await page.click(`button[data-response="${['first', 'second', 'equal'][n % 3]}"]`);
}

await page.goto(BASE);
await page.waitForSelector('h1:text-is("Study 2 replication — in-person sessions")');
check('lab start screen shown (no participant link flow)', true);

// start without calibration is refused
await btn('Start session').click();
check('session refused before the laptop is calibrated', (await page.locator('.err').innerText()).includes('Calibrate'));

// calibrate with the ruler: 400 CSS px measured as 95 mm → 4.21 px/mm
await btn('Calibrate this screen').click();
await btn('Use a ruler').click();
await page.fill('#mm', '95');
await btn('Save').click();
await page.waitForSelector('text=Calibrated');
check('laptop calibration saved and shown', (await page.locator('.card.ok').first().innerText()).includes('4.211'));

// main mode: needs the paper-consent tick (and FINAL materials, which they are since approval)
await page.selectOption('#mode', 'main');
await btn('Start session').click();
check('main session refused without the signed-consent tick', (await page.locator('.err').innerText()).includes('consent form'));
const status = await page.locator('header').innerText();
check('materials marked FINAL (approved v0.4)', status.includes('(FINAL)'), status.split('\n')[1]);

// demo session
await page.selectOption('#mode', 'demo');
await page.fill('#pid', 'T01');
await btn('Start session').click();
await page.waitForSelector('h1:text-is("Instructions")');
check('demo session starts directly at the instructions (paper consent, no device check)', true);
await btn('Start practice').click();
await answer(1);
await answer(2);
await btn('Start main part').click();
const N = FULL ? 49 : 6;
for (let i = 1; i <= N; i++) {
  if (i === 3) {
    // reload during a session → resume from the lab screen
    await waitFor((s) => s.labels.some((l) => l.includes('Running')), 30000, 'bar running before reload');
    await page.reload();
    await page.waitForSelector('text=Sessions on this laptop');
    check('reload during a session returns to the lab screen with the session listed', (await page.locator('table.grid').innerText()).includes('in_progress'));
    await btn('Resume').click();
    await page.waitForSelector('text=Welcome back');
    await btn('Continue the study').click();
  }
  await answer(i, { replay: i === 2, blur: i === 4 });
}
if (FULL) {
  await page.waitForSelector('h1:text-is("Debrief")');
  check('debrief shown after the last trial, with the participant code', (await page.locator('main').innerText()).includes('T01'));
  await btn('Continue').click();
} else {
  await waitFor((s) => s.labels.some((l) => l.includes('Running')), 30000, 'next trial');
  await btn('Stop the study').click();
  await page.waitForSelector('h1:text-is("Debrief")');
  check('stopping still shows the debrief with the participant code', (await page.locator('main').innerText()).includes('T01'));
  await btn('Continue').click();
}
await page.waitForSelector('text=Please let the researcher know');
await btn('Researcher: return to the start screen').click();
await page.waitForSelector('text=Sessions on this laptop');
const table = await page.locator('table.grid').innerText();
check(`session listed as ${FULL ? 'completed' : 'stopped'} with ${N}/49 main answers`, table.includes(`${N}/49`) && table.includes(FULL ? 'completed' : 'stopped_by_participant'), table.split('\n')[1]);

// export
const [dl] = await Promise.all([page.waitForEvent('download'), btn('Download demo data (ZIP)').click()]);
const zip = readFileSync(await dl.path());
const text = new TextDecoder().decode(zip);
check('demo ZIP exported with sessions/trials CSV and raw JSON', ['sessions.csv', 'trials.csv', 'export.json'].every((f) => text.includes(f)), dl.suggestedFilename());
check('export contains the in-person flag and laptop calibration', text.includes('in_person') && (text.includes('"method": "ruler"') || text.includes('"method":"ruler"')));

// withdrawal: delete with typed session ID
const sid = (await page.locator('table.grid td.mono.small').first().innerText()).trim();
nextPrompt = 'wrong';
await btn('Delete…').click();
await page.waitForTimeout(300);
check('wrong confirmation does not delete', (await page.locator('table.grid').count()) === 1);
nextPrompt = sid;
await btn('Delete…').click();
await page.waitForSelector('text=No sessions yet.');
check('withdrawal: session permanently deleted after typing its ID', true);

const external = requests.filter((u) => !u.startsWith(BASE));
check('no request left this laptop (no server, no external hosts)', external.length === 0 && !requests.some((u) => u.includes('/api/')), external.slice(0, 3));
check('no page errors', errors.length === 0, errors.slice(0, 3));
await browser.close();
const failed = checks.filter((c) => !c.ok).length;
log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
