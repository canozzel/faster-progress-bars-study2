import { describe, expect, it } from 'vitest';
import { studyConfig } from '../src/config';
import { ribbingDisplacementOpx } from '../src/core/kinematics';
import { PairPresentation, type PairFrame } from '../src/engine/presenter';
import type { ConditionId } from '../src/types';
import { SimClock } from './helpers';

const C = studyConfig.conditions;
const byId = (id: ConditionId) => C.find((c) => c.id === id)!;
const K = studyConfig.scale.original_px_per_mm;

function present(hz: number, first: ConditionId, second: ConditionId, opts: { jitter?: number; gapAtFrame?: number; gapMs?: number } = {}) {
  const clock = new SimClock(hz, opts.jitter ?? 0);
  if (opts.gapAtFrame) clock.beforeFrame = (n) => (n === opts.gapAtFrame ? opts.gapMs ?? 500 : 0);
  const frames: PairFrame[] = [];
  const p = new PairPresentation({
    first: byId(first),
    second: byId(second),
    durationMs: 5000,
    interBarMs: 0,
    originalPxPerMm: K,
    maxFrameIntervalMs: 100,
    longFrameFactor: 1.5,
    durationOverrunFlagMs: 50,
    invalidateOnOverrun: false,
    clock,
    render: (f) => frames.push(f),
  });
  return { p, frames, clock, done: p.start() };
}

describe('pair presentation timing', () => {
  for (const hz of [60, 120, 144, 75]) {
    it(`at ${hz} Hz: each bar lasts 5000 ms (+ < 1 frame), fill is linear, B starts when A ends`, async () => {
      const { frames, done } = present(hz, 'backward_decelerating', 'forward_accelerating');
      const r = await done;
      expect(r.status).toBe('completed');
      expect(r.valid).toBe(true);
      const frame = 1000 / hz;
      for (const b of r.bars) {
        expect(b.requested_ms).toBe(5000);
        expect(b.observed_ms!).toBeGreaterThanOrEqual(5000);
        expect(b.observed_ms!).toBeLessThan(5000 + frame + 1e-6);
        expect(b.mean_frame_interval_ms!).toBeCloseTo(frame, 6);
      }
      expect(r.bars[1].nominal_start_ms).toBe(5000);
      // B never runs while A runs; B's first frame is A's completion frame (sequential, no gap)
      expect(frames.every((f) => !(f.first.status === 'running' && f.second.status !== 'pending'))).toBe(true);
      expect(r.bars[1].first_frame_ms).toBe(r.bars[0].completion_frame_ms);
      for (const f of frames) {
        if (f.first.status === 'running') expect(f.first.fill).toBeCloseTo(f.elapsedMs / 5000, 12);
        if (f.second.status === 'running') expect(f.second.fill).toBeCloseTo((f.elapsedMs - 5000) / 5000, 12);
        // Ribbing displacement is derived from elapsed time, never from frame count.
        if (f.first.status === 'running')
          expect(f.first.displacementOpx).toBeCloseTo(ribbingDisplacementOpx(byId('backward_decelerating'), f.elapsedMs, 5000, K), 9);
      }
      const last = frames[frames.length - 1];
      expect(last.first.status).toBe('completed');
      expect(last.second.status).toBe('completed');
      expect(last.second.fill).toBe(1);
    });
  }

  it('final ribbing displacement is identical regardless of refresh rate and jitter', async () => {
    const results: number[] = [];
    for (const [hz, jitter] of [[60, 0], [144, 0], [60, 4], [120, 2]]) {
      const { frames, done } = present(hz, 'backward_accelerating', 'still', { jitter });
      await done;
      results.push(frames[frames.length - 1].first.displacementOpx);
    }
    for (const r of results) expect(r).toBeCloseTo(ribbingDisplacementOpx(byId('backward_accelerating'), 5000, 5000, K), 9);
  });

  it('still ribbing never moves during the presentation', async () => {
    const { frames, done } = present(60, 'still', 'still');
    await done;
    expect(frames.every((f) => f.first.displacementOpx === 0 && f.second.displacementOpx === 0)).toBe(true);
  });

  it('a long frame gap (device sleep / stall) aborts the attempt and marks it invalid', async () => {
    const { done } = present(60, 'still', 'forward_constant', { gapAtFrame: 200, gapMs: 400 });
    const r = await done;
    expect(r.status).toBe('interrupted');
    expect(r.valid).toBe(false);
    expect(r.invalidReason).toBe('frame_gap');
  });

  it('external abort stops immediately and is never valid', async () => {
    const { p, frames, done } = present(60, 'still', 'forward_constant');
    const clockWait = async () => {
      while (frames.length < 50) await new Promise((r) => setImmediate(r));
      p.abort('visibility_hidden');
    };
    await clockWait();
    const r = await done;
    expect(r.status).toBe('interrupted');
    expect(r.valid).toBe(false);
    expect(r.invalidReason).toBe('visibility_hidden');
    expect(r.bars[0].completion_frame_ms).toBeNull();
    const n = frames.length;
    await new Promise((res) => setTimeout(res, 5));
    expect(frames.length).toBe(n); // no further frames after abort
  });
});
