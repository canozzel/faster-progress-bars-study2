// Server-side storage format: one JSON document per session (key "sessions/<session_id>").
// Records inside are keyed by their stable IDs, so re-sending a record can never create a duplicate.

import type { AttemptRecord, EventRecord, ServerSessionInfo, SessionBundle, SessionRecord, TrialRecord } from '../src/types';

export const BUNDLE_FORMAT = 'study2-server-bundle/1';

export interface ConflictRecord {
  kind: string;
  id: string;
  received_at: string;
  reason: string;
  data: unknown;
}

export interface ServerBundle {
  format: typeof BUNDLE_FORMAT;
  token_hash: string;
  created_at: string;
  updated_at: string;
  last_sync_at: string | null;
  client_pending: number | null;
  session: SessionRecord;
  trials: Record<string, TrialRecord & { server_received_at?: string }>;
  attempts: Record<string, AttemptRecord & { server_received_at?: string }>;
  events: Record<string, EventRecord & { server_received_at?: string }>;
  /** Re-sent records that disagreed with an already stored final record (kept for audit, never merged). */
  conflicts: ConflictRecord[];
  researcher_actions: { at: string; by: string; action: string }[];
}

export const sessionKey = (id: string) => `sessions/${id}`;
export const trashKey = (id: string) => `trash/${id}`;

/** An in-progress session with no sync for this long is shown as "incomplete (inactive)". */
export const INACTIVE_AFTER_MS = 30 * 60 * 1000;

export function summarize(b: ServerBundle, nowMs: number): ServerSessionInfo {
  const trials = Object.values(b.trials);
  const main = trials.filter((t) => !t.is_practice && t.trial_status === 'answered').length;
  const practice = trials.filter((t) => t.is_practice && t.trial_status === 'answered').length;
  const mainTotal = b.session.schedule.filter((s) => s.block === 'main').length;
  const s = b.session.session_status;
  let sync_state: ServerSessionInfo['sync_state'];
  if (s === 'completed') sync_state = main === mainTotal && (b.client_pending ?? 0) === 0 ? 'complete' : 'pending_sync';
  else if (s === 'in_progress') {
    const last = Date.parse(b.last_sync_at ?? b.created_at);
    sync_state = nowMs - last > INACTIVE_AFTER_MS ? 'incomplete' : 'in_progress';
  } else sync_state = (b.client_pending ?? 0) > 0 ? 'pending_sync' : 'incomplete';
  return {
    created_at: b.created_at,
    last_sync_at: b.last_sync_at,
    client_pending: b.client_pending,
    main_trials_received: main,
    practice_trials_received: practice,
    attempts_received: Object.keys(b.attempts).length,
    events_received: Object.keys(b.events).length,
    conflicts: b.conflicts.length,
    sync_state,
  };
}

/** Converts a stored bundle into the export/analysis shape shared with the client exporter. */
export function toSessionBundle(b: ServerBundle, nowMs: number): SessionBundle {
  const trials = Object.values(b.trials).sort((x, y) => (x.block === y.block ? x.trial_index - y.trial_index : x.block === 'practice' ? -1 : 1));
  const attempts = Object.values(b.attempts).sort((x, y) => x.started_at.localeCompare(y.started_at) || x.attempt_id.localeCompare(y.attempt_id));
  const events = Object.values(b.events)
    .sort((x, y) => x.wall_time.localeCompare(y.wall_time) || (x.event_uid ?? '').localeCompare(y.event_uid ?? ''))
    .map((e, i) => ({ ...e, event_id: i + 1 }));
  return { session: { ...b.session, server: summarize(b, nowMs) }, trials, attempts, events };
}
