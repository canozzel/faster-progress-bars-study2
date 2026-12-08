// Stimulus kinematics. Everything is a pure function of elapsed time (never frame count).
//
// Coordinate system:
//   * "opx" = original pixel, the unit of the 2010 interface (track = 640 opx wide).
//   * x grows to the right (the fill direction). Positive ribbing velocity = rightward = "forward".
//   * Ribbing velocities are specified in mm/s (Table 2) and converted to opx/s with
//     original_px_per_mm (inferred from the paper; see docs/01-methodological-audit.md).

import type { Condition } from '../types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Fill fraction 0..1. Constant rate: identical for every condition. */
export function fillFraction(elapsedMs: number, durationMs: number): number {
  return clamp(elapsedMs / durationMs, 0, 1);
}

/** Ribbing velocity (mm/s) at elapsed time t; linear interpolation in time (reconstruction assumption). */
export function ribbingVelocityMmS(c: Pick<Condition, 'v0_mm_s' | 'v1_mm_s'>, elapsedMs: number, durationMs: number): number {
  const t = clamp(elapsedMs, 0, durationMs);
  return c.v0_mm_s + (c.v1_mm_s - c.v0_mm_s) * (t / durationMs);
}

/**
 * Ribbing displacement (mm) since bar onset, the exact integral of the linear velocity profile:
 *   x(t) = v0·t + ½·(v1 − v0)·t²/T     (t, T in seconds)
 * Time is clamped to [0, T], so the pattern stops moving once the bar is complete.
 */
export function ribbingDisplacementMm(c: Pick<Condition, 'v0_mm_s' | 'v1_mm_s'>, elapsedMs: number, durationMs: number): number {
  const t = clamp(elapsedMs, 0, durationMs) / 1000;
  const T = durationMs / 1000;
  return c.v0_mm_s * t + 0.5 * (c.v1_mm_s - c.v0_mm_s) * (t * t) / T;
}

export function ribbingDisplacementOpx(
  c: Pick<Condition, 'v0_mm_s' | 'v1_mm_s'>,
  elapsedMs: number,
  durationMs: number,
  originalPxPerMm: number,
): number {
  return ribbingDisplacementMm(c, elapsedMs, durationMs) * originalPxPerMm;
}
