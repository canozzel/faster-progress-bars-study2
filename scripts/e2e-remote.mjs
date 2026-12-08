// End-to-end test of REMOTE participation against the real API code (local Netlify Blobs emulation),
// in headless Chrome. Starts its own Vite dev server with throw-away test credentials and an empty
// temporary data directory, so it never touches real data.
//
//   node scripts/e2e-remote.mjs [outDir] [--quick]
//
// --quick runs only 6 main trials for participant A (for debugging); the full run does all 49.

import { chromium, devices } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = process.argv.find((a, i) => i >= 2 && !a.startsWith('--')) || 'e2e-remote-output';
const QUICK = process.argv.includes('--quick');
const PORT = 5190;
const BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LATENCY = 400; // artificial API latency (ms) to show stimulus timing does not depend on the network
mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  log(ok ? 'PASS' : 'FAIL', name, typeof detail === 'string' ? detail : JSON.stringify(detail));
};

// ---- throw-away credentials and data dir -----------------------------------------------------
const PASSWORD = randomBytes(12).toString('base64url');
const env = {
  ...process.env,
  RESEARCHER_PASSWORD: PASSWORD,
  DEV_DATA_DIR: mkdtempSync(join(tmpdir(), 'study2-e2e-blobs-')),
  DEV_API_LATENCY_MS: String(LATENCY),
};
// Serve the production build (vite preview: no hot reload) with the same API code mounted locally.
const build = spawn('npx', ['vite', 'build'], { env, stdio: 'ignore' });
await new Promise((res, rej) => build.on('exit', (c) => (c === 0 ? res() : rej(new Error('vite build failed')))));
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));
const stopServer = () => server.kill('SIGTERM');
process.on('exit', stopServer);
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`${BASE}/api/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}
log('dev server up, data dir', env.DEV_DATA_DIR);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const consoleErrors = [];
async function newDesktop(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true, ...opts });
  // Record every API request with whether a stimulus was on screen at the moment it started.
  await ctx.addInitScript(() => {
    window.__apiLog = [];
    const orig = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.includes('/api/')) {
        const running = [...document.querySelectorAll('.bar-label')].some((l) => l.textContent.includes('Running'));
        window.__apiLog.push({ t: performance.now(), url, running });
      }
      return orig(input, init);
    };
  });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR/.test(m.text()) && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.accept()));
  return { ctx, page };
}
const btn = (page, text) => page.locator('button', { hasText: text });
const uiState = (page) =>
  page.evaluate(() => {
    const r = [...document.querySelectorAll('button[data-response]')];
    const ov = document.querySelector('.stim-overlay');
    return {
      responsesEnabled: r.length > 0 && r.every((b) => !b.disabled),
      overlay: ov && !ov.hidden ? ov.innerText : null,
      labels: [...document.querySelectorAll('.bar-label')].map((l) => l.textContent),
      h1: document.querySelector('h1')?.textContent ?? null,
      text: document.querySelector('main')?.innerText?.slice(0, 300) ?? '',
    };
  });
async function waitFor(page, pred, timeout = 30000, what = 'condition') {
  const t0 = Date.now();
  for (;;) {
    const s = await uiState(page);
    if (pred(s)) return s;
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${what}: ${JSON.stringify(s)}`);
    await page.waitForTimeout(50);
  }
}
const idb = (page, store) =>
  page.evaluate(
    (s) =>
      new Promise((res) => {
        const q = indexedDB.open('harrison2010-study2');
        q.onsuccess = () => {
          const r = q.result.transaction(s).objectStore(s).getAll();
          r.onsuccess = () => res(r.result);
        };
      }),
    store,
  );

async function consentAndSetup(page, pxPerMm) {
  await page.waitForSelector('h1:text-is("Participant information")');
  for (const cb of await page.locator('input[type=checkbox]').all()) await cb.check();
  await btn(page, 'I agree to take part').click();
  await page.waitForSelector('h1:text-is("Prepare your computer")');
  for (const cb of await page.locator('input[type=checkbox]').all()) await cb.check();
  await btn(page, 'Continue').click();
  await page.waitForSelector('h1:text-is("Screen size")');
  await btn(page, 'Use a bank card').click();
  const width = Math.round(85.6 * pxPerMm);
  for (let i = 0; i < 2; i++) {
    await page.waitForSelector('.cal-card');
    await page.evaluate((w) => {
      const s = document.querySelector('.cal-wrap input[type=range]');
      s.value = String(w);
      s.dispatchEvent(new Event('input'));
    }, width + (i === 1 ? 1 : 0)); // second setting 1 px different → small measured uncertainty
    await btn(page, 'The sizes match').click();
  }
  await page.waitForSelector('h1:text-is("Instructions")');
}

async function runTrial(page, n, opts = {}) {
  const s0 = await waitFor(page, (s) => s.labels.some((l) => l.includes('Running')) || s.overlay, 30000, `trial ${n} start`);
  if (!s0.overlay && s0.responsesEnabled) check(`trial ${n}: responses disabled during presentation`, false);
  if (opts.blur) {
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const s = await waitFor(page, (x) => x.overlay, 5000, 'interruption overlay');
    check('focus loss mid-presentation → pair re-shown from the start', s.overlay.includes('interrupted'));
    await btn(page, 'Continue').click();
  }
  if (opts.reload) {
    await waitFor(page, (s) => s.labels[1]?.includes('Running'), 15000, 'bar B running');
    await page.waitForTimeout(800);
    await page.reload();
    await page.waitForSelector('text=Welcome back');
    check('reload mid-presentation → "Welcome back" resume screen', true);
    await btn(page, 'Continue the study').click();
    await waitFor(page, (s) => s.labels.length === 2, 10000, 'experiment after resume');
  }
  await waitFor(page, (s) => s.responsesEnabled, 40000, `trial ${n} controls`);
  if (opts.replay) {
    await btn(page, 'Replay').click();
    await waitFor(page, (x) => x.labels[0]?.includes('Running'), 5000, 'replay start');
    await waitFor(page, (x) => x.responsesEnabled, 15000, 'controls after replay');
  }
  const code = ['first', 'second', 'equal'][n % 3];
  if (opts.doubleClick) {
    await page.evaluate((c) => {
      const b = document.querySelector(`button[data-response="${c}"]`);
      b.click();
      b.click();
    }, code);
  } else await page.click(`button[data-response="${code}"]`);
  return code;
}

function readStoredZip(buf) {
  const files = {};
  let o = 0;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  while (dv.getUint32(o, true) === 0x04034b50) {
    const size = dv.getUint32(o + 18, true);
    const nlen = dv.getUint16(o + 26, true);
    const xlen = dv.getUint16(o + 28, true);
    const name = new TextDecoder().decode(buf.subarray(o + 30, o + 30 + nlen));
    const start = o + 30 + nlen + xlen;
    files[name] = new TextDecoder().decode(buf.subarray(start, start + size)).replace(/^﻿/, '');
    o = start + size;
  }
  return files;
}
function parseCsv(text) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (f += '"'), i++;
      else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') row.push(f), (f = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f), rows.push(row), (row = []), (f = '');
    } else f += c;
  }
  if (f || row.length) row.push(f), rows.push(row);
  const [h, ...d] = rows.filter((r) => r.length > 1);
  return d.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

try {
  // ---- public access must not expose researcher data ------------------------------------------
  for (const p of ['/api/researcher/sessions', '/api/researcher/export?scope=mode&mode=pilot', '/api/researcher/session?id=x', '/api/researcher/settings']) {
    const r = await fetch(BASE + p);
    check(`unauthenticated GET ${p} → 401`, r.status === 401, String(r.status));
  }
  const refresh = await fetch(`${BASE}/researcher`);
  check('GET /researcher (page refresh) serves the app', refresh.ok && (await refresh.text()).includes('id="app"'));

  // ---- researcher opens the pilot link -----------------------------------------------------------
  const R = await newDesktop();
  await R.page.goto(`${BASE}/researcher`);
  await R.page.waitForSelector('h1:text-is("Researcher login")');
  await R.page.fill('#ru', 'Tester');
  await R.page.fill('#rp', 'wrong-password');
  await btn(R.page, 'Log in').click();
  await R.page.waitForSelector('text=Login failed');
  check('wrong researcher password rejected', true);
  await R.page.fill('#rp', PASSWORD);
  await btn(R.page, 'Log in').click();
  await R.page.waitForSelector('text=researcher dashboard');
  check('researcher login works', true);
  await btn(R.page, 'Study links').click();
  await R.page.waitForSelector('text=MAIN link');
  check('main link locked while materials are DRAFT', await btn(R.page, 'Open main link').isDisabled());
  const pilotCard = R.page.locator('section', { hasText: 'PILOT link' });
  await pilotCard.locator('input[type=checkbox]').nth(0).check();
  await pilotCard.locator('input[type=checkbox]').nth(1).check();
  await btn(R.page, 'Open pilot link').click();
  await R.page.waitForSelector('text=PILOT link — OPEN');
  check('pilot link opened with affirmations', true);

  // ---- device checks ------------------------------------------------------------------------------
  const phone = await browser.newContext({ ...devices['iPhone 13'] });
  const pp = await phone.newPage();
  await pp.goto(`${BASE}/?mode=pilot`);
  await pp.waitForSelector('text=laptop or desktop');
  check('phone is blocked with an explanation (no session created)', !(await pp.locator('h1:text-is("Participant information")').count()));
  await pp.screenshot({ path: join(OUT, 'phone-blocked.png') });
  await phone.close();
  const small = await browser.newContext({ viewport: { width: 700, height: 500 }, screen: { width: 700, height: 500 } });
  const sp = await small.newPage();
  await sp.goto(`${BASE}/?mode=pilot`);
  await sp.waitForSelector('text=laptop or desktop');
  check('too-small screen is blocked', true);
  await small.close();

  // ---- participant A: full pilot session with network outage, reload, latency ----------------------
  const A = await newDesktop();
  await A.page.goto(`${BASE}/?mode=pilot&pid=P-E2EA`);
  await consentAndSetup(A.page, 4.2);
  await btn(A.page, 'Start practice').click();
  for (let i = 1; i <= 2; i++) await runTrial(A.page, i);
  await A.page.waitForSelector('text=The practice is finished');
  await btn(A.page, 'Start main part').click();
  const N = QUICK ? 8 : 49;
  const outageFrom = 4, outageTo = QUICK ? 7 : 12;
  for (let i = 1; i <= N; i++) {
    if (i === outageFrom) {
      await A.ctx.route('**/api/session/**', (r) => r.abort('internetdisconnected'));
      log('network outage begins');
    }
    if (i === outageTo) {
      await A.ctx.unroute('**/api/session/**');
      log('network back');
    }
    await runTrial(A.page, i, { replay: i === 3, blur: i === 5, reload: i === 8, doubleClick: i === 10 });
    if (i % 10 === 0) log(`A: ${i} main trials`);
  }
  if (QUICK) {
    log('quick mode: stopping here');
  } else {
    await A.page.waitForSelector('h1:text-is("Debrief")', { timeout: 30000 });
    await btn(A.page, 'Continue').click();
    await A.page.waitForSelector('.save-status[data-state="saved"]', { timeout: 60000 });
    check('completion screen says "saved" only after server confirmation', true, await A.page.locator('.save-status').innerText());
    await A.page.screenshot({ path: join(OUT, 'completion-saved.png') });
    const apiLog = await A.page.evaluate(() => window.__apiLog);
    const bad = apiLog.filter((x) => x.running);
    check('no API request started while a stimulus was running (after last reload)', bad.length === 0, `${apiLog.length} requests logged, ${bad.length} during stimulus ${bad.slice(0, 3).map((x) => x.url).join(' ')}`);
  }

  // ---- participant B: separate demo session, stops early ---------------------------------------------
  const B = await newDesktop();
  await B.page.goto(`${BASE}/?mode=demo&pid=P-E2EB`);
  await consentAndSetup(B.page, 5.0);
  await btn(B.page, 'Start practice').click();
  await runTrial(B.page, 1);
  await waitFor(B.page, (s) => s.labels.some((l) => l.includes('Running')), 20000, 'B second practice');
  await btn(B.page, 'Stop the study').click();
  await B.page.waitForSelector('h1:text-is("Debrief")');
  await btn(B.page, 'Continue').click();
  await B.page.waitForSelector('.save-status[data-state="saved"]', { timeout: 30000 });
  check('participant B stopped; partial data saved', true);

  // ---- researcher view and exports vs. participant-side data -------------------------------------------
  const sessions = await R.page.evaluate(async () => (await (await fetch('/api/researcher/sessions')).json()).sessions);
  const sa = sessions.find((s) => s.participant_id === 'P-E2EA');
  const sb = sessions.find((s) => s.participant_id === 'P-E2EB');
  check('two separate sessions on the server', sessions.length === 2 && sa && sb && sa.session_id !== sb.session_id, sessions.map((s) => `${s.participant_id}:${s.mode}:${s.sync_state}`).join(' '));
  if (!QUICK) check('A: pilot, complete, 49/49 main received', sa.mode === 'pilot' && sa.sync_state === 'complete' && sa.main_trials_received === 49, sa);
  check('B: demo, stopped, not complete', sb.mode === 'demo' && sb.session_status === 'stopped_by_participant' && sb.sync_state === 'incomplete', sb);

  const zipBuf = await R.page.evaluate(async () => Array.from(new Uint8Array(await (await fetch('/api/researcher/export?scope=mode&mode=pilot')).arrayBuffer())));
  const zip = readStoredZip(Uint8Array.from(zipBuf));
  writeFileSync(join(OUT, 'pilot-export.zip'), Uint8Array.from(zipBuf));
  const trials = parseCsv(zip['trials.csv']);
  const attempts = parseCsv(zip['presentation_attempts.csv']);
  const sessCsv = parseCsv(zip['sessions.csv']);
  check('pilot export contains only the pilot session', sessCsv.length === 1 && sessCsv[0].participant_id === 'P-E2EA' && !zip['trials.csv'].includes(sb.session_id));
  const localTrials = await idb(A.page, 'trials');
  const localAttempts = await idb(A.page, 'attempts');
  const mismatches = localTrials.filter((t) => {
    const row = trials.find((r) => r.trial_id === t.trial_id);
    return !row || (row.response || null) !== t.response || row.first_condition !== t.first_condition || row.second_condition !== t.second_condition;
  });
  check('export trials match the participant browser record exactly', mismatches.length === 0 && trials.length === localTrials.length, `${trials.length} rows, ${mismatches.length} mismatches`);
  check('no duplicate trial rows in export', new Set(trials.map((t) => t.trial_uid)).size === trials.length);
  check('export attempts = participant attempts (incl. interrupted)', attempts.length === localAttempts.length && new Set(attempts.map((a) => a.attempt_id)).size === attempts.length, `${attempts.length} vs ${localAttempts.length}`);
  const main = trials.filter((t) => t.is_practice === 'false');
  if (!QUICK) {
    check('49 main trials, every ordered pair once, 7 self-comparisons', main.length === 49 && new Set(main.map((t) => `${t.first_condition}>${t.second_condition}`)).size === 49 && main.filter((t) => t.is_self_comparison === 'true').length === 7);
    check('7 conditions present', new Set(main.flatMap((t) => [t.first_condition, t.second_condition])).size === 7);
  }
  const reasons = attempts.filter((a) => a.is_valid === 'false').map((a) => a.invalid_reason);
  check('interruptions recorded (window_blur, page_unload_or_reload)', reasons.includes('window_blur') && reasons.includes('page_unload_or_reload'), reasons.join(','));
  const t3 = main.find((t) => t.trial_index === '3');
  check('replay recorded as extra exposure with one response', t3 && t3.replay_count === '1' && Number(t3.presentation_attempt_count) >= 2, t3 && `${t3.replay_count}/${t3.presentation_attempt_count}`);
  const t10 = main.find((t) => t.trial_index === '10');
  if (!QUICK) check('double click on trial 10 kept one response', t10.response === ['first', 'second', 'equal'][10 % 3], t10.response);
  const obs = attempts.filter((a) => a.attempt_status === 'completed').flatMap((a) => [Number(a.first_observed_ms), Number(a.second_observed_ms)]);
  check(`bar timing unaffected by ${LATENCY} ms API latency and a network outage (5000 ms + ≤ 1 frame)`, Math.min(...obs) >= 5000 && Math.max(...obs) < 5000 + 2 * 16.7, `min ${Math.min(...obs).toFixed(1)} max ${Math.max(...obs).toFixed(1)} (n=${obs.length})`);
  check('calibration method and uncertainty recorded', sessCsv[0].calibration_method === 'card' && Number(sessCsv[0].calibration_uncertainty_rel) > 0 && sessCsv[0].calibration_repeats_px_per_mm.split(';').length === 2, `${sessCsv[0].calibration_method} ±${sessCsv[0].calibration_uncertainty_rel}`);
  check('declarations recorded separately from technical checks', sessCsv[0].declared_zoom_100 === 'true' && sessCsv[0].device_check_eligible === 'true');
  check('export does not contain session tokens', !JSON.stringify(zip).includes('token_hash'));

  // ---- participants cannot reach other sessions or researcher endpoints ----------------------------
  const metaA = await idb(A.page, 'meta');
  const tokenA = metaA.find((m) => m.key === 'active_remote_session').value.token;
  const st = await fetch(`${BASE}/api/session/status?session_id=${sb.session_id}`, { headers: { authorization: `Bearer ${tokenA}` } });
  check("participant A's token cannot read B's session", st.status === 403, String(st.status));
  const rs = await fetch(`${BASE}/api/researcher/sessions`, { headers: { authorization: `Bearer ${tokenA}` } });
  check('participant token cannot read researcher endpoints', rs.status === 401, String(rs.status));
  // Re-sending A's answered trials does not create duplicates or change anything on the server
  const answered = localTrials.filter((t) => t.trial_status === 'answered');
  const resend = await fetch(`${BASE}/api/session/sync`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenA}` }, body: JSON.stringify({ session_id: sa.session_id, client_pending: 0, items: answered.map((t, i) => ({ key: `trial:${t.trial_id}`, rev: i + 1, kind: 'trial', data: t })) }) });
  const rj = await resend.json();
  check(`re-sending all ${answered.length} answered trials → all acknowledged as duplicates`, answered.length > 0 && rj.results.every((x) => x.status === 'duplicate'), [...new Set(rj.results.map((x) => x.status))].join(','));
  check('no unexpected console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
} catch (e) {
  check('scenario ran to completion', false, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' ') : e));
}

writeFileSync(join(OUT, 'e2e-remote-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), quick: QUICK, latency_ms: LATENCY, checks }, null, 2));
await browser.close();
stopServer();
const failed = checks.filter((c) => !c.ok);
log(`${checks.length - failed.length}/${checks.length} checks passed`);
if (failed.length) writeFileSync(join(OUT, 'server.log'), serverLog);
process.exit(failed.length ? 1 : 0);
