# 07 — Test report

Only tests that were actually run are reported as passed. Part B covers version 2 (remote
participation, central storage); Part A is the version 1 report, still valid for the unchanged
stimulus engine, schedule, runner and exports.

# Part B — version 2 (remote), run 2026-11-13

Environment: macOS (Apple Silicon), Node 24.18.0, Python 3, headless Chrome 156, `@netlify/blobs`
10.7.13, Netlify CLI 27.16.1. Production: `https://qmul-progress-bars-study2.netlify.app`.

**Change after the first runs (same day):** researcher login was simplified from per-user scrypt
hashes (`RESEARCHER_USERS` + `SESSION_SECRET`) to one shared password in `RESEARCHER_PASSWORD`. After
this change, re-run and passed: `npm test` 64/64, `npm run check:secrets`, `render-check`, and the
remote e2e in quick mode (`--quick`: 2 practice + 8 main trials incl. replay, focus loss, a network
outage on trials 4–6 and a reload on trial 8) **30/30**. The full 49-trial e2e (B5) and the production
full session (B7) ran with the earlier login code; the participant and sync code they exercised did
not change.

## B1. Unit/integration tests — `npm test`: 64 / 64 passed

The 46 version-1 tests (Part A §1) plus:

| File | What it checks |
|---|---|
| `tests/server-api.test.ts` (14) | demo open / pilot & main closed by default, main locked while materials DRAFT; server-side schedule (49 main + practice); only the token **hash** is stored; trial upload idempotent (stored → duplicate), conflicting re-send kept out and logged, stale pending copy ignored; rejection of unknown trial IDs, swapped conditions, invalid response values, inconsistent chosen condition, foreign session IDs, wrong mode, answers without presentation, wrong timing parameters, forged attempt IDs; attempt running → final, stale/conflicting copies; event idempotency; immutable seed/schedule; completed status cannot be reverted; a participant cannot read/write another session nor plant its records; cross-origin POST rejected; session-creation rate limit; researcher API fails closed without a password or with one shorter than 12 characters; wrong password / empty name / missing CSRF header / forged, expired and pre-password-change cookies refused; login rate limit; opening pilot needs both affirmations, main stays locked; exports filtered by mode and equal to stored records, no tokens in exports; trash/restore need typed confirmation; `sync_state` column present |
| `tests/sync.test.ts` (4) | local write + outbox enqueue are atomic, a newer copy replaces an unsent one, a stale ack keeps the newer copy; **full 49-trial session with 35 % of uploads failing**: no upload starts during a presentation, server ends with 49 + 2 answered and the same responses/attempts as the browser, re-sending everything yields only duplicates; **offline for the whole session + page death mid-presentation + reload + back online**: everything arrives once, interrupted attempt recorded; the same through the **real Netlify Blobs client** against `@netlify/blobs`' local server |

Bug found by `sync.test.ts` and fixed: the upload loop checked "paused" only before its IndexedDB
reads, so a request could start just after a presentation began (11 times in the run). The check is
now made immediately before the request starts.

## B2. Analysis tests — `npm run test:analysis`: 9 / 9 passed (unchanged; QC now also reports sync states and calibration methods)

## B3. Netlify production build — passed

`netlify build --offline` (Netlify CLI 27.16.1) ran `npm run build` (tsc + vite) and packaged the
`api` function (route `/api/*`, Functions API v2, Node 24 runtime). The real deploy (`netlify deploy
--build --prod`, functions cache skipped) succeeded.

## B4. Secret check — `npm run check:secrets`: passed

No server code (`scryptSync`, `createHmac`, `@netlify/blobs`, `handleApi`), secret variable names,
password hashes or `token_hash` in `dist/`; no password hashes in project files. (A first run flagged
the variable *names* in a dashboard help text; the text was changed.)

## B5. Remote end-to-end test — `npm run e2e:remote`: 36 / 36 checks passed

Production build served by `vite preview` with the API mounted, Netlify Blobs local emulation in a
temporary directory, throw-away researcher credentials, **400 ms artificial latency on every API
call**. Headless Chrome 1440 × 900, DPR 2.

* Unauthenticated `GET` of researcher sessions/export/session/settings → 401; `/researcher` refresh
  serves the app; wrong password rejected; login works; main link locked (DRAFT); pilot opened with
  affirmations.
* iPhone 13 emulation and a 700 × 500 screen are blocked with an explanation, no session created.
* **Participant A (pilot, `pid=P-E2EA`)**: consent → checklist → card calibration (2 settings) →
  instructions → 2 practice + 49 main trials. Network cut (all `/api/session/*` requests aborted)
  from main trial 4 to 12; replay on trial 3; focus loss on trial 5 (pair re-shown); **page reload
  during trial 8** ("Welcome back" → continue, same schedule); double click on trial 10. Completion
  screen showed "Your responses have been saved" only after server confirmation. 82 API requests
  were logged after the reload, **0 started while a stimulus was on screen**.
* **Participant B (demo)** in a separate browser context: practice, then *Stop the study* → debrief →
  saved; separate session, `incomplete`.
* Server: two distinct sessions; A = pilot, `complete`, 49/49. Pilot export contained only A;
  **export trials matched A's browser record exactly (51 rows, 0 mismatches)**, no duplicate rows,
  **54 attempts = 54 local attempts** incl. `window_blur` and `page_unload_or_reload`; 49 ordered pairs
  once, 7 self-comparisons, 7 conditions; replay = extra exposure with one response; double click
  kept one response; calibration method `card` with measured uncertainty (±0.14 %); declarations and
  technical device check stored separately; no tokens in the export.
* **Timing with 400 ms API latency and a network outage: all 104 valid bars 5016.1–5016.5 ms**
  (5000 ms requested + one 60 Hz frame of completion quantisation), i.e. unaffected by the network.
* A's token cannot read B's status (403) nor researcher endpoints (401); re-sending all of A's trials
  → all `duplicate`; no console errors.

Bug found by this test and fixed: after a reload, a background uploader was also started for the
*active* session (because it still had queued data from the outage) and that uploader was not paused
during presentations. Background uploads now skip the session on screen. The full run above is the
re-run after the fix (the previous run: 35/36, the only failure being this check).

## B6. Rendered-pixel motion check — `node scripts/render-check.mjs`: passed (dashboard preview, v2)

| condition | measured shift (opx) | model (opx) |
|---|---|---|
| still | 0.0 | 0.0 |
| backward_accelerating | −10.2 | −10.6 |
| backward_decelerating | −20.9 | −21.7 |
| backward_constant | −12.4 | −12.9 |
| forward_accelerating | +10.2 | +10.6 |
| forward_decelerating | +20.9 | +21.7 |
| forward_constant | +12.4 | +12.9 |

## B7. Production checks on `https://qmul-progress-bars-study2.netlify.app` (real Netlify Blobs)

* `/`, `/?mode=pilot`, `/researcher` → 200 (refresh-safe routing); `/api/health` → 200; security headers
  present (CSP, X-Frame-Options DENY, HSTS, Referrer-Policy).
* Researcher endpoints → **503 `researcher_access_not_configured`** while no password was set, and
  also while the password was shorter than 12 characters (fail-closed). After `RESEARCHER_PASSWORD`
  was set and the site redeployed: unauthenticated request → **401 `login_required`**, wrong password
  → **401 `invalid_credentials`**. (The function reads the variable via `Netlify.env`, falling back to
  `process.env`.)
* API smoke test: demo session created and stored in Blobs; trial `stored`, re-send `duplicate`; status
  read back (strong consistency); session A's token cannot read session B (403); cross-origin POST
  403; main link closed (403). Test sessions created: `P-SMOKETEST`, `P-SMOKETEST2` (demo).
* **Full demo session in headless Chrome against production** (`node scripts/prod-smoke.mjs
  https://qmul-progress-bars-study2.netlify.app`, participant code `P-PRODSMOKE`): consent →
  checklist → card calibration → 2 practice + 49 main trials → debrief; the completion screen
  confirmed the save, and the production server reported 49 main + 2 practice answered, 51 attempts,
  status `completed`; no page errors. **3/3 checks passed.**

## B7b. Storage region change to the EU (2026-11-17)

`@netlify/blobs` upgraded 10.7.13 → 11.1.7 (adds `region` for site-wide stores) and the store pinned to
`eu-central-1`. Re-run and passed: `npm test` 64/64 (incl. the real Blobs client against the local
server), analysis tests 9/9, `check:secrets`, remote e2e `--quick` **30/30**. Deployed; on production a
new demo session (`P-REGIONCHECK`) appeared in `blobs:list study2-data --region eu-central-1` and
**not** in the default (US) store, which contains only the three earlier test sessions (in trash) and
rate-limit counters. Researcher endpoint still `401 login_required` without login. Participant
materials updated (`draft-0.3-remote`): "pseudonymised" instead of "anonymised"; storage provider and
location stated.

## B8. Not verified (version 2)

* Real participants' computers: other operating systems, browsers (Safari, Firefox, Edge), refresh
  rates, external monitors, high-latency or mobile-hotspot networks. All browser tests ran in Chrome
  on one Mac.
* Fullscreen behaviour (headless Chrome does not enter fullscreen) and the `beforeunload` warning in
  real browsers.
* Accuracy of card/ruler calibration by real people.
* The researcher dashboard on production (needs your credentials; tested locally with the same code).
* Netlify plan limits under real load (not expected to matter for ~20 sessions).

# Part A — version 1 (supervised, local), run 2026-11-06

Run on 2026-11-06, macOS (Apple Silicon), Node 24.18.0, Python 3 (Homebrew), Google Chrome
(headless, `HeadlessChrome/156`). Everything below was actually executed; items not executed are
listed at the end.

## 1. Unit and integration tests — `npm test` (vitest): 46 / 46 passed

| File | What it checks |
|---|---|
| `tests/schedule.test.ts` (6) | exactly 49 main trials; every ordered pair once; 7 self-comparisons; A→B and B→A separate; stable order-independent trial IDs; fixed seed reproduces schedule; different seeds differ; practice uses an independent stream and does not change the main schedule; PRNG determinism; mean position of each pair ≈ 25 over 2000 seeds (no order bias) |
| `tests/stimulus.test.ts` (16) | Table 2 endpoints and 5000 ms; 4.345 px/mm reproduces the paper's 264 px/s; fill linear and identical across conditions; still has zero movement; backward < 0, forward > 0; displacement equals numerical integral of v(t) (and is not v(t)·t); accel/decel same total distance, different time course; motion stops at completion; texture matches Figure 4 measurements (period 100, peaks/troughs, colours); gradient stops reproduce the analytic texture at 11 offsets incl. wrap boundaries (seamless); periodicity; temporal continuity; physical-scale mapping; uncalibrated/stale fallback; fit check blocks instead of shrinking; no per-condition geometry overrides |
| `tests/presenter.test.ts` (8) | at simulated 60, 75, 120, 144 Hz: each bar 5000 ms (+ < 1 frame), fill = elapsed/5000 every frame, bar B starts on A's completion frame, ribbing derived from elapsed time; final displacement identical across refresh rates and jitter; still never moves; frame gap → `frame_gap` invalid; external abort → invalid, no further frames |
| `tests/runner.test.ts` (9, with fake IndexedDB) | complete 49-trial block saved; responses only after both bars completed; response/replay rejected during presentation; double click → one response; replay repeats same pair and order, no new trial; interrupted attempt retained/flagged, full re-presentation required; interrupted replay also forces restart; crash mid-presentation → attempt marked interrupted on resume, answered trials and schedule preserved, trial re-presented as `restart`; participant stop leaves trial unanswered; display check blocks presentation; storage failure halts the session |
| `tests/export.test.ts` (7) | CSV escaping; trials.csv round-trip (header, values, missing stays empty); all required session fields present; awkward text (quotes, commas, newline, ü/ç/ş) survives; per-bar attempt columns; main export excludes pilot/demo; export guard throws on a mislabeled record; ZIP structure and CRC-32 test vector |

## 2. Analysis tests — `npm run test:analysis`: 9 / 9 passed

Coding in both presentation orders (incl. reversal when B is first); missing and self-comparison
trials return no score; exact sign test and Holm values; known synthetic input → expected score
(−0.25), matrix antisymmetry, per-order scores, participant-level counts; the paper's worked example
(16/6/18 of 40 → 0.25); self-comparisons separated; missing responses not counted as equal; practice,
pilot and incomplete sessions excluded; analysing a mode that is absent fails loudly; group coding.

## 3. Cross-language pipeline

`npm run synthetic` produced `examples/synthetic-export.zip` (12 SYNTHETIC sessions) with the app's
own export code; `analysis/analyse.py` read it (`--mode synthetic`), excluded the stopped session,
verified 49 pairs × 11 sessions, and wrote the report in `examples/analysis-output-synthetic/`.
Without `--mode synthetic` the script refused the file.

## 4. End-to-end smoke test in real Chrome — `scripts/e2e-smoke.mjs`: 74 / 74 checks passed

One complete **demo** session (seed 424242) driven through the real UI with real
`requestAnimationFrame` timing (headless Chrome, 1440 × 900, DPR 2, ruler calibration simulated as
4 CSS px/mm): calibration; main mode locked with draft materials; consent; instructions contain no
condition names or equal-duration disclosure; 2 practice + 49 main trials; response buttons disabled
during every presentation (51 checks); trial counter hidden during presentation; **replay** on trial 3
(responses disabled while running; stored as replay_count 1, 2 attempts, 1 response); **focus loss**
on trial 5 (presentation aborted, neutral notice, responses disabled, `window_blur` attempt retained,
restart); **page reload** mid-presentation on trial 8 (Session paused → Resume; `page_unload_or_reload`
attempt retained; resume_count 1; schedule unchanged); **double click** on trial 10 (first response
kept, later clicks ignored); debrief states equal intended durations; 49 answered main trials, all
ordered pairs once, 7 self-comparisons, practice stored separately; no console errors; demo export
downloaded; main export disabled.

Timing over the 52 valid attempts (104 bars): observed software duration **5016.14–5016.51 ms**
(mean 5016.33) for a requested 5000 ms; mean frame interval 16.666 ms; largest frame interval
16.8 ms. The +16 ms is one-frame quantisation of the completion frame (see spec §8).

The exported zip was then analysed with `python3 analysis/analyse.py e2e-output/e2e-demo-export.zip
--mode demo`: QC reported 54 attempts, 2 invalid (`window_blur`, `page_unload_or_reload`), 49/49
answered, all 49 pairs once, 1 replay.

Bug found and fixed by this test: after a completed session, navigating to `#/researcher` via the URL
did nothing (the router still treated the finished session as active). Fixed in `src/main.ts` /
`ParticipantFlow.isActive`; the re-run passed. (A first run also failed because of a test-selector
mistake, not an app bug.)

## 5. Rendered-pixel motion check — `scripts/render-check.mjs`: passed

Reads one pixel row of each of the seven preview canvases at two moments (≈ 0.98 s and 1.15 s) and
finds the pattern shift by least-squares alignment:

| condition | measured shift (opx) | model (opx) |
|---|---|---|
| still | 0.0 | 0.0 |
| backward_accelerating | −9.3 | −9.5 |
| backward_decelerating | −19.1 | −19.4 |
| backward_constant | −11.3 | −11.5 |
| forward_accelerating | +9.3 | +9.5 |
| forward_decelerating | +19.0 | +19.4 |
| forward_constant | +11.3 | +11.5 |

All directions correct; errors ≤ 0.4 opx (the readout time is rounded to 0.01 s).

## 6. Visual inspection actually performed (by the developer)

* Built-in browser: dashboard, preview of all seven conditions mid-animation (screenshot), consent
  screen; canvas pixel values vs Figure 4: light peak (133,192,254) vs (135,194,255) measured in the
  paper; dark trough (4,105,205) vs (2–8,104–107,204–208).
* `docs/img/interface-during-bar-B.png` (from the e2e run) compared with Figure 1: same structure
  (A completed in green, "B  - Running" filling with ribbing, centred Replay, three response buttons).
* In the built-in browser, a session attempted while the pane was hidden was correctly invalidated
  (`frame_gap`, rAF throttled to ~1 Hz).

## 7. Not verified

* Watching all seven animations continuously by a human observer judging smoothness/appearance —
  please do this yourselves on the study laptop (Stimulus preview & timing).
* Physical (photon) timing, display latency, and appearance on your actual hardware.
* Safari, Firefox, Windows, external monitors, 120 Hz in a visible (non-headless) window during a full
  session (the dashboard measured 120.5 Hz in the built-in browser; refresh-rate independence is
  covered only by simulated-clock tests).
* Real fullscreen behaviour (headless Chrome does not enter fullscreen).
* Storage-quota failure in a real browser (simulated only).
