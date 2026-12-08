// Turns the server's /api/session/start answer into the local session + trial rows, and checks that
// the schedule the client derives from the seed is exactly the server's schedule.

import { APP_VERSION, studyConfig } from '../config';
import { buildSession } from '../engine/session-factory';
import type { DisplayInfo, ScaleInfo, SessionRecord, TrialRecord } from '../types';
import type { StartResponse } from './api-client';

export const REMOTE_SESSIONS_KEY = 'remote_sessions';
export const ACTIVE_REMOTE_KEY = 'active_remote_session';

export interface RemoteSessionRef {
  session_id: string;
  token: string;
  mode: string;
  started_at: string;
}

export function localSessionFromStart(r: StartResponse, display: DisplayInfo): { session: SessionRecord; trials: TrialRecord[] } {
  if (r.config_version !== studyConfig.config_version) throw new Error(`Configuration mismatch: server ${r.config_version}, client ${studyConfig.config_version}`);
  const scale: ScaleInfo = { scale_mode_configured: studyConfig.scale.mode, scale_mode_used: 'css_one_to_one', css_px_per_opx: 1, calibration_status: 'uncalibrated', css_px_per_mm: null, mm_per_opx: null };
  const built = buildSession({
    session_id: r.session_id,
    started_at: r.started_at,
    participant_id: r.participant_id,
    mode: r.mode,
    seed: r.random_seed,
    conditions: studyConfig.conditions,
    practice_count: studyConfig.practice.trial_count,
    app_version: APP_VERSION === 'dev' ? r.app_version : APP_VERSION,
    config_version: r.config_version,
    config_hash: r.config_hash,
    materials_version: r.materials_version,
    materials_status: r.materials_status,
    display,
    calibration: null,
    scale,
    affirmations: r.affirmations,
    flags: ['remote_session'],
  });
  if (JSON.stringify(built.session.schedule) !== JSON.stringify(r.schedule)) throw new Error('Schedule mismatch between client and server');
  if (built.session.schedule_algorithm !== r.schedule_algorithm) throw new Error('Schedule algorithm mismatch');
  built.session.stage = 'device_check';
  return built;
}
