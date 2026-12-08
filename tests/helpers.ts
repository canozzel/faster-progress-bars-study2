import { IDBFactory } from 'fake-indexeddb';
import { studyConfig } from '../src/config';
import { Store } from '../src/data/store';
import type { FrameClock, PairFrame } from '../src/engine/presenter';
import { TrialRunner, type RunnerState } from '../src/engine/runner';
import { buildSession } from '../src/engine/session-factory';
import type { Mode, SessionRecord, TrialRecord } from '../src/types';

export const tick = () => new Promise<void>((r) => setImmediate(r));

/**
 * Simulated display clock. Each requested frame fires on a macrotask with a virtual timestamp
 * advanced by one refresh interval (plus optional injected delay), so tests run fast but the
 * code under test sees realistic, monotonic frame times at any refresh rate.
 */
export class SimClock implements FrameClock {
  t = 10_000;
  frameNo = 0;
  private nextId = 0;
  private cancelled = new Set<number>();
  /** Called before each frame; may return extra delay (ms) to simulate a stall. */
  beforeFrame: ((frameNo: number) => number | void) | null = null;
  constructor(public hz = 60, public jitterMs = 0) {}
  now() {
    return this.t;
  }
  requestFrame(cb: (ts: number) => void): number {
    const id = ++this.nextId;
    setImmediate(() => {
      if (this.cancelled.has(id)) return;
      this.frameNo++;
      const extra = this.beforeFrame?.(this.frameNo) ?? 0;
      const jitter = this.jitterMs ? (Math.sin(this.frameNo * 12.9898) * 0.5) * this.jitterMs : 0;
      this.t += 1000 / this.hz + jitter + extra;
      cb(this.t);
    });
    return id;
  }
  cancelFrame(id: number) {
    this.cancelled.add(id);
  }
  sleep = async (ms: number) => {
    this.t += ms;
    await tick();
  };
}

export async function until(cond: () => boolean, maxTicks = 200_000) {
  for (let i = 0; i < maxTicks; i++) {
    if (cond()) return;
    await tick();
  }
  throw new Error('until(): condition not reached');
}

let dbCounter = 0;
export async function openTestStore(): Promise<Store> {
  return Store.open(new IDBFactory(), `test-db-${++dbCounter}`);
}

export function makeSession(seed = 12345, mode: Mode = 'pilot', practice = 2): { session: SessionRecord; trials: TrialRecord[] } {
  return buildSession({
    participant_id: 'P-TEST1',
    mode,
    seed,
    conditions: studyConfig.conditions,
    practice_count: practice,
    app_version: 'test',
    config_version: studyConfig.config_version,
    config_hash: 'testhash',
    materials_version: 'draft-0.1',
    materials_status: 'DRAFT',
    display: {
      user_agent: 'vitest',
      viewport_width: 1440,
      viewport_height: 900,
      screen_width: 1440,
      screen_height: 900,
      device_pixel_ratio: 2,
      color_depth: 24,
      prefers_reduced_motion: false,
      est_refresh_hz: 60,
      fullscreen: false,
    },
    calibration: null,
    scale: {
      scale_mode_configured: 'physical_calibrated',
      scale_mode_used: 'css_one_to_one',
      css_px_per_opx: 1,
      calibration_status: 'uncalibrated',
      css_px_per_mm: null,
      mm_per_opx: null,
    },
    affirmations: { arrangements_in_place: false, materials_approved: false },
    session_id: `S-TEST-${seed}-${mode}`,
    started_at: '2026-11-06T10:00:00.000Z',
  });
}

export interface Harness {
  runner: TrialRunner;
  clock: SimClock;
  states: RunnerState[];
  frames: PairFrame[];
  displayProblem: { value: string | null };
}

export function makeRunner(store: Pick<Store, 'putAttemptAndTrial' | 'putTrialAndSession' | 'addEvent'>, session: SessionRecord, hz = 60): Harness {
  const clock = new SimClock(hz);
  const states: RunnerState[] = [];
  const frames: PairFrame[] = [];
  const displayProblem = { value: null as string | null };
  const runner = new TrialRunner({
    store,
    clock,
    sleep: clock.sleep,
    config: studyConfig,
    session,
    view: { onState: (s) => states.push(s), onFrame: (f) => frames.push(f) },
    displaySnapshot: () => ({ device_pixel_ratio: 2, viewport_width: 1440, viewport_height: 900 }),
    checkDisplay: () => displayProblem.value,
    wallTime: () => new Date(Date.UTC(2026, 10, 6, 10, 0, 0) + clock.now()).toISOString(),
  });
  return { runner, clock, states, frames, displayProblem };
}
