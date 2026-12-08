# 08 — Replication deviations, limitations and unresolved decisions

## A. Deviations and limitations (document these in the presentation)

1. **Reconstruction, not the original software.** The authors' program and graphics were not
   available to us. The interface and stimulus were rebuilt from the paper's text, Table 2 and
   measurements of Figures 1 and 4. Describe the work as a *reconstruction-based replication*.
2. **Unspecified visual parameters** were chosen by us (audit §2): flat background instead of the
   Aqua pinstripe; fonts and button styling approximate; initial ribbing phase; sub-pixel,
   anti-aliased ribbing motion; colours taken from a scanned/embedded figure (JPEG-like artefacts
   of a few RGB units).
3. **Physical scale.** The 2010 pixel density is inferred (≈ 4.345 px/mm from the 264 px/s
   statement). Modern displays have higher density, different scaling, gamma, refresh rate and
   motion handling. Calibration reproduces the inferred physical size, not the original display.
4. **Velocity profile.** Linear-in-time interpolation between Table 2's initial and end values is our
   assumption; the paper does not specify it.
5. **Completed-bar appearance.** Solid green follows Figure 1 (a Study 1 screenshot). Whether
   finished ribbed bars also turned green in Study 2 is unknown.
6. **Browser timing.** 5000 ms is the requested duration; rendered completion is quantised to
   display frames (≤ 1 frame late, e.g. ≤ 16.7 ms at 60 Hz); software timestamps do not measure
   photon onset; compositor latency is not measured.
7. **Added procedures.** Practice trials (2, no feedback), a 1000 ms pre-trial pause, automatic
   invalidation and full re-presentation after interruptions, a stop control, and a debrief.
8. **Participants.** Original Study 2 participants (n = 20) had just completed Study 1 (pulsating
   bars) with the same interface; ours complete Study 2 only. Practice with the interface, fatigue
   and expectations therefore differ. Recruitment criteria for our sample are not those of the
   original (which are not reported).
9. **Instructions.** The original wording is not reported; ours is newly written and neutral.
10. **Replay handling.** The original allowed replay; we log every replay as a separate attempt and
    keep one response per scheduled trial. How the original treated replays in the data is unknown.
11. **Response labels.** We use Figure 1's labels ("A Faster", "B Faster", "Equal Speeds"); the
    data codes are `first` / `second` / `equal`.
12. **Analysis.** The paper's sign tests appear to pool responses across participants; our primary
    inferential option is participant-level (see `06-analysis.md`). The descriptive score is the
    paper's.

## B. Decisions that need researcher review before real data collection

| # | Decision | Default in the app | Where to change |
|---|----------|--------------------|-----------------|
| 1 | **Ethics/course arrangements** for collecting data from people | none assumed; main mode needs your affirmation | outside the app |
| 2 | **Withholding equal durations until debrief** (mild deception by omission; the paper did this deliberately) | withheld in instructions, revealed in debrief | `materials.json` + your protocol |
| 3 | Participant information, consent, debrief wording; contact details; data retention; withdrawal rules | DRAFT with `[TO BE COMPLETED]` placeholders → main locked | `materials.json` |
| 4 | Response button labels (Figure 1 vs. "First was faster / Second was faster / Equal duration") | Figure 1 labels | `materials.json → labels` |
| 5 | Completed-bar style | `solid_green` | `study-config.json → appearance.completed_bar_style` (`solid_green`, or `frozen_ribbing` = full bar showing the final, now-static ribbing frame) |
| 6 | Scale mode / calibration requirement | `physical_calibrated`, required for main | `study-config.json → scale` |
| 7 | Timing-validity thresholds (frame gap 100 ms; blur/resize invalidation) | as listed in `02` §8 | `timing_diagnostics` — evaluate in pilot, then freeze |
| 8 | Number of practice trials; pre-trial delay | 2; 1000 ms | `practice`, `timing` |
| 9 | Session exclusion rule (e.g. max interrupted attempts) | include `completed` sessions only; no attempt limit | `analysis/analysis_plan.json` (mirror in `study-config.json → exclusion_rule`) |
| 10 | What happens to partial data from participants who stop | kept, status `stopped_by_participant`, excluded from analysis by default | protocol + plan |
| 11 | Inferential method (participant-level sign test + Holm, vs. alternatives such as a Bradley–Terry / mixed model) | participant-level sign test, Holm | `analysis_plan.json`; freeze before data |
| 12 | Sample size / stopping rule | not set | protocol (original: 20) |
| 13 | Fixed hardware: laptop, browser, zoom (100 %), viewing distance, room lighting | not enforced (remote: participant declarations only) | researcher guide / §D |
| 14 | **Remote:** calibration required, or allow participants without card/ruler (uncalibrated, flagged) | required (`remote.allow_skip_calibration: false`) | `study-config.json → remote` |
| 15 | **Remote:** card-matching tolerance (repeat if settings differ > 3 %) and plausible range (2.5–9 CSS px/mm) | as stated | `study-config.json → remote` — check in pilot |
| 16 | **Remote:** storage region | EU, `eu-central-1` (Frankfurt) — set 2026-11-17, verified | `netlify/functions/api.mts` (`BLOBS_REGION`) |
| 16b | **Remote:** retention period, deletion at project end, who else receives data (e.g. supervisor), lawful basis / UK GDPR transfer questions (Netlify is a US company; UK Extension of the DPF not listed) | v0.3 documents (17 Nov 2026): kept until marking + appeal period ends (month/year still open), withdrawal until 7 Dec 2026, supervisor/assessors *may* get a pseudonymised file, lawful basis 'public task' (QM template text). REC reference still open | `docs/participant-documents/` (single source → Word + `materials.json`) + data-protection office |
| 16c | **Remote:** local copy in the participant's browser (IndexedDB) is not deleted after the server confirmed the save; rate-limit counters (IP hashes) are not deleted automatically | not implemented | could be added if your protocol requires it |
| 16d | **Remote:** a participant whose device fails the check *after* consent leaves a minimal record (device data) | since v0.3 the ineligible screen shows the participant code and how to request deletion | `materials.json → ineligible_code_note` |
| 17 | **Remote:** whether to exclude sessions by self-report (e.g. zoom not declared 100 %) or by technical flags | no exclusion (all declarations are required ticks) | `analysis_plan.json` (pre-register) |
| 18 | **Remote:** one session per person — the app prevents repeats only within the same browser | pseudonymous `pid` links can help you track | protocol |

## D0. Administration changed to in person (23 Nov 2026)

The supervisor did not allow online participation. Sessions now run in person on the researchers' laptop without a server (see `10-in-person-sessions.md`). Section D below describes the earlier remote version and is kept for the record; rows 14–18 of table B apply only to that version.

## D. Remote administration (version 2, no longer used)

The original paper does not report the physical setting (shared lab computer, supervision, display),
so remote participation is our administration setting, not a documented departure from a verified
original procedure. Its consequences:

1. **Device heterogeneity.** Participants use their own laptops/desktops: different screen sizes,
   pixel densities, OS scaling, refresh rates (60–144 Hz+), browsers, GPUs, colour/gamma and motion
   handling. Timing is computed from elapsed time, so durations are equal across refresh rates up to
   one frame, but the *appearance* of motion (smoothness, blur) can differ between machines.
2. **Physical size.** Each participant calibrates with an ID-1 card (twice; a third time if the two
   settings differ by > 3 %) or a ruler. Method, the individual settings and the measured half-range
   uncertainty are stored. Calibration accuracy depends on the participant; it is not verified by us.
   Viewing distance is not controlled or measured, so visual angle still varies between people.
3. **Zoom.** Browser zoom cannot be measured reliably from a web page. We (a) ask participants to set
   100 % and record their declaration, and (b) technically detect *changes* of the device-pixel ratio
   after calibration (which include zoom changes) and block trials until restored. We do not claim
   to know that the zoom was 100 %.
4. **Environment and attention.** Unsupervised; quietness, closed applications, same device and no
   tab switching are participant **declarations** stored separately from technical data. Tab hiding,
   focus loss, resizes, DPR changes and frame stalls are detected technically and invalidate the
   affected presentation (pair shown again; all exposures logged).
5. **Instructions and consent online.** Text-only information and checkbox consent; nobody can answer
   questions in real time (contact details must be provided in the materials).
6. **Sample.** Self-selected participants on their own devices; different from the original 20
   participants who also completed Study 1 in the same session.

## C. Things that remain unverified

* Physical photon timing and motion appearance on your actual study laptop (needs your pilot and,
  ideally, a high-speed phone video of the screen).
* That the inferred physical scale matches the original setup.
* Visual similarity judged by people other than the developer (please inspect all seven conditions
  yourselves in *Stimulus preview & timing* before piloting).
* Behaviour in browsers other than Chrome (Safari/Firefox untested), on Windows/Linux, and on real
  participants' machines with other refresh rates. All automated tests ran on one Mac in Chrome.
* The production Netlify deployment with real Netlify Blobs (the API was tested with
  `@netlify/blobs`' local server and in-memory stores; see `07-test-report.md`).
* Accuracy of participants' card/ruler calibration on their own screens.
