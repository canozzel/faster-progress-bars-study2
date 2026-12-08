# 10 — In-person sessions (current procedure, from 23 Nov 2026)

The supervisor did not allow online participation (all teams recruit in person, and the original study
was run in person). The app therefore runs **only on the researchers' laptop**, without a server.
`study-config.json → administration: "in_person"` switches the app to this mode. The remote version
(docs/09) is kept in the code for reference but is not used for data collection.

## Before the first session (once)

1. `npm install` (needs internet once), then `npm run lab`. This builds the app and opens
   `http://localhost:4173`. After that the laptop can be offline.
2. Browser zoom 100 % (Cmd/Ctrl + 0). Use the same laptop, screen and browser for every session.
3. **1. Laptop screen calibration**: press *Calibrate this screen* and match a bank/ID card (or measure
   the bar with a ruler). The calibration is stored on the laptop and used for every session. The app
   asks for a new calibration if the screen, scaling or zoom changes.
4. Run one **demo** session yourself (demo data are never analysed).

## Each participant

1. Give the Participant Information Sheet (v0.4). Answer questions.
2. Participant initials and signs the **paper consent form**; you sign as the person taking consent.
   Do **not** write the participant code on the consent form.
3. On the lab screen: participant code (suggested automatically, e.g. P07), mode **main**, tick
   "signed the paper consent form", *Start session*. The participant sees the instructions, 2 practice
   trials, 49 main trials and the on-screen debrief.
4. Stay nearby but do not watch the answers.
5. At the end hand over the paper debrief with the participant code written in by hand, then press
   *Researcher: return to the start screen*.
6. If the participant stops and wants the answers deleted: *Delete…* next to the session, type the
   session ID.

Pilot and main modes are locked until the materials are approved and `materials.json → status` is
`FINAL` (demo always works).

## Data

* During sessions the data stay in this browser's storage on the laptop (IndexedDB). Nothing is sent
  anywhere (the in-person e2e test checks that no request leaves the laptop).
* After each session day: **4. Export → Download main data (ZIP)** and save it in the Queen Mary
  OneDrive study folder. Analyse with `python3 analysis/analyse.py <zip>`.
* Withdrawal (within 7 days): delete the session on the laptop and remove its rows from exported files
  on OneDrive.
* Signed consent forms: locked place, or scanned into a separate OneDrive folder (then destroy paper).
* After marking + appeal period: delete everything (laptop browser data for the site, OneDrive files,
  consent forms).

## What changed compared with the remote version

| Remote (v2) | In person (v3) |
|---|---|
| Participant's own computer, card calibration by participant | Researchers' laptop, calibrated once by the researcher |
| Online consent tick boxes | Paper consent form with initials and signatures |
| Netlify server + Netlify Blobs (Frankfurt) | No server; laptop + Queen Mary OneDrive |
| Device data, salted IP hash, browser recovery copy | None of these (only timing of our own laptop) |
| Withdrawal until 7 Dec | Withdrawal within 7 days after the session |

## Tests (23 Nov 2026)

* `npm run e2e:lab` (headless Chrome): calibration, locked pilot/main, demo session with practice,
  6 main trials, replay, focus-loss interruption, reload + resume, stop → debrief, session list, ZIP
  export, withdrawal deletion, no network requests — 15/15 passed. `--full` answers all 49 trials.
* Unit tests 64/64 and typecheck passed.
