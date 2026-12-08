# 03 — Researcher operating guide (remote participation, version 2)

Participants complete the study on their own laptop/desktop from a link. Data go automatically to the
central store (Netlify Blobs); you view and export them in the dashboard at `/researcher`.
Deployment and architecture: `09-remote-deployment.md`.

## Once, before piloting

1. Deploy (see `09` §4) and set `RESEARCHER_PASSWORD` in Netlify. Log in at
   `https://<site>/researcher` with your name (for the activity log) and the shared password.
2. **Stimulus preview & timing**: press *Animate fill* and *Full-width ribbing*; confirm by eye that
   `still` does not move, backward conditions move left, forward move right, accelerating ones speed
   up, decelerating ones slow down, and all bars look identical apart from the motion. Run a few pairs
   and check the timing report (observed ≈ 5000 ms + at most one frame, valid = true).
3. Do several **demo** sessions yourselves on different computers/browsers you have access to
   (`https://<site>/?mode=demo&new=1`), including a phone (should be blocked) and a small window
   (should be blocked). Check that each appears in *Sessions* as `complete` and that the export opens.
4. Finalise `src/config/materials.json` (`04-participant-materials-DRAFT.md`), set `"status": "FINAL"`,
   bump `materials_version`, redeploy. Review and freeze `study-config.json` and
   `analysis/analysis_plan.json` (record the date).

## Pilot, then main

1. **Study links** tab: tick the two affirmations (institutional/course arrangements in place;
   materials reviewed and approved) and *Open pilot link*. Your username and the time are recorded and
   copied into every new session. Main stays locked until the materials are FINAL without placeholders.
2. Send the link. Optional per-person code: `https://<site>/?mode=pilot&pid=P01` (main:
   `https://<site>/?pid=P01`). Without `pid` the server assigns a random code. Never use names/e-mails.
3. Watch **Sessions**: `in_progress`, `complete`, `pending_sync` (participant finished but the server
   still misses data — usually resolves as soon as their browser is online again), `incomplete`.
   *Details* shows calibration (method, settings, uncertainty), technical device data, declarations,
   every presentation attempt with timing, interruptions, upload conflicts and the schedule.
4. After the pilot, review timing flags, interruption counts and calibration values, adjust
   thresholds if needed (new `config_version`, redeploy), then close the pilot link and open main.
5. **Export** regularly: *All MAIN sessions (.zip)*; store the files securely. Analyse:

```bash
python3 analysis/analyse.py study2-main-all-sessions-….zip --out analysis/output
```

## What participants see

Information & consent → device check (phones/tablets/small screens are blocked with an explanation)
→ checklist (quiet place, other apps closed, zoom 100 %, same device, no tab switching) → screen
calibration with a bank/ID card (twice) or a ruler → instructions → 2 practice trials → 49 trials →
debrief → completion screen that says "saved" only after the server confirmed it. No condition names,
expected results or scores are ever shown. They can stop at any time (they then see the debrief).

## Interruptions

Hidden tab, focus loss, resize/fullscreen change, zoom/DPR change, or a frame gap > 100 ms during a
presentation invalidates that attempt; the participant sees a neutral notice and the pair is shown
again from the start. All attempts are kept. If the page is closed or reloaded, reopening the same
link in the same browser offers "Continue the study" with the same schedule.

## Ending sessions, withdrawal

* *Mark terminated…* (session details) ends an abandoned in-progress session (typed confirmation).
* *Move to trash…* removes a session from lists and exports without deleting it; *Trash* → *Restore*.
* Permanent deletion after a withdrawal request: see `09` §4.

## Notes

* The dashboard is protected by a server-side login; the participant link gives no access to it.
* Close the links (Study links tab) when data collection ends.
* `prefers-reduced-motion` is recorded but the stimulus is never altered; participants who find moving
  patterns uncomfortable can stop.
