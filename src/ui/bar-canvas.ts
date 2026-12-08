// Canvas renderer for one progress bar. Drawing is in original-pixel (opx) coordinates; the canvas
// backing store is sized in device pixels so the texture is drawn at full display resolution with
// sub-pixel positioning (no integer-pixel stepping of the ribbing).

import type { StudyConfig } from '../config';
import { ribbingStops, type RibbingSpec } from '../core/ribbing';
import type { BarFrame } from '../engine/presenter';

export class BarCanvas {
  readonly el: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly spec: RibbingSpec;
  private readonly W: number;
  private readonly H: number;

  constructor(private readonly cfg: StudyConfig) {
    const g = cfg.geometry_opx;
    this.W = g.track_width + 2 * g.border_width;
    this.H = g.track_height + 2 * g.border_width;
    this.el = document.createElement('canvas');
    this.el.className = 'bar-canvas';
    this.el.setAttribute('aria-hidden', 'true');
    const ctx = this.el.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    const a = cfg.appearance;
    this.spec = { wavelength: a.ribbing_wavelength_opx, lightPeakOffset: a.ribbing_light_peak_offset_opx, light: a.ribbing_light_color, dark: a.ribbing_dark_color };
  }

  /** s = CSS px per opx. */
  resize(s: number, dpr: number) {
    this.el.style.width = `${this.W * s}px`;
    this.el.style.height = `${this.H * s}px`;
    this.el.width = Math.round(this.W * s * dpr);
    this.el.height = Math.round(this.H * s * dpr);
  }

  draw(f: BarFrame) {
    const { ctx, cfg } = this;
    const g = cfg.geometry_opx;
    const a = cfg.appearance;
    const b = g.border_width;
    const w = g.track_width;
    const hgt = g.track_height;
    ctx.setTransform(this.el.width / this.W, 0, 0, this.el.height / this.H, 0, 0);
    ctx.fillStyle = a.border_color;
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.fillStyle = a.track_empty_color;
    ctx.fillRect(b, b, w, hgt);
    if (f.status === 'completed' && a.completed_bar_style === 'solid_green') {
      ctx.fillStyle = a.completed_fill_color;
      ctx.fillRect(b, b, w, hgt);
      return;
    }
    const fillW = f.status === 'pending' ? 0 : f.fill * w;
    if (fillW <= 0) return;
    const stops = ribbingStops(f.displacementOpx, w, this.spec);
    const x0 = stops[0].x;
    const x1 = stops[stops.length - 1].x;
    const grad = ctx.createLinearGradient(b + x0, 0, b + x1, 0);
    for (const s of stops) grad.addColorStop((s.x - x0) / (x1 - x0), s.color === 'light' ? this.spec.light : this.spec.dark);
    ctx.fillStyle = grad;
    ctx.fillRect(b, b, fillW, hgt);
  }
}
