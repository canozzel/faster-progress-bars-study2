import { describe, expect, it } from 'vitest';
import { studyConfig } from '../src/config';
import { generateMainSchedule, generatePracticeSchedule, generateSchedule, mulberry32 } from '../src/core/schedule';

const C = studyConfig.conditions;

describe('trial schedule', () => {
  it('has exactly 49 main trials, every ordered pair exactly once, 7 self-comparisons', () => {
    const s = generateMainSchedule(C, 42);
    expect(s).toHaveLength(49);
    const keys = new Set(s.map((t) => `${t.first_condition}>${t.second_condition}`));
    expect(keys.size).toBe(49);
    for (const a of C) for (const b of C) expect(keys.has(`${a.id}>${b.id}`)).toBe(true);
    expect(s.filter((t) => t.first_condition === t.second_condition)).toHaveLength(7);
    // A→B and B→A are separate trials
    expect(keys.has('backward_decelerating>still') && keys.has('still>backward_decelerating')).toBe(true);
  });

  it('trial indices are 1..49 and trial IDs are unique and order-independent', () => {
    const s = generateMainSchedule(C, 7);
    expect(s.map((t) => t.trial_index)).toEqual(Array.from({ length: 49 }, (_, i) => i + 1));
    expect(new Set(s.map((t) => t.trial_id)).size).toBe(49);
    const other = generateMainSchedule(C, 8);
    const idA = s.find((t) => t.first_condition === 'still' && t.second_condition === 'forward_constant')!.trial_id;
    const idB = other.find((t) => t.first_condition === 'still' && t.second_condition === 'forward_constant')!.trial_id;
    expect(idA).toBe('M_17');
    expect(idB).toBe(idA);
  });

  it('a fixed seed reproduces the schedule; different seeds give different orders', () => {
    expect(generateSchedule(C, 99, 2)).toEqual(generateSchedule(C, 99, 2));
    const a = generateMainSchedule(C, 1).map((t) => t.trial_id).join();
    const b = generateMainSchedule(C, 2).map((t) => t.trial_id).join();
    expect(a).not.toBe(b);
  });

  it('practice uses an independent stream and does not change the main schedule', () => {
    const withPractice = generateSchedule(C, 5, 3).filter((t) => t.block === 'main');
    const without = generateSchedule(C, 5, 0);
    expect(withPractice).toEqual(without);
    const p = generatePracticeSchedule(C, 5, 3);
    expect(p).toHaveLength(3);
    expect(p.every((t) => t.block === 'practice' && t.trial_id.startsWith('P_'))).toBe(true);
  });

  it('mulberry32 is deterministic and in [0,1)', () => {
    const r1 = mulberry32(123);
    const r2 = mulberry32(123);
    for (let i = 0; i < 1000; i++) {
      const v = r1();
      expect(v).toBe(r2());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('position of each ordered pair is roughly uniform over many seeds (no systematic order bias)', () => {
    const sums = new Map<string, number>();
    const N = 2000;
    for (let seed = 0; seed < N; seed++) {
      for (const t of generateMainSchedule(C, seed)) sums.set(t.trial_id, (sums.get(t.trial_id) ?? 0) + t.trial_index);
    }
    for (const v of sums.values()) expect(Math.abs(v / N - 25)).toBeLessThan(1.5);
  });
});
