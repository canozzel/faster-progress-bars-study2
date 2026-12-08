// Builds a new session record and its complete, persisted trial schedule.

import { generateSchedule, SCHEDULE_ALGORITHM } from '../core/schedule';
import type { CalibrationProfile, Condition, DisplayInfo, Mode, ScaleInfo, SessionRecord, TrialRecord } from '../types';

export const PARTICIPANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

export function randomToken(len: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export function newSessionId(now: Date = new Date()): string {
  const d = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `S-${d}-${randomToken(6)}`;
}

export function newParticipantId(): string {
  return `P-${randomToken(5)}`;
}

export interface NewSessionInput {
  participant_id: string;
  mode: Mode;
  seed: number;
  conditions: Condition[];
  practice_count: number;
  app_version: string;
  config_version: string;
  config_hash: string;
  materials_version: string;
  materials_status: string;
  display: DisplayInfo;
  calibration: CalibrationProfile | null;
  scale: ScaleInfo;
  affirmations: { arrangements_in_place: boolean; materials_approved: boolean };
  flags?: string[];
  session_id?: string;
  started_at?: string;
}

export function buildSession(input: NewSessionInput): { session: SessionRecord; trials: TrialRecord[] } {
  if (!PARTICIPANT_ID_PATTERN.test(input.participant_id)) {
    throw new Error('Participant ID must be 1–32 characters: letters, digits, "_" or "-" (pseudonymous code, not a name).');
  }
  const schedule = generateSchedule(input.conditions, input.seed, input.practice_count);
  const session: SessionRecord = {
    session_id: input.session_id ?? newSessionId(),
    participant_id: input.participant_id,
    mode: input.mode,
    session_status: 'in_progress',
    stage: 'consent',
    app_version: input.app_version,
    config_version: input.config_version,
    config_hash: input.config_hash,
    materials_version: input.materials_version,
    materials_status: input.materials_status,
    schedule_algorithm: SCHEDULE_ALGORITHM,
    random_seed: input.seed,
    schedule,
    started_at: input.started_at ?? new Date().toISOString(),
    completed_at: null,
    ended_at: null,
    display: input.display,
    calibration: input.calibration,
    scale: input.scale,
    affirmations: input.affirmations,
    resume_count: 0,
    flags: input.flags ?? [],
    notes: '',
  };
  const trials: TrialRecord[] = schedule.map((s) => ({
    trial_uid: `${session.session_id}/${s.trial_id}`,
    session_id: session.session_id,
    participant_id: session.participant_id,
    mode: session.mode,
    trial_id: s.trial_id,
    block: s.block,
    trial_index: s.trial_index,
    is_practice: s.block === 'practice',
    first_condition: s.first_condition,
    second_condition: s.second_condition,
    is_self_comparison: s.first_condition === s.second_condition,
    response: null,
    chosen_condition: null,
    replay_count: 0,
    presentation_attempt_count: 0,
    interrupted_attempt_count: 0,
    response_time_ms: null,
    final_response_timestamp: null,
    trial_status: 'pending',
    responded_after_valid_presentation: null,
    flags: [],
  }));
  return { session, trials };
}

/** Chosen condition is only defined when the response names one bar. */
export function chosenCondition(t: Pick<TrialRecord, 'first_condition' | 'second_condition'>, response: 'first' | 'second' | 'equal') {
  if (response === 'first') return t.first_condition;
  if (response === 'second') return t.second_condition;
  return null;
}
