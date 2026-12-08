// Rendered-output check: measures, from actual canvas pixels in headless Chrome, how far the ribbing
// pattern of each of the seven conditions moved between two moments, and compares the measured
// displacement with the kinematic model. Uses the researcher "Full-width ribbing" preview.
// Self-contained: serves the existing production build (run `npm run build` first) with throw-away
// researcher credentials and an empty temporary data directory.
//   node scripts/render-check.mjs [outFile]

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = process.argv[2] || 'e2e-remote-output/render-check.json';
const PORT = 5191;
const BASE = `http://localhost:${PORT}`;
const K = 136 / 31.3;
const PASSWORD = randomBytes(12).toString('base64url');
const env = {
  ...process.env,
  RESEARCHER_PASSWORD: PASSWORD,
  DEV_DATA_DIR: mkdtempSync(join(tmpdir(), 'study2-render-')),
};
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { env, stdio: 'ignore' });
process.on('exit', () => server.kill('SIGTERM'));
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`${BASE}/api/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1200 }, deviceScaleFactor: 1 })).newPage();
await page.goto(`${BASE}/researcher`);
await page.fill('#ru', 'Checker');
await page.fill('#rp', PASSWORD);
await page.locator('button', { hasText: 'Log in' }).click();
await page.locator('button', { hasText: 'Stimulus preview & timing' }).click();
await page.locator('button', { hasText: 'Full-width ribbing' }).click();

const sample = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.preview-row')].map((row) => {
      const c = row.querySelector('canvas');
      const d = c.getContext('2d').getImageData(1, 25, 640, 1).data;
      const red = [];
      for (let i = 0; i < 640; i++) red.push(d[i * 4]);
      return { id: row.querySelector('strong').textContent, t: parseFloat(row.querySelector('.mono').textContent.match(/t=([\d.]+)/)[1]), red };
    }),
  );
await page.waitForTimeout(1000);
const a = await sample();
await page.waitForTimeout(150);
const b = await sample();

function shift(pa, pb) {
  let best = { s: 0, err: Infinity };
  const at = (p, x) => {
    const i = Math.floor(x), f = x - i;
    const g = (k) => p[Math.min(639, Math.max(0, k))];
    return g(i) * (1 - f) + g(i + 1) * f;
  };
  for (let s = -50; s <= 50; s += 0.1) {
    let err = 0;
    for (let x = 60; x < 580; x++) err += (at(pa, x - s) - pb[x]) ** 2;
    if (err < best.err) best = { s, err };
  }
  return best.s;
}
const cond = {
  still: [0, 0], backward_accelerating: [-7.8, -31.3], backward_decelerating: [-31.3, -7.8], backward_constant: [-15.6, -15.6],
  forward_accelerating: [7.8, 31.3], forward_decelerating: [31.3, 7.8], forward_constant: [15.6, 15.6],
};
const disp = ([v0, v1], t) => (v0 * t + (0.5 * (v1 - v0) * t * t) / 5) * K;
const results = a.map((ra, i) => {
  const rb = b[i];
  const measured = shift(ra.red, rb.red);
  const expected = disp(cond[ra.id], rb.t) - disp(cond[ra.id], ra.t);
  return { id: ra.id, t1: ra.t, t2: rb.t, measured_shift_opx: +measured.toFixed(1), expected_shift_opx: +expected.toFixed(1), direction_ok: Math.sign(Math.round(measured)) === Math.sign(Math.round(expected)), abs_error_opx: +Math.abs(measured - expected).toFixed(1) };
});
console.table(results);
writeFileSync(OUT, JSON.stringify({ note: 'readout t is rounded to 0.01 s, so expected shifts carry up to ~±1.4 opx rounding error at 136 opx/s', results }, null, 2));
await browser.close();
server.kill('SIGTERM');
const ok = results.length === 7 && results.every((r) => r.direction_ok && r.abs_error_opx <= 3);
console.log(ok ? 'RENDER CHECK PASSED' : 'RENDER CHECK FAILED');
process.exit(ok ? 0 : 1);
