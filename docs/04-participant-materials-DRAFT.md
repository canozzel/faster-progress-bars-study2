# 04 — Participant materials (DRAFT — REQUIRES REVIEW)

> **Status: DRAFT (`draft-0.2-remote`).** Written by the software author as a starting point. Not
> reviewed or approved by any ethics committee, module organiser or supervisor, and it makes no claim
> that the research is approved. The live text is `src/config/materials.json`; the app shows exactly
> that file. The main link cannot be opened while `status` is not `"FINAL"` or any
> `[TO BE COMPLETED …]` placeholder remains (checked by the server and the dashboard).

## What you must decide and fill in (8 placeholders)

* Storage provider and location of the data (Netlify Blobs; check the region and Netlify's terms),
  who has access, retention period.
* What happens to data from participants who stop part-way; how and until when to withdraw.
* Exact approval/arrangement status (no invented approvals or reference numbers).
* Researcher contact details (information sheet, save-error message, debrief).
* Whether withholding the equal durations until the debrief is acceptable under your protocol
  (the original authors did this, p.1546). Instructions never claim the durations differ.
* Eligibility criteria (age, vision) if your protocol has any — add them to the information sheet.

## Draft content (summary of `materials.json`)

**Information:** coursework project; watch pairs of progress bars and say which appeared faster;
about 15 minutes; laptop/desktop only; what is recorded (choices, decision times, replays,
environment checklist answers, a card/ruler screen measurement, technical browser/screen/timing
data); no names or e-mails, random participant code; data sent to a secure online database
[placeholder: provider/location/access/retention]; voluntary, stop any time by "Stop the study" or
closing the page [placeholder: partial data / withdrawal]; [placeholder: approval status];
[placeholder: contact].

**Consent (three ticks):** read the information; voluntary and can stop; agree to anonymised responses
being stored and used as described. A server session is created only after consent; declining
stores nothing.

**Device check:** phones/tablets/small screens get: "This study needs a laptop or desktop computer …".

**Checklist (self-report, stored separately from technical data):** quiet place; other programs/tabs/
notifications closed; browser zoom 100 % (Ctrl/Cmd + 0); same computer for the whole study; stay on
the page.

**Screen calibration:** match an on-screen rectangle to a bank/ID/student card twice (a third time if
inconsistent), or measure a bar with a ruler. Without card or ruler the participant cannot take part
(configurable).

**Instructions (neutral):** two bars one after the other, A (top) then B (bottom); watch both; choose
"A Faster", "B Faster" or "Equal Speeds" (valid answer); no right/wrong, no feedback; "Replay"
available; stay on the page — switching tabs/windows or resizing interrupts and the pair is shown
again; short practice then 49 trials; can stop any time.

**Debrief:** replication of Harrison, Yeo & Hudson (CHI 2010); both bars always had the same intended
duration (5 s) and filled at the same constant rate; only the internal stripe pattern differed; why
this was not mentioned beforehand [placeholder to confirm]; contact for questions/withdrawal
[placeholder], quoting their participant code.

**Completion:** "The session is complete. Thank you…" followed by a save status: "Saving…", then
"Your responses have been saved…" only after server confirmation; otherwise a pending message with
automatic retries and a "Try again" button.

**Never shown to participants:** condition names, hypotheses, expected results, accuracy or scores,
timers, percentages or elapsed time.
