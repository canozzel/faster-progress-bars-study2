// Ribbing texture: a periodic triangle-wave blend between a light and a dark blue, measured from
// Figure 4 of the paper (period 100 opx, linear ramps). The texture is computed analytically for any
// offset, so there is no tile seam and no wrap-around jump.

export interface RibbingSpec {
  wavelength: number; // opx
  lightPeakOffset: number; // opx, position of a light peak when displacement = 0
  light: string; // #RRGGBB
  dark: string; // #RRGGBB
}

export interface GradientStop {
  x: number; // opx, track-local (0 = left inner edge of the track)
  color: 'light' | 'dark';
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Analytic intensity in [0,1]: 1 = light peak, 0 = dark trough. */
export function ribbingIntensity(x: number, displacement: number, spec: RibbingSpec): number {
  const u = mod(x - displacement - spec.lightPeakOffset, spec.wavelength) / spec.wavelength;
  return u < 0.5 ? 1 - 2 * u : 2 * u - 1;
}

/**
 * Alternating light/dark stops (every half wavelength) covering [-wavelength, width + wavelength].
 * A canvas linear gradient through these stops reproduces ribbingIntensity exactly
 * (linear interpolation between adjacent peaks/troughs).
 */
export function ribbingStops(displacement: number, width: number, spec: RibbingSpec): GradientStop[] {
  const half = spec.wavelength / 2;
  const base = displacement + spec.lightPeakOffset; // a light peak position
  const kStart = Math.floor((-spec.wavelength - base) / half);
  const stops: GradientStop[] = [];
  for (let k = kStart; ; k++) {
    const x = base + k * half;
    stops.push({ x, color: mod(k, 2) === 0 ? 'light' : 'dark' });
    if (x > width + spec.wavelength) break;
  }
  return stops;
}

/** Intensity at x obtained by linear interpolation through the stops (used to verify the gradient). */
export function intensityFromStops(x: number, stops: GradientStop[]): number {
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (x >= a.x && x <= b.x) {
      const f = (x - a.x) / (b.x - a.x);
      const ia = a.color === 'light' ? 1 : 0;
      const ib = b.color === 'light' ? 1 : 0;
      return ia + (ib - ia) * f;
    }
  }
  throw new Error(`x=${x} outside stop range`);
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

export function mixColor(spec: RibbingSpec, intensity: number): [number, number, number] {
  const l = hexToRgb(spec.light);
  const d = hexToRgb(spec.dark);
  return [0, 1, 2].map((i) => d[i] + (l[i] - d[i]) * intensity) as [number, number, number];
}
