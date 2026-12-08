// Thin fetch wrapper for the participant API. No network calls are ever awaited by the stimulus loop.

import type { ScheduledTrial } from '../types';
import type { OutboxItem } from '../data/store';

export interface StartResponse {
  session_id: string;
  participant_id: string;
  mode: 'demo' | 'pilot' | 'main';
  random_seed: number;
  started_at: string;
  token: string;
  schedule: ScheduledTrial[];
  schedule_algorithm: string;
  config_version: string;
  config_hash: string;
  materials_version: string;
  materials_status: string;
  affirmations: { arrangements_in_place: boolean; materials_approved: boolean };
  app_version: string;
}

export interface ServerCounts {
  session_status: string;
  stage: string;
  main_answered: number;
  main_total: number;
  practice_answered: number;
  answered_trial_ids: string[];
  attempts: number;
  final_attempts: number;
  events: number;
  last_sync_at: string | null;
}

export interface SyncResponse {
  results: { key: string; rev: number; status: 'stored' | 'duplicate' | 'conflict' | 'rejected'; reason?: string }[];
  server: ServerCounts;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(`${status} ${code}`);
  }
}

async function call<T>(path: string, init: RequestInit & { token?: string; timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15000);
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (init.body) headers['content-type'] = 'application/json';
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    const r = await fetch(path, { ...init, headers, signal: ctrl.signal, cache: 'no-store', credentials: 'same-origin' });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, (body as { error?: string }).error ?? 'http_error');
    return body as T;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  studyStatus: (mode: string) => call<{ mode: string; open: boolean }>(`/api/study/status?mode=${encodeURIComponent(mode)}`),
  start: (mode: string, participantId: string | null) =>
    call<StartResponse>('/api/session/start', { method: 'POST', body: JSON.stringify({ mode, participant_id: participantId ?? undefined }) }),
  sync: (sessionId: string, token: string, items: OutboxItem[], clientPending: number) =>
    call<SyncResponse>('/api/session/sync', {
      method: 'POST',
      token,
      body: JSON.stringify({ session_id: sessionId, client_pending: clientPending, items: items.map((i) => ({ key: i.key, rev: i.rev, kind: i.kind, data: i.data })) }),
    }),
  status: (sessionId: string, token: string) => call<ServerCounts & { session_id: string }>(`/api/session/status?session_id=${encodeURIComponent(sessionId)}`, { token }),
};
export type Api = typeof api;
