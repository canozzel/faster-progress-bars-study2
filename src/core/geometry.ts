// Mapping from original pixels (opx) to CSS pixels, and the display-fit check.

import type { CalibrationProfile, CalibrationStatus, ScaleInfo } from '../types';

export interface ScaleConfig {
  original_px_per_mm: number;
  mode: string; // 'physical_calibrated' | 'css_one_to_one'
}

export interface DisplaySnapshot {
  device_pixel_ratio: number;
  screen_width: number;
  screen_height: number;
}

/** A calibration is only valid for the same screen size and device-pixel ratio (DPR also changes with browser zoom). */
export function calibrationStatus(cal: CalibrationProfile | null, now: DisplaySnapshot): CalibrationStatus {
  if (!cal) return 'uncalibrated';
  const same =
    Math.abs(cal.device_pixel_ratio - now.device_pixel_ratio) < 1e-6 &&
    cal.screen_width === now.screen_width &&
    cal.screen_height === now.screen_height;
  return same ? 'calibrated' : 'stale';
}

/**
 * physical_calibrated: 1 opx is drawn at its inferred original physical size (1 / original_px_per_mm mm),
 *   so the bar, the 128 opx/s fill and the Table 2 mm/s ribbing velocities all keep their physical values.
 * css_one_to_one: 1 opx = 1 CSS px. Internal ratios are preserved; physical size is unknown unless calibrated.
 */
export function computeScale(cfg: ScaleConfig, cal: CalibrationProfile | null, now: DisplaySnapshot): ScaleInfo {
  const status = calibrationStatus(cal, now);
  const calibrated = status === 'calibrated' && cal !== null;
  const cssPxPerMm = calibrated ? cal.css_px_per_mm : null;
  if (cfg.mode === 'physical_calibrated' && calibrated) {
    const s = cal.css_px_per_mm / cfg.original_px_per_mm;
    return {
      scale_mode_configured: cfg.mode,
      scale_mode_used: 'physical_calibrated',
      css_px_per_opx: s,
      calibration_status: status,
      css_px_per_mm: cssPxPerMm,
      mm_per_opx: 1 / cfg.original_px_per_mm,
    };
  }
  return {
    scale_mode_configured: cfg.mode,
    scale_mode_used: 'css_one_to_one',
    css_px_per_opx: 1,
    calibration_status: status,
    css_px_per_mm: cssPxPerMm,
    mm_per_opx: cssPxPerMm ? 1 / cssPxPerMm : null,
  };
}

export interface FitResult {
  fits: boolean;
  required_width: number;
  required_height: number;
  viewport_width: number;
  viewport_height: number;
}

/** Margin (CSS px) around the panel for the trial counter and the stop control. */
export const PANEL_MARGIN_CSS = { x: 32, y: 96 };

export function fitCheck(panelWidthOpx: number, panelHeightOpx: number, s: number, vw: number, vh: number): FitResult {
  const required_width = Math.ceil(panelWidthOpx * s + PANEL_MARGIN_CSS.x);
  const required_height = Math.ceil(panelHeightOpx * s + PANEL_MARGIN_CSS.y);
  return { fits: vw >= required_width && vh >= required_height, required_width, required_height, viewport_width: vw, viewport_height: vh };
}
