# Faster Progress Bars — replication of Study 2 (Harrison, Yeo & Hudson, CHI 2010)

QMUL Research Methods, Assignment 2 (Reproducible Research Exercise) · Can Özel, Heer Rajesh Mehta

This repository contains the experiment software and the analysis we used to replicate **Study 2
(ribbed progress bars)** of:

> Chris Harrison, Zhiquan Yeo, Scott E. Hudson. 2010. *Faster Progress Bars: Manipulating Perceived
> Duration with Visual Augmentations.* CHI 2010. DOI [10.1145/1753326.1753556](https://doi.org/10.1145/1753326.1753556)

**Research question.** Does the movement of the striped ("ribbed") pattern inside a progress bar
change how fast the bar seems to finish, when the bars take the same time?

**Design.** Within-subjects. Each participant sees all **49 ordered pairs** of the seven ribbing
behaviours from Table 2 of the paper (still; forwards or backwards × constant, accelerating,
decelerating), including both orders and the seven self-comparisons, in a random order. Every bar
fills left to right at a constant rate for 5000 ms; only the ribbing moves differently. After each
pair the participant answers "A Faster", "B Faster" or "Equal Speeds". The original software was not
available, so the stimulus was rebuilt from the paper (see `docs/01` and `docs/02`). Only Study 2 is
replicated; the paper's ≈ 11 % figure comes from Study 4 and is not estimated here.

**How we ran it.** In person, on one researcher laptop, with 20 participants (30 Nov – 7 Dec 2026).
The app runs locally in the browser without a server; data stay on the laptop until exported.

## Participant data

The data of our 20 participants are **not in this repository**. The participant information sheet
approved by our supervisor states that the data will not be made public, so they are shared only
with the supervisor for assessment. To rerun the analysis yourself, use the synthetic example data in
`examples/` (same format as a real export), or collect your own data with the app.

## Requirements

* Node.js ≥ 22.12 and npm (we used Node 24.18 on macOS)
* Python ≥ 3.9 for the analysis (standard library only; we used Python 3.15)
* Google Chrome for the end-to-end tests (optional)
* For sessions: one laptop/desktop with an up-to-date browser, browser zoom at 100 %

All JavaScript dependencies are pinned in `package.json` / `package-lock.json`.

## Run the experiment

```bash
npm install
```

```bash
npm run lab
```

This builds the app and opens <http://localhost:4173> (the "in-person sessions" screen). Then:

1. **Calibrate the screen once** (bank/ID card or ruler) so the bars have the physical size of the
   original study.
2. **Start a session**: participant code (e.g. P01), mode `main` (or `demo` to try it), confirm the
   signed paper consent form.
3. The participant does the instructions, 2 practice trials, 49 main trials and the debrief.
4. **Export**: *Download main data (ZIP)*.

Full procedure: `docs/10-in-person-sessions.md`. Participant documents (information sheet, consent
form, debrief, recruitment message): `docs/participant-documents/`.

## Rerun the analysis

With the synthetic example data (anyone can do this):

```bash
python3 analysis/analyse.py examples/synthetic-export.zip --mode synthetic --out analysis/output-synthetic
```

With a real export from the app:

```bash
python3 analysis/analyse.py path/to/study2_main_YYYYMMDDHHMM.zip --out analysis/output
```

The script writes `report.md` (quality control, pairwise preference matrix, ranking, sign tests) and
CSV/JSON files. It reports both the paper's way of testing (all answers pooled) and a
participant-level sign test with Holm correction. How to read the numbers: `docs/06-analysis.md`.

## Tests

```bash
npm test
```

```bash
npm run test:analysis
```

```bash
npm run e2e:lab
```

`npm test`: unit tests (stimulus kinematics, schedule, trial runner, export). `test:analysis`: analysis
script. `e2e:lab`: drives the in-person app in headless Chrome (calibration, session, interruption,
reload/resume, export, withdrawal; checks that no request leaves the laptop). Results:
`docs/07-test-report.md` and `docs/10-in-person-sessions.md`.

## Documentation

| File | Content |
|------|---------|
| `docs/01-methodological-audit.md` | What the paper reports, implies or leaves open (with page/figure references) |
| `docs/02-implementation-specification.md` | Geometry, colours, kinematics, timing, randomisation, validity rules |
| `docs/05-data-dictionary.md` | Every exported column |
| `docs/06-analysis.md` | Coding, preference scores, sign tests, caveats |
| `docs/07-test-report.md` | Which checks were run and their results |
| `docs/08-deviations-and-open-decisions.md` | Deviations from the original and the decisions we made |
| `docs/10-in-person-sessions.md` | How sessions were run (current procedure) |
| `docs/09-remote-deployment.md` | Earlier online version (not used for data collection; kept for the record) |
| `examples/` | **Synthetic** example export and its analysis output (not real data) |

## Project layout

```
src/config/   study-config.json (all parameters), materials.json (participant texts)
src/core/     kinematics, ribbing texture, schedule/PRNG, geometry (pure functions, unit-tested)
src/engine/   frame loop, trial state machine, session factory
src/data/     IndexedDB store, CSV, ZIP, export builder
src/ui/       lab screen (in person), participant flow, calibration, stimulus renderer
analysis/     analyse.py, analysis_plan.json, test_analyse.py
tests/        vitest unit tests
scripts/      e2e-lab.mjs and other test scripts, synthetic export generator
server/, netlify/, src/sync/   code of the earlier online version (not used in the in-person setup)
```

No analytics, trackers or third-party scripts. In the in-person setup the app makes no network
requests.
