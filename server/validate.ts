// Schema validation and idempotent merging of records uploaded by a participant's browser.
// Every record is checked against the session's server-side schedule, so a client can only write
// trials/attempts that exist in its own schedule, with the scheduled conditions.

import { studyConfig } from '../src/config';
import type { AttemptRecord, EventRecord, SessionRecord, TrialRecord } from '../src/types';
import type { ServerBundle } from './bundle';

export type ItemKind = 'session' | 'trial' | 'attempt' | 'event';
export interface SyncItem {
  key: string;
  rev: number;
  kind: ItemKind;
  data: unknown;
}
export type ItemStatus = 'stored' | 'duplicate' | 'conflict' | 'rejected';
export interface ItemResult {
  key: string;
  rev: number;
  status: ItemStatus;
  reason?: string;
}

export const LIMITS = {
  maxBodyBytes: 600_000,
  maxItemsPerRequest: 200,
  maxEventsPerSession: 3000,
  maxAttemptsPerSession: 800,
  maxEventDetailBytes: 4000,
  maxConflictsPerSession: 200,
};

const CONDITION_IDS = new Set(studyConfig.conditions.map((c) => c.id));
const RESPONSES = new Set(['first', 'second', 'equal']);
const ATTEMPT_KINDS = new Set(['initial', 'replay', 'restart']);
const ATTEMPT_STATUS = new Set(['running', 'completed', 'interrupted']);
const STAGES = new Set(['consent', 'device_check', 'calibration', 'instructions', 'practice', 'practice_done', 'main', 'debrief', 'complete', 'stopped']);
const CLIENT_STATUSES = new Set(['in_progress', 'completed', 'stopped_by_participant', 'ineligible_device']);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max;
const isNum = (v: unknown, lo = -Infinity, hi = Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isInt = (v: unknown, lo = 0, hi = 1e6): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isNullable = <T>(v: unknown, f: (x: unknown) => x is T): boolean => v === null || f(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isFlags = (v: unknown) => Array.isArray(v) && v.length <= 30 && v.every((x) => isStr(x, 80));
const isIso = (v: unknown) => isStr(v, 40) && !Number.isNaN(Date.parse(v as string));

function scheduled(b: ServerBundle, trialId: string) {
  return b.session.schedule.find((s) => s.trial_id === trialId);
}

// ---- trial ------------------------------------------------------------------------------------

export function validateTrial(d: unknown, b: ServerBundle): string | null {
  if (!isObj(d)) return 'not an object';
  const s = b.session;
  if (d.session_id !== s.session_id || d.participant_id !== s.participant_id || d.mode !== s.mode) return 'session identity mismatch';
  if (!isStr(d.trial_id, 40)) return 'trial_id';
  const sch = scheduled(b, d.trial_id);
  if (!sch) return 'trial_id not in this session schedule';
  if (d.trial_uid !== `${s.session_id}/${sch.trial_id}`) return 'trial_uid';
  if (d.block !== sch.block || d.trial_index !== sch.trial_index) return 'block/index do not match schedule';
  if (d.first_condition !== sch.first_condition || d.second_condition !== sch.second_condition) return 'conditions do not match schedule';
  if (d.is_practice !== (sch.block === 'practice')) return 'is_practice';
  if (d.is_self_comparison !== (sch.first_condition === sch.second_condition)) return 'is_self_comparison';
  if (!(d.response === null || RESPONSES.has(d.response as string))) return 'response value';
  const expectedChosen = d.response === 'first' ? sch.first_condition : d.response === 'second' ? sch.second_condition : null;
  if (d.chosen_condition !== expectedChosen) return 'chosen_condition inconsistent with response';
  if (d.trial_status !== (d.response === null ? 'pending' : 'answered')) return 'trial_status inconsistent with response';
  for (const k of ['replay_count', 'presentation_attempt_count', 'interrupted_attempt_count']) if (!isInt(d[k], 0, 1000)) return k;
  if (d.response !== null && (d.presentation_attempt_count as number) < 1) return 'answered without a presentation';
  if (!isNullable(d.response_time_ms, (v): v is number => isNum(v, 0, 3.6e6))) return 'response_time_ms';
  if (!isNullable(d.final_response_timestamp, (v): v is string => isIso(v))) return 'final_response_timestamp';
  if (!(d.responded_after_valid_presentation === null || isBool(d.responded_after_valid_presentation))) return 'responded_after_valid_presentation';
  if (!isFlags(d.flags)) return 'flags';
  return null;
}

export function mergeTrial(d: TrialRecord, b: ServerBundle, now: string): { status: ItemStatus; reason?: string } {
  const cur = b.trials[d.trial_id];
  if (cur && cur.trial_status === 'answered') {
    if (d.trial_status !== 'answered') return { status: 'duplicate', reason: 'already answered (stale pending copy ignored)' };
    if (cur.response === d.response) return { status: 'duplicate' };
    pushConflict(b, 'trial', d.trial_id, now, `stored response "${cur.response}" kept; received "${d.response}"`, d);
    return { status: 'conflict', reason: 'trial already answered with a different response; original kept' };
  }
  const merged = { ...d, server_received_at: now };
  if (cur) {
    // keep counters monotonic if an older copy arrives late
    merged.replay_count = Math.max(cur.replay_count, d.replay_count);
    merged.presentation_attempt_count = Math.max(cur.presentation_attempt_count, d.presentation_attempt_count);
    merged.interrupted_attempt_count = Math.max(cur.interrupted_attempt_count, d.interrupted_attempt_count);
  }
  b.trials[d.trial_id] = merged;
  return { status: 'stored' };
}

// ---- attempt ----------------------------------------------------------------------------------

function validBar(x: unknown, pos: 'first' | 'second', cond: string): boolean {
  if (!isObj(x) || x.position !== pos || x.condition !== cond) return false;
  if (x.requested_ms !== studyConfig.timing.bar_duration_ms) return false;
  for (const k of ['nominal_start_ms', 'first_frame_ms', 'completion_frame_ms', 'observed_ms', 'mean_frame_interval_ms', 'max_frame_interval_ms']) {
    if (!isNullable(x[k], (v): v is number => isNum(v, -1e7, 1e8))) return false;
  }
  return isInt(x.frame_count, 0, 1e6) && isInt(x.long_frame_count, 0, 1e6);
}

export function validateAttempt(d: unknown, b: ServerBundle): string | null {
  if (!isObj(d)) return 'not an object';
  const s = b.session;
  if (d.session_id !== s.session_id || d.participant_id !== s.participant_id || d.mode !== s.mode) return 'session identity mismatch';
  if (!isStr(d.trial_id, 40)) return 'trial_id';
  const sch = scheduled(b, d.trial_id);
  if (!sch) return 'trial_id not in this session schedule';
  if (d.trial_uid !== `${s.session_id}/${sch.trial_id}` || d.block !== sch.block) return 'trial_uid/block';
  if (!isStr(d.attempt_id, 160) || !(d.attempt_id as string).startsWith(`${d.trial_uid}/A`)) return 'attempt_id';
  if (d.first_condition !== sch.first_condition || d.second_condition !== sch.second_condition) return 'conditions do not match schedule';
  if (!isInt(d.attempt_number, 1, 1000)) return 'attempt_number';
  if (!ATTEMPT_KINDS.has(d.attempt_kind as string)) return 'attempt_kind';
  if (!ATTEMPT_STATUS.has(d.attempt_status as string)) return 'attempt_status';
  if (!(d.is_valid === null || isBool(d.is_valid))) return 'is_valid';
  if (d.attempt_status === 'running' && d.is_valid !== null) return 'running attempt cannot be valid/invalid yet';
  if (d.attempt_status === 'interrupted' && d.is_valid !== false) return 'interrupted attempt must be invalid';
  if (!isNullable(d.invalid_reason, (v): v is string => isStr(v, 80))) return 'invalid_reason';
  if (!isFlags(d.flags) || !isIso(d.started_at)) return 'flags/started_at';
  if (d.requested_bar_ms !== studyConfig.timing.bar_duration_ms || d.inter_bar_ms !== studyConfig.timing.inter_bar_interval_ms) return 'timing parameters differ from configuration';
  if (!Array.isArray(d.bars) || d.bars.length > 2) return 'bars';
  if (d.bars.length === 2 && !(validBar(d.bars[0], 'first', sch.first_condition) && validBar(d.bars[1], 'second', sch.second_condition))) return 'bar timing record';
  if (!isNullable(d.perf_origin_ms, (v): v is number => isNum(v)) || !isNullable(d.attempt_max_frame_interval_ms, (v): v is number => isNum(v, 0, 1e8))) return 'timing numbers';
  if (!isNum(d.device_pixel_ratio, 0.1, 20) || !isInt(d.viewport_width, 0, 100000) || !isInt(d.viewport_height, 0, 100000)) return 'display numbers';
  return null;
}

export function mergeAttempt(d: AttemptRecord, b: ServerBundle, now: string): { status: ItemStatus; reason?: string } {
  const cur = b.attempts[d.attempt_id];
  if (!cur && Object.keys(b.attempts).length >= LIMITS.maxAttemptsPerSession) return { status: 'rejected', reason: 'attempt limit reached' };
  if (cur && cur.attempt_status !== 'running') {
    if (d.attempt_status === 'running') return { status: 'duplicate', reason: 'final record already stored' };
    if (cur.attempt_status === d.attempt_status && cur.is_valid === d.is_valid && cur.invalid_reason === d.invalid_reason) return { status: 'duplicate' };
    pushConflict(b, 'attempt', d.attempt_id, now, `stored ${cur.attempt_status}/${cur.is_valid} kept`, d);
    return { status: 'conflict', reason: 'attempt already final with different outcome; original kept' };
  }
  b.attempts[d.attempt_id] = { ...d, server_received_at: now };
  return { status: 'stored' };
}

// ---- event ------------------------------------------------------------------------------------

export function validateEvent(d: unknown, b: ServerBundle): string | null {
  if (!isObj(d)) return 'not an object';
  if (d.session_id !== b.session.session_id) return 'session identity mismatch';
  if (!isStr(d.event_uid, 64) || !/^[A-Za-z0-9-]{8,64}$/.test(d.event_uid as string)) return 'event_uid';
  if (!isStr(d.type, 64) || !/^[a-z0-9_]+$/.test(d.type as string)) return 'type';
  if (!isNullable(d.trial_uid, (v): v is string => isStr(v, 120)) || !isNullable(d.attempt_id, (v): v is string => isStr(v, 160))) return 'ids';
  if (!isIso(d.wall_time) || !isNum(d.perf_ms)) return 'times';
  if (!isObj(d.detail) || JSON.stringify(d.detail).length > LIMITS.maxEventDetailBytes) return 'detail';
  return null;
}

export function mergeEvent(d: EventRecord, b: ServerBundle, now: string): { status: ItemStatus; reason?: string } {
  const uid = d.event_uid as string;
  if (b.events[uid]) return { status: 'duplicate' };
  if (Object.keys(b.events).length >= LIMITS.maxEventsPerSession) return { status: 'rejected', reason: 'event limit reached' };
  const { event_id: _drop, ...rest } = d;
  void _drop;
  b.events[uid] = { ...rest, server_received_at: now };
  return { status: 'stored' };
}

// ---- session snapshot -------------------------------------------------------------------------

const TERMINAL = new Set(['completed', 'stopped_by_participant', 'declined_consent', 'ineligible_device', 'terminated_by_researcher']);

export function validateSession(d: unknown, b: ServerBundle): string | null {
  if (!isObj(d)) return 'not an object';
  const s = b.session;
  for (const k of ['session_id', 'participant_id', 'mode', 'random_seed', 'schedule_algorithm', 'config_version'] as const) {
    if (d[k] !== s[k]) return `immutable field ${k} differs`;
  }
  if (JSON.stringify(d.schedule) !== JSON.stringify(s.schedule)) return 'schedule differs from server schedule';
  if (!STAGES.has(d.stage as string)) return 'stage';
  if (!CLIENT_STATUSES.has(d.session_status as string)) return 'session_status';
  if (!isNullable(d.completed_at, (v): v is string => isIso(v)) || !isNullable(d.ended_at, (v): v is string => isIso(v))) return 'timestamps';
  if (!isInt(d.resume_count, 0, 1000) || !isFlags(d.flags)) return 'resume_count/flags';
  if (!isObj(d.display) || !isObj(d.scale)) return 'display/scale';
  if (JSON.stringify(d.display).length > 2000 || JSON.stringify(d.scale).length > 1000) return 'display/scale size';
  if (!(d.calibration === null || (isObj(d.calibration) && JSON.stringify(d.calibration).length < 3000))) return 'calibration';
  if (d.declarations !== undefined && !(d.declarations === null || (isObj(d.declarations) && JSON.stringify(d.declarations).length < 1000))) return 'declarations';
  if (d.device_check !== undefined && !(d.device_check === null || (isObj(d.device_check) && JSON.stringify(d.device_check).length < 2000))) return 'device_check';
  return null;
}

export function mergeSession(d: SessionRecord, b: ServerBundle): { status: ItemStatus; reason?: string } {
  const s = b.session;
  copyDescriptive(d, s);
  // A terminal status stored on the server (completed, stopped, terminated by a researcher...) is
  // never changed by a later client snapshot.
  if (TERMINAL.has(s.session_status)) {
    if (d.session_status === s.session_status) {
      s.stage = d.stage; // e.g. debrief -> complete after the status became "completed"
      return { status: 'stored' };
    }
    return { status: 'duplicate', reason: `status stays ${s.session_status}` };
  }
  s.session_status = d.session_status;
  s.stage = d.stage;
  s.completed_at = d.completed_at;
  s.ended_at = d.ended_at;
  return { status: 'stored' };
}

function copyDescriptive(d: SessionRecord, s: SessionRecord) {
  s.display = d.display;
  s.scale = d.scale;
  s.calibration = d.calibration;
  if (d.declarations !== undefined) s.declarations = d.declarations;
  if (d.device_check !== undefined) s.device_check = d.device_check;
  s.resume_count = Math.max(s.resume_count, d.resume_count);
  s.flags = [...new Set([...s.flags, ...d.flags])].slice(0, 30);
}

function pushConflict(b: ServerBundle, kind: string, id: string, now: string, reason: string, data: unknown) {
  if (b.conflicts.length < LIMITS.maxConflictsPerSession) b.conflicts.push({ kind, id, received_at: now, reason, data });
}

export function processItem(item: unknown, b: ServerBundle, now: string): ItemResult {
  if (!isObj(item) || !isStr(item.key, 220) || !isNum(item.rev)) return { key: String((item as Obj)?.key ?? ''), rev: Number((item as Obj)?.rev ?? 0), status: 'rejected', reason: 'malformed item' };
  const base = { key: item.key as string, rev: item.rev as number };
  let err: string | null;
  switch (item.kind) {
    case 'trial':
      err = validateTrial(item.data, b);
      return err ? { ...base, status: 'rejected', reason: err } : { ...base, ...mergeTrial(item.data as TrialRecord, b, now) };
    case 'attempt':
      err = validateAttempt(item.data, b);
      return err ? { ...base, status: 'rejected', reason: err } : { ...base, ...mergeAttempt(item.data as AttemptRecord, b, now) };
    case 'event':
      err = validateEvent(item.data, b);
      return err ? { ...base, status: 'rejected', reason: err } : { ...base, ...mergeEvent(item.data as EventRecord, b, now) };
    case 'session':
      err = validateSession(item.data, b);
      return err ? { ...base, status: 'rejected', reason: err } : { ...base, ...mergeSession(item.data as SessionRecord, b) };
    default:
      return { ...base, status: 'rejected', reason: 'unknown kind' };
  }
}

export { CONDITION_IDS };
