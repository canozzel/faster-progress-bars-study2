// Remote participation: technical device check and screen calibration (card or ruler).
// Technical measurements and participant self-report are kept strictly separate.

import { materials as M, studyConfig as cfg } from '../config';
import { PANEL_MARGIN_CSS } from '../core/geometry';
import type { CalibrationProfile, DeviceCheck } from '../types';
import { h } from './dom';

/** Minimum CSS size needed at 1 CSS px per original px (before calibration). */
export function minimumUnscaledSize() {
  const g = cfg.geometry_opx;
  return { w: g.panel_width + PANEL_MARGIN_CSS.x, h: g.panel_height + PANEL_MARGIN_CSS.y };
}

export function technicalDeviceCheck(): DeviceCheck {
  const fine = matchMedia('(any-pointer: fine)').matches;
  const coarseOnly = matchMedia('(pointer: coarse)').matches && !fine;
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints || 0;
  // iPadOS reports a desktop ("Macintosh") user agent but has touch points.
  const mobileUA = /Mobi|Android|iPhone|iPod|iPad|Windows Phone|Silk|Kindle/i.test(ua) || (/Macintosh/.test(ua) && touch > 1);
  const min = minimumUnscaledSize();
  const screenOk = screen.width >= min.w && screen.height >= min.h;
  const reasons: string[] = [];
  if (mobileUA) reasons.push('mobile_or_tablet_user_agent');
  if (!fine) reasons.push('no_fine_pointer');
  if (coarseOnly) reasons.push('coarse_pointer_only');
  if (!screenOk) reasons.push(`screen_smaller_than_${min.w}x${min.h}`);
  return {
    fine_pointer_available: fine,
    coarse_pointer_only: coarseOnly,
    max_touch_points: touch,
    mobile_user_agent: mobileUA,
    viewport_ok_unscaled: window.innerWidth >= min.w && window.innerHeight >= min.h,
    eligible: reasons.length === 0,
    reasons,
    checked_at: new Date().toISOString(),
  };
}

export function profileBase() {
  return { device_pixel_ratio: window.devicePixelRatio, screen_width: screen.width, screen_height: screen.height, user_agent: navigator.userAgent, created_at: new Date().toISOString() };
}

export function plausible(pxPerMm: number) {
  const [lo, hi] = cfg.remote.plausible_css_px_per_mm;
  return pxPerMm >= lo && pxPerMm <= hi;
}

/**
 * Card matching: one setting. Starts from `startWidth` CSS px; resolves with the chosen width.
 * Controls: Smaller/Larger (1 px; Shift = 10 px), slider, arrow keys.
 */
export function cardSetting(root: HTMLElement, startWidth: number, label: string): Promise<number> {
  return new Promise((resolve) => {
    const R = cfg.remote;
    let w = startWidth;
    const card = h('div', { class: 'cal-card', 'aria-label': 'Adjustable card outline' });
    const slider = h('input', { type: 'range', min: 150, max: 900, step: 1, value: w, 'aria-label': 'Rectangle width' });
    const set = (v: number) => {
      w = Math.max(150, Math.min(900, Math.round(v)));
      card.style.width = `${w}px`;
      card.style.height = `${(w * R.card_height_mm) / R.card_width_mm}px`;
      slider.value = String(w);
    };
    slider.addEventListener('input', () => set(Number(slider.value)));
    const step = (sign: number) => (e: Event) => set(w + sign * ((e as MouseEvent).shiftKey ? 10 : 1));
    const done = h('button', { class: 'primary', type: 'button' }, M.labels.done_matching);
    const wrap = h(
      'section',
      { class: 'cal-wrap', tabindex: 0 },
      h('p', { class: 'muted' }, label),
      h('div', { class: 'cal-card-area' }, card),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: step(-1) }, `− ${M.labels.smaller}`), slider, h('button', { type: 'button', onclick: step(1) }, `+ ${M.labels.larger}`)),
      h('div', { class: 'row' }, done),
    );
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') (e.preventDefault(), set(w - (e.shiftKey ? 10 : 1)));
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') (e.preventDefault(), set(w + (e.shiftKey ? 10 : 1)));
    });
    done.addEventListener('click', () => resolve(w));
    set(w);
    root.replaceChildren(wrap);
    wrap.focus();
  });
}

/** Repeated card settings → profile with measured uncertainty (half-range / mean). */
export async function runCardCalibration(root: HTMLElement, onInconsistent: () => void): Promise<CalibrationProfile | null> {
  const R = cfg.remote;
  const starts = [220, 620, 380];
  const widths: number[] = [];
  for (let i = 0; i < R.card_max_repeats; i++) {
    const w = await cardSetting(root, starts[i % starts.length], `Setting ${i + 1}`);
    widths.push(w);
    if (widths.length >= R.card_repeats) {
      const ppm = widths.map((x) => x / R.card_width_mm);
      const mean = ppm.reduce((a, b) => a + b, 0) / ppm.length;
      const half = (Math.max(...ppm) - Math.min(...ppm)) / 2;
      if (half / mean <= R.card_tolerance_rel || widths.length === R.card_max_repeats) {
        if (half / mean > R.card_tolerance_rel) return null; // still inconsistent after the maximum
        return { method: 'card', reference_css_px: mean * R.card_width_mm, measured_mm: R.card_width_mm, css_px_per_mm: mean, repeats: ppm, uncertainty_rel: half / mean, adjust_step_css_px: 1, ...profileBase() };
      }
      onInconsistent();
    }
  }
  return null;
}
