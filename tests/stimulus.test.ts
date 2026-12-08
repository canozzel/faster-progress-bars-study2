import { describe, expect, it } from 'vitest';
import { studyConfig } from '../src/config';
import { computeScale, fitCheck } from '../src/core/geometry';
import { fillFraction, ribbingDisplacementMm, ribbingVelocityMmS } from '../src/core/kinematics';
import { intensityFromStops, mixColor, ribbingIntensity, ribbingStops, type RibbingSpec } from '../src/core/ribbing';
import type { ConditionId } from '../src/types';

const C = studyConfig.conditions;
const D = studyConfig.timing.bar_duration_ms;
const byId = (id: ConditionId) => C.find((c) => c.id === id)!;
const spec: RibbingSpec = {
  wavelength: studyConfig.appearance.ribbing_wavelength_opx,
  lightPeakOffset: studyConfig.appearance.ribbing_light_peak_offset_opx,
  light: studyConfig.appearance.ribbing_light_color,
  dark: studyConfig.appearance.ribbing_dark_color,
};

describe('conditions (Table 2)', () => {
  it('has the seven conditions with the published endpoint velocities and a 5000 ms duration', () => {
    expect(D).toBe(5000);
    const table: Record<string, [number, number]> = {
      still: [0, 0],
      backward_accelerating: [-7.8, -31.3],
      backward_decelerating: [-31.3, -7.8],
      backward_constant: [-15.6, -15.6],
      forward_accelerating: [7.8, 31.3],
      forward_decelerating: [31.3, 7.8],
      forward_constant: [15.6, 15.6],
    };
    expect(C.map((c) => c.id)).toEqual(Object.keys(table));
    for (const c of C) {
      expect([c.v0_mm_s, c.v1_mm_s]).toEqual(table[c.id]);
      expect(ribbingVelocityMmS(c, 0, D)).toBeCloseTo(table[c.id][0], 10);
      expect(ribbingVelocityMmS(c, D, D)).toBeCloseTo(table[c.id][1], 10);
    }
  });

  it('original px/mm reproduces the paper\'s 264 px/s relative velocity for Backwards Accel.', () => {
    const k = studyConfig.scale.original_px_per_mm;
    const relative = 128 + Math.abs(byId('backward_accelerating').v1_mm_s) * k;
    expect(relative).toBeCloseTo(264, 6);
    expect(studyConfig.scale.fill_travel_opx / (D / 1000)).toBe(128);
  });
});

describe('fill', () => {
  it('is linear in time and identical across conditions', () => {
    for (const t of [0, 1, 1250, 2500, 3333.3, 4999, 5000, 7000]) {
      expect(fillFraction(t, D)).toBeCloseTo(Math.min(1, t / D), 12);
    }
    expect(fillFraction(-5, D)).toBe(0);
  });
});

describe('ribbing displacement', () => {
  it('still has zero movement at every time', () => {
    for (let t = 0; t <= D; t += 250) expect(ribbingDisplacementMm(byId('still'), t, D)).toBe(0);
  });

  it('direction: backward conditions move left (negative), forward move right (positive)', () => {
    for (const c of C) {
      const x = ribbingDisplacementMm(c, D, D);
      if (c.id.startsWith('backward')) expect(x).toBeLessThan(0);
      if (c.id.startsWith('forward')) expect(x).toBeGreaterThan(0);
    }
  });

  it('is the exact integral of the linear velocity (not v(t)·t)', () => {
    for (const c of C) {
      // Numerical integration with a fine trapezoid rule
      for (const tEnd of [1000, 2500, 5000]) {
        let num = 0;
        const steps = 10000;
        for (let i = 0; i < steps; i++) {
          const a = (tEnd * i) / steps;
          const b = (tEnd * (i + 1)) / steps;
          num += ((ribbingVelocityMmS(c, a, D) + ribbingVelocityMmS(c, b, D)) / 2) * ((b - a) / 1000);
        }
        expect(ribbingDisplacementMm(c, tEnd, D)).toBeCloseTo(num, 6);
      }
    }
    // Closed form at T: mean velocity × T
    const acc = byId('backward_accelerating');
    expect(ribbingDisplacementMm(acc, D, D)).toBeCloseTo(((-7.8 + -31.3) / 2) * 5, 10);
    // The wrong implementation v(T)·T would give -156.5 mm; ensure we are not doing that.
    expect(ribbingDisplacementMm(acc, D, D)).not.toBeCloseTo(-31.3 * 5, 1);
  });

  it('accelerating vs decelerating: same total distance, different time course', () => {
    const a = byId('forward_accelerating');
    const d = byId('forward_decelerating');
    expect(ribbingDisplacementMm(a, D, D)).toBeCloseTo(ribbingDisplacementMm(d, D, D), 10);
    expect(ribbingDisplacementMm(a, D / 2, D)).toBeLessThan(ribbingDisplacementMm(d, D / 2, D));
  });

  it('stops moving after completion (time clamped)', () => {
    for (const c of C) expect(ribbingDisplacementMm(c, D + 2000, D)).toBe(ribbingDisplacementMm(c, D, D));
  });
});

describe('ribbing texture', () => {
  it('matches the Figure 4 measurements: period 100 opx, light peak at 25, dark trough at 75', () => {
    expect(ribbingIntensity(25, 0, spec)).toBeCloseTo(1, 12);
    expect(ribbingIntensity(75, 0, spec)).toBeCloseTo(0, 12);
    expect(ribbingIntensity(125, 0, spec)).toBeCloseTo(1, 12);
    expect(ribbingIntensity(50, 0, spec)).toBeCloseTo(0.5, 12);
    expect(mixColor(spec, 1)).toEqual([0x87, 0xc2, 0xff]);
    expect(mixColor(spec, 0)).toEqual([0x02, 0x68, 0xcc]);
  });

  it('gradient stops reproduce the analytic texture at any offset (seamless, no wrap jump)', () => {
    const offsets = [0, 0.37, 49.99, 50, 99.999, 100, 100.001, -0.001, -250.5, 431.2, -97.75 * studyConfig.scale.original_px_per_mm];
    for (const off of offsets) {
      const stops = ribbingStops(off, 640, spec);
      expect(stops[0].x).toBeLessThanOrEqual(0);
      expect(stops[stops.length - 1].x).toBeGreaterThanOrEqual(640);
      for (let x = 0; x <= 640; x += 0.5) {
        expect(intensityFromStops(x, stops)).toBeCloseTo(ribbingIntensity(x, off, spec), 9);
      }
    }
  });

  it('moving the texture by one wavelength leaves the image unchanged (periodicity)', () => {
    for (let x = 0; x < 640; x += 3.3) expect(ribbingIntensity(x, 17.2, spec)).toBeCloseTo(ribbingIntensity(x, 117.2, spec), 9);
  });

  it('the texture is continuous in time: tiny time steps give tiny image changes', () => {
    const c = byId('backward_decelerating');
    const k = studyConfig.scale.original_px_per_mm;
    for (let t = 0; t < D; t += 37) {
      const d0 = ribbingDisplacementMm(c, t, D) * k;
      const d1 = ribbingDisplacementMm(c, t + 1, D) * k; // 1 ms later
      for (let x = 0; x < 640; x += 10) {
        expect(Math.abs(ribbingIntensity(x, d1, spec) - ribbingIntensity(x, d0, spec))).toBeLessThan(0.01);
      }
    }
  });
});

describe('geometry / scale', () => {
  const disp = { device_pixel_ratio: 2, screen_width: 1440, screen_height: 900 };
  const cal = {
    method: 'ruler' as const,
    reference_css_px: 500,
    measured_mm: 100,
    css_px_per_mm: 5,
    device_pixel_ratio: 2,
    screen_width: 1440,
    screen_height: 900,
    user_agent: 'x',
    created_at: 'x',
  };
  it('physical mode scales 1 opx to its inferred original physical size', () => {
    const s = computeScale(studyConfig.scale, cal, disp);
    expect(s.scale_mode_used).toBe('physical_calibrated');
    expect(s.css_px_per_opx).toBeCloseTo(5 / studyConfig.scale.original_px_per_mm, 12);
    // Ribbing speed in physical mm/s on screen equals Table 2:
    const opxPerS = 31.3 * studyConfig.scale.original_px_per_mm;
    expect((opxPerS * s.css_px_per_opx) / cal.css_px_per_mm).toBeCloseTo(31.3, 9);
  });
  it('uncalibrated or stale calibration falls back to 1:1 and says so', () => {
    expect(computeScale(studyConfig.scale, null, disp)).toMatchObject({ scale_mode_used: 'css_one_to_one', calibration_status: 'uncalibrated', css_px_per_opx: 1 });
    expect(computeScale(studyConfig.scale, cal, { ...disp, device_pixel_ratio: 1 })).toMatchObject({ calibration_status: 'stale', css_px_per_opx: 1 });
  });
  it('fit check blocks small viewports instead of shrinking the bar', () => {
    expect(fitCheck(770, 412, 1, 1440, 900).fits).toBe(true);
    expect(fitCheck(770, 412, 1, 700, 900).fits).toBe(false);
    expect(fitCheck(770, 412, 1.5, 1100, 900).fits).toBe(false);
  });
  it('geometry is shared by all conditions (single config object, no per-condition overrides)', () => {
    for (const c of C) expect(Object.keys(c).sort()).toEqual(['code', 'id', 'label', 'v0_mm_s', 'v1_mm_s']);
  });
});
