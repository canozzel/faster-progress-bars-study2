// Display measurement and interruption monitoring (browser only).

import type { DisplayInfo } from '../types';
import type { FrameClock } from '../engine/presenter';

export const browserClock: FrameClock = {
  now: () => performance.now(),
  requestFrame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (id) => cancelAnimationFrame(id),
};

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Median rAF interval over ~1 s → refresh-rate estimate (diagnostic only). */
export function estimateRefreshHz(durationMs = 1000): Promise<number | null> {
  return new Promise((resolve) => {
    const ts: number[] = [];
    const step = (t: number) => {
      ts.push(t);
      if (t - ts[0] < durationMs) requestAnimationFrame(step);
      else {
        const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b);
        const med = d[Math.floor(d.length / 2)];
        resolve(med ? Math.round((1000 / med) * 10) / 10 : null);
      }
    };
    requestAnimationFrame(step);
  });
}

export function displayInfo(estHz: number | null): DisplayInfo {
  return {
    user_agent: navigator.userAgent,
    viewport_width: window.innerWidth,
    viewport_height: window.innerHeight,
    screen_width: screen.width,
    screen_height: screen.height,
    device_pixel_ratio: window.devicePixelRatio,
    color_depth: screen.colorDepth,
    prefers_reduced_motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    est_refresh_hz: estHz,
    fullscreen: !!document.fullscreenElement,
  };
}

export type WatchEvent =
  | 'visibility_hidden'
  | 'visibility_visible'
  | 'window_blur'
  | 'window_focus'
  | 'resize'
  | 'dpr_change'
  | 'fullscreen_change'
  | 'pagehide';

/** Listens for anything that could invalidate a presentation and reports it. */
export class DisplayWatcher {
  private mq: MediaQueryList | null = null;
  private readonly offs: (() => void)[] = [];
  constructor(private readonly onEvent: (type: WatchEvent, detail: Record<string, unknown>) => void) {}

  attach() {
    const on = (target: Window | Document, ev: string, fn: (e: Event) => void) => {
      target.addEventListener(ev, fn);
      this.offs.push(() => target.removeEventListener(ev, fn));
    };
    on(document, 'visibilitychange', () => this.onEvent(document.visibilityState === 'hidden' ? 'visibility_hidden' : 'visibility_visible', {}));
    on(window, 'blur', () => this.onEvent('window_blur', {}));
    on(window, 'focus', () => this.onEvent('window_focus', {}));
    on(window, 'resize', () => this.onEvent('resize', { w: window.innerWidth, h: window.innerHeight }));
    on(window, 'pagehide', () => this.onEvent('pagehide', {}));
    on(document, 'fullscreenchange', () => this.onEvent('fullscreen_change', { fullscreen: !!document.fullscreenElement }));
    this.watchDpr();
  }

  private watchDpr() {
    this.mq?.removeEventListener('change', this.dprListener);
    this.mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    this.mq.addEventListener('change', this.dprListener);
  }
  private dprListener = () => {
    this.onEvent('dpr_change', { dpr: window.devicePixelRatio });
    this.watchDpr();
  };

  detach() {
    this.offs.splice(0).forEach((f) => f());
    this.mq?.removeEventListener('change', this.dprListener);
  }
}
