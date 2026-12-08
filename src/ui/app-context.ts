import type { Store } from '../data/store';

export interface AppContext {
  /** Local IndexedDB: recovery copy + outbox (not the central record). */
  store: Store;
  configHash: string;
  root: HTMLElement;
  estRefreshHz: number | null;
}

export function displaySnapshot() {
  return { device_pixel_ratio: window.devicePixelRatio, screen_width: screen.width, screen_height: screen.height };
}
