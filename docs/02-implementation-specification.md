# 02 — Implementation specification: study configuration and stimulus parameters

Single source of truth: `src/config/study-config.json` (version `study2-config-1.0.0`). The app shows
its SHA-256-based hash in the dashboard and records `configuration_version` + `configuration_hash`
in every session. **Bump `config_version` for any change and do not change it during data
collection.** Source tags (E/I1/F/R) refer to `01-methodological-audit.md`.

## 1. Coordinate system and units

| Term | Meaning |
|------|---------|
| **opx** (original pixel) | Unit of the 2010 interface. Track = 640 opx wide. All geometry and the ribbing wavelength are specified in opx. |
| **CSS px** | Browser layout pixel. Not a physical unit; it depends on the OS scaling and the browser zoom. |
| **device px** | Physical screen pixel = CSS px × `devicePixelRatio`. The canvas backing store is sized in device px. |
| **mm** | Physical millimetre on the screen surface; only known after ruler calibration. |
| x axis | Grows to the right (= fill direction). Positive ribbing velocity = rightward = "forward". |
| time | Milliseconds on the monotonic `performance.now()` / `requestAnimationFrame` timestamp clock. |

`original_px_per_mm = 136 / 31.3 = 4.345048` (inferred, audit §3).

**Scale modes** (`scale.mode`):

* `physical_calibrated` (default): `css_px_per_opx = calibrated_css_px_per_mm / 4.345048`. 1 opx is
  drawn at 0.2301 mm. Requires a valid calibration for the current screen size and DPR.
* `css_one_to_one` (fallback when uncalibrated): `css_px_per_opx = 1`. Session flagged
  `calibration_uncalibrated` (or `_stale`). Main mode is blocked unless calibrated
  (`require_calibration_for_main: true`).

The scale is frozen in the session record at session start. If the DPR changes later (browser zoom,
different monitor), trials are blocked (`device_pixel_ratio_changed_since_session_start`).

## 2. Geometry (opx; scaled by `css_px_per_opx`)

Measured from Figure 1 (embedded 770 × 412 px screenshot) and Figure 4 (642 × 53 px).

| Parameter | Value | Source |
|-----------|-------|--------|
| Track (fill area) | 640 × 49 | F |
| Border | 1, `#000000`, outside the track → outer box 642 × 51 | F |
| Panel | 770 × 412 | F (Fig. 1 extent) |
| Label "A" / bar A top-left | (20, 12) / (100, 49) | F |
| Label "B" / bar B top-left | (20, 162) / (100, 199) | F |
| Replay button | centred, y = 305, 95 × 21 | F |
| Response buttons | 3 × (196 × 21), gap 5, y = 372, centred under the bars | F |
| Label font / button font | 19 / 12 opx | F (approx.) |

If the panel (+ 32 × 96 CSS px margin) does not fit the viewport, the trial is **blocked**; nothing is
resized.

## 3. Appearance (identical for all conditions)

| Parameter | Value | Source |
|-----------|-------|--------|
| Ribbing profile | Triangle wave (linear ramps) | F (Fig. 4) |
| Ribbing wavelength | 100 opx | F |
| Light peak position at displacement 0 | 25 opx from track's left edge | F/R |
| Light / dark colour | `#87C2FF` / `#0268CC` | F |
| Unfilled track | `#FFFFFF` | F |
| Completed bar | solid `#00FF00` (`completed_bar_style: solid_green`) | F (Fig. 1) / R |
| Panel background | `#EEEEEE` (flat) | R |
| Running label | "A  - Running" / "B  - Running" while that bar runs | F |
| Trial counter | outside the panel; hidden during presentation | R |

Rendering: HTML canvas 2D, one canvas per bar, backing store in device pixels, drawn in opx via a
transform. The ribbing is a `createLinearGradient` with alternating light/dark stops every 50 opx
computed analytically from the current displacement, so there is **no tile seam or wrap jump**; the
unit test `gradient stops reproduce the analytic texture at any offset` verifies this. Colours are
interpolated in sRGB, like the Figure 4 bitmap.

## 4. Conditions (Table 2, E)

| id | code | v0 (mm/s) | v1 (mm/s) | v0 / v1 (opx/s) | total displacement in 5 s (mm) |
|----|------|-----------|-----------|-----------------|------------------------------|
| `still` | 1 | 0 | 0 | 0 / 0 | 0 |
| `backward_accelerating` | 2 | −7.8 | −31.3 | −33.9 / −136.0 | −97.75 |
| `backward_decelerating` | 3 | −31.3 | −7.8 | −136.0 / −33.9 | −97.75 |
| `backward_constant` | 4 | −15.6 | −15.6 | −67.8 | −78.0 |
| `forward_accelerating` | 5 | +7.8 | +31.3 | +33.9 / +136.0 | +97.75 |
| `forward_decelerating` | 6 | +31.3 | +7.8 | +136.0 / +33.9 | +97.75 |
| `forward_constant` | 7 | +15.6 | +15.6 | +67.8 | +78.0 |

Trial IDs use the codes: `M_25` = first `backward_accelerating`, second `forward_accelerating`.

## 5. Kinematics (per bar, t = time since that bar's nominal onset, T = 5000 ms)

```
fill(t)  = clamp(t / T, 0, 1)                      # identical in all conditions (128 opx/s)
v(t)     = v0 + (v1 − v0) · t/T                    # linear-in-time interpolation (R)
x(t)     = v0·t + ½ (v1 − v0) · t² / T             # exact integral; t, T in seconds; mm
x_opx(t) = x(t) · 4.345048
```
`t` is clamped to `[0, T]`, so the pattern stops at completion. Every visual quantity is a function
of elapsed time only; frame rate is irrelevant (tested at 60, 75, 120, 144 Hz and with jitter).

## 6. Trial timing

| Parameter | Value | Source |
|-----------|-------|--------|
| Bar duration | 5000 ms (requested) | I1 |
| Inter-bar interval | 0 ms: bar B's timeline starts at bar A's *nominal* end (t0 + 5000), so frame quantisation does not accumulate | I1 / R |
| Bar A completion | first frame with t ≥ 5000; bar turns solid green | F/R |
| Response controls | enabled only after bar B completes in a **valid** attempt | I1 / R |
| Pre-trial delay | 1000 ms with both bars empty | R |
| Next trial | starts after the response is saved | I1 |
| Replay | "Replay" re-runs the same pair (same order, same parameters); allowed any number of times | I1 |
| Practice | 2 trials, ordered pairs drawn at random from the 49 (independent PRNG stream), no feedback, stored with `is_practice = true` | R (added) |
| Breaks | none scheduled; participants may pause while the response controls are shown (no time limit) | R |

## 7. Randomisation

`mulberry32` PRNG seeded with an unsigned 32-bit integer (crypto-random unless the researcher enters
one) + in-place Fisher–Yates (Durstenfeld) shuffle of the 49 ordered pairs in canonical order
(`SCHEDULE_ALGORITHM = mulberry32+fisher-yates-durstenfeld/v1`). Practice uses
`mulberry32(seed XOR 0x9E3779B9)`. The full schedule is generated once at session creation and
written in the same IndexedDB transaction as the session; it is never regenerated.

## 8. Timing diagnostics and validity (thresholds are *not* validated standards)

| Rule (config key) | Default | Effect |
|---|---|---|
| Page hidden (`invalidate_on_visibility_hidden`) | true | abort attempt now, invalid |
| Window blur (`invalidate_on_window_blur`) | true | abort, invalid |
| Resize / fullscreen change (`invalidate_on_resize`) | true | abort, invalid |
| DPR change (`invalidate_on_dpr_change`) | true | abort, invalid |
| Frame interval > `max_frame_interval_ms_invalidates` | 100 ms | abort, invalid (`frame_gap`; covers sleep/stalls) |
| Observed bar duration − 5000 > `duration_overrun_flag_ms` | 50 ms | flag only (`invalidate_on_duration_overrun: false`) |
| Long frame | > 1.5 × median interval | counted per bar |
| Page unload / reload / crash | — | attempt left `running` is marked `interrupted` (`page_unload_or_reload`) on resume |

An invalid attempt is kept, the participant sees a neutral notice, and the **full pair** is shown
again (`attempt_kind = restart`) before any response. Evaluate the thresholds in the pilot and freeze
them before main collection.

**Observed frame quantisation (headless Chrome, 60 Hz).** The completion frame is the first frame
with t ≥ 5000 ms. At 60 Hz, 300 frames take ≈ 4999.8 ms, so completion is logged on frame 301 at
≈ 5016.3 ms (observed range 5016.1–5016.5 ms over 52 valid attempts in the end-to-end test); on the
preceding frame the bar is already 99.996 % filled. The same quantisation applies equally to every
condition and to both bars of a pair, so it cannot favour one condition.

Per-bar timing recorded: nominal start, first frame, completion frame, observed duration
(completion frame − nominal start), frame count, mean/max frame interval, long-frame count. These
are software timestamps (rAF frame time), not photon onset.
