// Full DEMO session against a deployed site in headless Chrome, then verifies with the server that all
// responses arrived. Creates one demo session (participant code P-PRODSMOKE) in the live store.
//   node scripts/prod-smoke.mjs https://<site>.netlify.app [--quick]
import { chromium } from 'playwright-core';

const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!BASE.startsWith('https://')) {
  console.error('Usage: node scripts/prod-smoke.mjs https://<site>.netlify.app [--quick]');
  process.exit(1);
}
const QUICK = process.argv.includes('--quick');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const results = [];
const check = (n, ok, d = '') => (results.push(ok), log(ok ? 'PASS' : 'FAIL', n, d));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', (d) => d.accept());
const btn = (t) => page.locator('button', { hasText: t });
const state = () => page.evaluate(() => ({ enabled: [...document.querySelectorAll('button[data-response]')].every((b) => !b.disabled) && !!document.querySelector('button[data-response]'), running: [...document.querySelectorAll('.bar-label')].some((l) => l.textContent.includes('Running')) }));
async function until(pred, ms = 40000) {
  const t0 = Date.now();
  while (!(await pred(await state()))) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await page.waitForTimeout(50);
  }
}
try {
  await page.goto(`${BASE}/?mode=demo&new=1&pid=P-PRODSMOKE`);
  await page.waitForSelector('h1:text-is("Participant information")');
  for (const cb of await page.locator('input[type=checkbox]').all()) await cb.check();
  await btn('I agree to take part').click();
  await page.waitForSelector('h1:text-is("Prepare your computer")');
  for (const cb of await page.locator('input[type=checkbox]').all()) await cb.check();
  await btn('Continue').click();
  await btn('Use a bank card').click();
  for (let i = 0; i < 2; i++) {
    await page.waitForSelector('.cal-card');
    await page.evaluate(() => {
      const s = document.querySelector('.cal-wrap input[type=range]');
      s.value = '385';
      s.dispatchEvent(new Event('input'));
    });
    await btn('The sizes match').click();
  }
  await page.waitForSelector('h1:text-is("Instructions")');
  await btn('Start practice').click();
  const total = 2 + (QUICK ? 3 : 49);
  for (let i = 1; i <= total; i++) {
    if (i === 3) {
      await page.waitForSelector('text=The practice is finished');
      await btn('Start main part').click();
    }
    await until((s) => s.running);
    await until((s) => s.enabled);
    await page.click(`button[data-response="${['first', 'second', 'equal'][i % 3]}"]`);
    if (i % 10 === 0) log(`${i}/${total} trials`);
  }
  if (!QUICK) {
    await page.waitForSelector('h1:text-is("Debrief")', { timeout: 30000 });
    await btn('Continue').click();
    await page.waitForSelector('.save-status[data-state="saved"]', { timeout: 60000 });
    check('completion screen confirms server save', true);
  }
  const meta = await page.evaluate(() => new Promise((res) => { const q = indexedDB.open('harrison2010-study2'); q.onsuccess = () => { const r = q.result.transaction('meta').objectStore('meta').get('active_remote_session'); r.onsuccess = () => res(r.result.value); }; }));
  await page.waitForTimeout(3000);
  const st = await (await fetch(`${BASE}/api/session/status?session_id=${meta.session_id}`, { headers: { authorization: `Bearer ${meta.token}` } })).json();
  check('server holds the responses', st.main_answered === (QUICK ? 3 : 49) && st.practice_answered === 2, JSON.stringify({ session: meta.session_id, main: st.main_answered, practice: st.practice_answered, attempts: st.final_attempts, status: st.session_status }));
  check('no page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('scenario completed', false, String(e));
}
await browser.close();
log(`${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
