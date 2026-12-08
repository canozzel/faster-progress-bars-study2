// Presents one ordered pair: bar A for D ms, then (after inter_bar_interval_ms, default 0) bar B for D ms.
// All visual state is derived from elapsed time on a monotonic clock; frame rate does not matter.
// Bar B's timeline starts at the *nominal* end of bar A (t0 + D + gap), not at the frame where A was
// seen to finish, so frame quantisation does not accumulate across the pair.

import { fillFraction, ribbingDisplacementOpx } from '../core/kinematics';
import type { BarTiming, Condition } from '../types';

export interface FrameClock {
  now(): number;
  requestFrame(cb: (ts: number) => void): number;
  cancelFrame(id: number): void;
}

export type BarStatus = 'pending' | 'running' | 'completed';
export interface BarFrame {
  status: BarStatus;
  fill: number;
  displacementOpx: number;
}
export interface PairFrame {
  elapsedMs: number;
  first: BarFrame;
  second: BarFrame;
}

export interface PresentationOptions {
  first: Condition;
  second: Condition;
  durationMs: number;
  interBarMs: number;
  originalPxPerMm: number;
  maxFrameIntervalMs: number;
  longFrameFactor: number;
  durationOverrunFlagMs: number;
  invalidateOnOverrun: boolean;
  clock: FrameClock;
  render: (frame: PairFrame) => void;
}

export interface PresentationResult {
  status: 'completed' | 'interrupted';
  valid: boolean;
  invalidReason: string | null;
  flags: string[];
  perfOriginMs: number | null;
  bars: BarTiming[];
  maxFrameIntervalMs: number | null;
}

interface BarTrack {
  timing: BarTiming;
  intervals: number[];
}

export function barFrameAt(c: Condition, elapsedSinceBarStart: number, o: Pick<PresentationOptions, 'durationMs' | 'originalPxPerMm'>): BarFrame {
  if (elapsedSinceBarStart < 0) return { status: 'pending', fill: 0, displacementOpx: 0 };
  const status: BarStatus = elapsedSinceBarStart < o.durationMs ? 'running' : 'completed';
  return {
    status,
    fill: fillFraction(elapsedSinceBarStart, o.durationMs),
    displacementOpx: ribbingDisplacementOpx(c, elapsedSinceBarStart, o.durationMs, o.originalPxPerMm),
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class PairPresentation {
  private t0: number | null = null;
  private prevTs: number | null = null;
  private prevFrame: PairFrame | null = null;
  private frameId: number | null = null;
  private done = false;
  private resolve!: (r: PresentationResult) => void;
  private readonly allIntervals: number[] = [];
  private readonly tracks: [BarTrack, BarTrack];

  constructor(private readonly o: PresentationOptions) {
    const mk = (position: 'first' | 'second', c: Condition, nominal: number): BarTrack => ({
      intervals: [],
      timing: {
        position,
        condition: c.id,
        requested_ms: o.durationMs,
        nominal_start_ms: nominal,
        first_frame_ms: null,
        completion_frame_ms: null,
        observed_ms: null,
        frame_count: 0,
        mean_frame_interval_ms: null,
        max_frame_interval_ms: null,
        long_frame_count: 0,
      },
    });
    this.tracks = [mk('first', o.first, 0), mk('second', o.second, o.durationMs + o.interBarMs)];
  }

  start(): Promise<PresentationResult> {
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.frameId = this.o.clock.requestFrame(this.onFrame);
    });
  }

  /** Abort immediately (visibility loss, blur, resize, participant stop...). The attempt is never treated as valid. */
  abort(reason: string): void {
    if (this.done) return;
    if (this.frameId !== null) this.o.clock.cancelFrame(this.frameId);
    this.finish('interrupted', reason);
  }

  get isRunning(): boolean {
    return !this.done;
  }

  private onFrame = (ts: number) => {
    if (this.done) return;
    if (this.t0 === null) {
      this.t0 = ts;
    } else {
      const dt = ts - (this.prevTs as number);
      this.allIntervals.push(dt);
      // Attribute the interval to whichever bar was running at the previous frame.
      const pf = this.prevFrame as PairFrame;
      if (pf.first.status === 'running') this.tracks[0].intervals.push(dt);
      else if (pf.second.status === 'running') this.tracks[1].intervals.push(dt);
      if (dt > this.o.maxFrameIntervalMs) {
        // Major timing interruption (e.g. device sleep, long stall): stop now rather than continue.
        this.finish('interrupted', 'frame_gap');
        return;
      }
    }
    this.prevTs = ts;
    const e = ts - this.t0;
    const frame: PairFrame = {
      elapsedMs: e,
      first: barFrameAt(this.o.first, e - this.tracks[0].timing.nominal_start_ms, this.o),
      second: barFrameAt(this.o.second, e - this.tracks[1].timing.nominal_start_ms, this.o),
    };
    ([frame.first, frame.second] as BarFrame[]).forEach((bf, i) => {
      const t = this.tracks[i].timing;
      if (bf.status !== 'pending' && t.first_frame_ms === null) t.first_frame_ms = e;
      if (bf.status === 'running') t.frame_count++;
      if (bf.status === 'completed' && t.completion_frame_ms === null) t.completion_frame_ms = e;
    });
    this.o.render(frame);
    this.prevFrame = frame;
    if (frame.second.status === 'completed') {
      this.finish('completed', null);
      return;
    }
    this.frameId = this.o.clock.requestFrame(this.onFrame);
  };

  private finish(status: 'completed' | 'interrupted', reason: string | null) {
    this.done = true;
    const med = median(this.allIntervals);
    const flags: string[] = [];
    let invalidReason = reason;
    for (const tr of this.tracks) {
      const t = tr.timing;
      if (t.completion_frame_ms !== null) t.observed_ms = t.completion_frame_ms - t.nominal_start_ms;
      if (tr.intervals.length) {
        t.mean_frame_interval_ms = tr.intervals.reduce((a, b) => a + b, 0) / tr.intervals.length;
        t.max_frame_interval_ms = Math.max(...tr.intervals);
        t.long_frame_count = med === null ? 0 : tr.intervals.filter((d) => d > this.o.longFrameFactor * med).length;
      }
      if (t.observed_ms !== null && t.observed_ms - t.requested_ms > this.o.durationOverrunFlagMs) {
        flags.push(`duration_overrun_${t.position}`);
        if (this.o.invalidateOnOverrun && !invalidReason) invalidReason = `duration_overrun_${t.position}`;
      }
    }
    const valid = status === 'completed' && invalidReason === null;
    this.resolve({
      status,
      valid,
      invalidReason,
      flags,
      perfOriginMs: this.t0,
      bars: this.tracks.map((t) => t.timing),
      maxFrameIntervalMs: this.allIntervals.length ? Math.max(...this.allIntervals) : null,
    });
  }
}
