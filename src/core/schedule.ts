// Trial schedule generation: full 7 × 7 Cartesian product of ordered pairs (incl. self-pairs),
// shuffled once at session initialisation with a seeded PRNG. No adaptivity.

import type { Condition, ConditionId, ScheduledTrial } from '../types';

export const SCHEDULE_ALGORITHM = 'mulberry32+fisher-yates-durstenfeld/v1';

/** mulberry32: small, well-known 32-bit PRNG. Deterministic for a given unsigned 32-bit seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** In-place Fisher–Yates (Durstenfeld) shuffle. */
export function shuffle<T>(items: T[], rand: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function orderedPairs(conditions: Condition[]): [Condition, Condition][] {
  const pairs: [Condition, Condition][] = [];
  for (const a of conditions) for (const b of conditions) pairs.push([a, b]);
  return pairs;
}

/** Stable, order-independent trial ID: block letter + first code + second code, e.g. "M_25". */
export function trialIdFor(block: 'main' | 'practice', first: Condition, second: Condition, practiceIndex?: number): string {
  if (block === 'practice') return `P_${String(practiceIndex).padStart(2, '0')}_${first.code}${second.code}`;
  return `M_${first.code}${second.code}`;
}

export function generateMainSchedule(conditions: Condition[], seed: number): ScheduledTrial[] {
  const rand = mulberry32(seed);
  const pairs = shuffle(orderedPairs(conditions), rand);
  return pairs.map(([a, b], i) => ({
    trial_id: trialIdFor('main', a, b),
    block: 'main',
    trial_index: i + 1,
    first_condition: a.id,
    second_condition: b.id,
  }));
}

/** Practice pairs come from an independent PRNG stream so they never alter the main schedule. */
export function generatePracticeSchedule(conditions: Condition[], seed: number, count: number): ScheduledTrial[] {
  const rand = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const pairs = orderedPairs(conditions);
  const out: ScheduledTrial[] = [];
  for (let i = 0; i < count; i++) {
    const [a, b] = pairs[Math.floor(rand() * pairs.length)];
    out.push({
      trial_id: trialIdFor('practice', a, b, i + 1),
      block: 'practice',
      trial_index: i + 1,
      first_condition: a.id,
      second_condition: b.id,
    });
  }
  return out;
}

export function generateSchedule(conditions: Condition[], seed: number, practiceCount: number): ScheduledTrial[] {
  return [...generatePracticeSchedule(conditions, seed, practiceCount), ...generateMainSchedule(conditions, seed)];
}

export function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

export function conditionById(conditions: Condition[], id: ConditionId): Condition {
  const c = conditions.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown condition ${id}`);
  return c;
}
