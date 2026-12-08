# 01 — Methodological audit of the source paper (Study 2)

**Source.** Chris Harrison, Zhiquan Yeo, Scott E. Hudson. 2010. *Faster Progress Bars: Manipulating
Perceived Duration with Visual Augmentations.* CHI 2010, pp. 1545–1548. DOI 10.1145/1753326.1753556.
The PDF is a 4-page CHI note. Page numbers below are the proceedings page numbers (1545 = p.1 of the PDF).

**Scope of this replication.** Study 2 only (ribbed progress bars). Study 1 (pulsation), Study 3
(pulsating vs. ribbed vs. solid) and Study 4 (adaptive duration matching) are **not** implemented.
The paper's "11 %" figure (abstract, p.1545; conclusion, p.1548) is a **Study 4** result and is not a
Study 2 result; this project does not estimate it.

**Status of this replication.** Reconstruction-based. We did not obtain or use the authors' software
or graphical assets. Every visual/timing value below that is not marked *Explicit* is our
reconstruction.

Legend: **E** = explicitly reported for Study 2 · **I1** = inherited from the Study 1 procedure
(Study 2 says it used "the same study interface (Figure 1)" and "the same participants", p.1546) ·
**F** = inferred from a figure or a numerical relationship in the paper · **R** = reconstruction
decision (not specified in the paper).

## 1. Design

| # | Item | Source | Value / decision | Where |
|---|------|--------|------------------|-------|
| 1 | Seven ribbed behaviours | E | Still; Backwards Accel./Decel./Const.; Forwards Accel./Decel./Const. | Table 2, p.1546 |
| 2 | Initial / end ribbing velocities | E | 0/0; −7.8/−31.3; −31.3/−7.8; −15.6/−15.6; 7.8/31.3; 31.3/7.8; 15.6/15.6 mm/s | Table 2 |
| 3 | Sign convention | E | Negative = ribbing moves left, opposite to the direction of progress | Table 2 caption |
| 4 | Fill speed | E | Progress bar moved right at 128 px/s | Table 2 caption |
| 5 | Bar duration | I1 | Each bar took five seconds | p.1546 col.1 ("each of which took five seconds") |
| 6 | Fill travel | F | 128 px/s × 5 s = 640 px; confirmed by Figure 1, where the bar's inner track measures ≈ 640 px (outer box x = 100…740 in the 770-px-wide embedded screenshot) | Fig. 1, Table 2 |
| 7 | Within-subjects, all 49 ordered pairs, incl. self-pairs and both orders | E | 7 × 7 = 49 trials per participant | p.1546 col.2 |
| 8 | Order randomised | E | "Presentation order was also randomized." Method (seeded Fisher–Yates) is **R** | p.1546 |
| 9 | Sequential presentation, second bar starts when first finishes | I1 | "when the first one finished, the second one began"; sequential to hide equal durations | p.1546 col.1 |
| 10 | Response options | I1 | first faster / second faster / equal duration; Figure 1 buttons read "A Faster", "B Faster", "Equal Speeds" | p.1546; Fig. 1 |
| 11 | Next trial begins once an answer is given | I1 | p.1546 col.1 |
| 12 | Replay permitted | I1 | "Participants could replay the progress bars if desired." | p.1546 col.1 |
| 13 | No correctness feedback | R | Not mentioned in the paper; there is no correct answer to give | — |
| 14 | Participants | E/I1 | Same 20 participants as Study 1 (7 female, mean age 23) | p.1545 col.2; p.1546 |
| 15 | Study 1 vs Study 2 order within a participant | — | **Not reported** | — |
| 16 | Practice trials, breaks, instructions wording, consent, debrief | — | **Not reported** | — |
| 17 | Hardware, display, viewing distance, software | — | **Not reported** (Figure 1 suggests a Mac OS X application) | — |

## 2. Stimulus appearance

| # | Item | Source | Value / decision |
|---|------|--------|------------------|
| 18 | Ribbing appearance | F | Figure 4 (embedded bitmap 642 × 53 px, apparently a native-resolution screenshot): vertical bands, **triangle-wave** blend between dark blue ≈ RGB(2,104,204) `#0268CC` and light blue ≈ RGB(135,194,255) `#87C2FF`; measured linear ramps of ≈ 2.6 RGB units/px. |
| 19 | Ribbing wavelength | F | **100 px** (light peaks at x = 25, 125, 225, 325, 425; dark troughs at 75, 175, 275, 375 in Figure 4). |
| 20 | Track size and border | F | Inner track ≈ 640 × 49 px with a 1-px black border (Figures 1 and 4). Unfilled part white. |
| 21 | "Still" condition | E/F | Same ribbing texture, velocity 0 (Table 2, "Still (no velocity)"); it is not a solid bar. |
| 22 | Completed-bar appearance | F/R | Figure 1 (Study 1 screenshot) shows the finished bar A filled **solid green**. Study 2 used "the same study interface", so we keep this. Whether ribbed bars also turned green is not stated (**R**; configurable `completed_bar_style`). |
| 23 | Layout | F | Figure 1: label "A" above the first bar, label "B  - Running" above the second; bars at **separate vertical positions** (not the same location); centred "Replay" button; three response buttons in a row below. Reproduced with geometry measured from Figure 1. |
| 24 | Window background | F/R | Figure 1 shows an Aqua pin-striped grey (≈ 236/240). We use flat `#EEEEEE` (**R**). |
| 25 | Running label | F | "– Running" appears next to the active bar's label in Figure 1. Kept (configurable). |
| 26 | Ribbing anti-aliasing / sub-pixel motion | R | Unknown in original; we draw at device resolution with sub-pixel positioning. |
| 27 | Initial ribbing phase | R | Same for all conditions: light peak 25 opx from the track's left edge at bar onset (as in Fig. 4 snapshot; the snapshot's time is unknown). |

## 3. Physical scale (key inference)

The paper reports ribbing speed in mm/s but fill speed in px/s, and never gives the display's pixel
density. It does, however, state (p.1547 col.1) that Backwards Accelerating ribbing gives *"the
highest relative velocity of any behavior (264 pixels per second near the conclusion)"*. Relative
velocity = fill (128 px/s to the right) − ribbing (−v px/s) ⇒ 31.3 mm/s ≡ 136 px/s ⇒
**4.345 px/mm (≈ 110 ppi)**. The other velocities are consistent with this: 7.8 and 15.6 mm/s ≈ 33.9
and 67.8 px/s (≈ 34 and 68 px/s, i.e. ¼ and ½ of 136). This is an **inference (F)**, used as
`scale.original_px_per_mm`. We call the 2010 pixel an "original pixel" (opx).

**Decision (R):** with a ruler calibration, the app draws one opx at 1/4.345 mm. Then the bar
(147.3 mm × 11.3 mm), the fill speed (29.46 mm/s) and the Table 2 ribbing speeds in mm/s are all
reproduced physically **and** the ratio between ribbing and fill speed (which the 264 px/s statement
fixes) is preserved. Without calibration the app draws 1 opx = 1 CSS px (internal ratios preserved,
physical size unknown) and flags the session `uncalibrated`. Main mode requires calibration.
Mixing calibrated mm for the ribbing with uncalibrated CSS px for the fill was rejected because it
would change the ribbing/fill speed ratio that drives the induced-motion manipulation.

## 4. Kinematics

| # | Item | Source | Decision |
|---|------|--------|----------|
| 28 | Fill progression | E (implied) | Constant rate (128 px/s), identical in every condition. |
| 29 | Velocity interpolation | — / R | Not specified (Table 2 gives initial and end values only; Study 1's table uses "0 % / 100 % progress"). **Linear in time** (= linear in progress, because fill is linear): v(t) = v0 + (v1 − v0)·t/T. |
| 30 | Displacement | R (follows from 29) | Exact integral: x(t) = v0·t + ½(v1 − v0)·t²/T. Not v(t)·t. |
| 31 | Ribbing reference frame | F | Velocities are relative to the screen/bar (that is the only reading that gives 128 + 136 = 264 px/s relative to the fill). The pattern is anchored in bar coordinates; the fill reveals it. |
| 32 | After completion | R | Ribbing time is clamped at T (and, by default, completed bars turn solid green per Figure 1). |

## 5. Analysis in the paper

* Preference metric (I1, p.1546): per comparison, average of +1 (first behaviour of the pair
  preferred = perceived faster), −1 (second preferred), 0 (equal); both presentation orders combined.
  Worked example: 16 vs 6 with 18 equal over 40 comparisons ⇒ (16 − 6)/40 = 0.25.
* Figure 5 scores are all multiples of 0.025 = 1/40, consistent with **40 responses per unordered
  pair = 20 participants × 2 orders (F)**.
* Tests: "two-sided sign test of the null hypothesis that each function was equally likely to be
  preferred" (I1, p.1546). Tie handling, unit of analysis (responses vs. participants) and
  multiple-comparison correction are **not reported**; the counts suggest responses were pooled across
  participants. Grouped comparisons (direction; change in velocity) are reported for Study 2 without
  details of how groups were formed.
* Study 2 results (for orientation only; **not** hard-coded anywhere): backwards-moving ribbing
  preferred over still and forward; Backwards Decelerating had the highest mean preference (0.34)
  over all other behaviours, Backwards Accelerating 0.29; see Figure 5.

## 6. What we therefore implement

See `02-implementation-specification.md` for all values and `08-deviations-and-open-decisions.md`
for every deviation and every decision that needs researcher review.
