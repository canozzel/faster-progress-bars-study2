// Builds the research-data package: sessions.csv, trials.csv, presentation_attempts.csv, events.csv,
// export.json (complete raw data) and a short README. Rows from different modes are never mixed:
// an export is either one mode (all its sessions) or one session.

import { toCsv, type Column } from './csv';
import { makeZip } from './zip';
import type { AttemptRecord, BarTiming, CalibrationProfile, EventRecord, Mode, SessionBundle, SessionRecord, TrialRecord } from '../types';

export const EXPORT_FORMAT_VERSION = 'study2-export-1.0.0';

export type ExportScope = { kind: 'mode'; mode: Mode } | { kind: 'session'; session_id: string };

export interface ExportInput {
  scope: ExportScope;
  bundles: SessionBundle[];
  appVersion: string;
  config: unknown;
  materialsMeta: { materials_version: string; status: string };
  calibrationProfile: CalibrationProfile | null;
  exportedAt?: string;
}

const mainAnswered = (b: SessionBundle) => b.trials.filter((t) => !t.is_practice && t.trial_status === 'answered').length;

export const sessionColumns: Column<SessionBundle>[] = [
  { name: 'session_id', get: (b) => b.session.session_id },
  { name: 'participant_id', get: (b) => b.session.participant_id },
  { name: 'mode', get: (b) => b.session.mode },
  { name: 'session_status', get: (b) => b.session.session_status },
  { name: 'stage', get: (b) => b.session.stage },
  { name: 'app_version', get: (b) => b.session.app_version },
  { name: 'configuration_version', get: (b) => b.session.config_version },
  { name: 'configuration_hash', get: (b) => b.session.config_hash },
  { name: 'materials_version', get: (b) => b.session.materials_version },
  { name: 'materials_status', get: (b) => b.session.materials_status },
  { name: 'randomisation_algorithm', get: (b) => b.session.schedule_algorithm },
  { name: 'random_seed', get: (b) => b.session.random_seed },
  { name: 'started_at', get: (b) => b.session.started_at },
  { name: 'completed_at', get: (b) => b.session.completed_at },
  { name: 'ended_at', get: (b) => b.session.ended_at },
  { name: 'main_trial_count', get: (b) => b.trials.filter((t) => !t.is_practice).length },
  { name: 'completed_trial_count', get: (b) => mainAnswered(b) },
  { name: 'practice_completed_count', get: (b) => b.trials.filter((t) => t.is_practice && t.trial_status === 'answered').length },
  { name: 'presentation_attempt_count', get: (b) => b.attempts.length },
  { name: 'interrupted_attempt_count', get: (b) => b.attempts.filter((a) => a.is_valid === false).length },
  { name: 'flagged_attempt_count', get: (b) => b.attempts.filter((a) => a.flags.length > 0).length },
  { name: 'replay_count_total', get: (b) => b.trials.reduce((n, t) => n + t.replay_count, 0) },
  { name: 'resume_count', get: (b) => b.session.resume_count },
  { name: 'user_agent', get: (b) => b.session.display.user_agent },
  { name: 'viewport_width', get: (b) => b.session.display.viewport_width },
  { name: 'viewport_height', get: (b) => b.session.display.viewport_height },
  { name: 'screen_width', get: (b) => b.session.display.screen_width },
  { name: 'screen_height', get: (b) => b.session.display.screen_height },
  { name: 'device_pixel_ratio', get: (b) => b.session.display.device_pixel_ratio },
  { name: 'color_depth', get: (b) => b.session.display.color_depth },
  { name: 'est_refresh_hz', get: (b) => b.session.display.est_refresh_hz },
  { name: 'prefers_reduced_motion', get: (b) => b.session.display.prefers_reduced_motion },
  { name: 'fullscreen_at_start', get: (b) => b.session.display.fullscreen },
  { name: 'calibration_status', get: (b) => b.session.scale.calibration_status },
  { name: 'pixels_per_mm', get: (b) => b.session.scale.css_px_per_mm },
  { name: 'scale_mode_configured', get: (b) => b.session.scale.scale_mode_configured },
  { name: 'scale_mode_used', get: (b) => b.session.scale.scale_mode_used },
  { name: 'css_px_per_original_px', get: (b) => b.session.scale.css_px_per_opx },
  { name: 'affirmation_arrangements_in_place', get: (b) => b.session.affirmations.arrangements_in_place },
  { name: 'affirmation_materials_approved', get: (b) => b.session.affirmations.materials_approved },
  { name: 'session_flags', get: (b) => b.session.flags.join(';') },
  // calibration detail (remote)
  { name: 'calibration_method', get: (b) => b.session.calibration?.method ?? (b.session.scale.calibration_status === 'uncalibrated' ? 'none' : null) },
  { name: 'calibration_repeats_px_per_mm', get: (b) => b.session.calibration?.repeats?.map((x) => Math.round(x * 10000) / 10000).join(';') },
  { name: 'calibration_uncertainty_rel', get: (b) => b.session.calibration?.uncertainty_rel },
  // participant self-report (not technically verified)
  { name: 'declared_quiet_environment', get: (b) => b.session.declarations?.quiet_environment },
  { name: 'declared_other_apps_closed', get: (b) => b.session.declarations?.other_apps_closed },
  { name: 'declared_zoom_100', get: (b) => b.session.declarations?.zoom_100 },
  { name: 'declared_same_device', get: (b) => b.session.declarations?.same_device },
  { name: 'declared_no_tab_switching', get: (b) => b.session.declarations?.no_tab_switching },
  // technical device check
  { name: 'device_check_eligible', get: (b) => b.session.device_check?.eligible },
  { name: 'device_check_reasons', get: (b) => b.session.device_check?.reasons.join(';') },
  { name: 'fine_pointer_available', get: (b) => b.session.device_check?.fine_pointer_available },
  { name: 'max_touch_points', get: (b) => b.session.device_check?.max_touch_points },
  // central-server bookkeeping (present in server exports)
  { name: 'sync_state', get: (b) => b.session.server?.sync_state },
  { name: 'server_created_at', get: (b) => b.session.server?.created_at },
  { name: 'server_last_sync_at', get: (b) => b.session.server?.last_sync_at },
  { name: 'server_main_trials_received', get: (b) => b.session.server?.main_trials_received },
  { name: 'client_pending_at_last_sync', get: (b) => b.session.server?.client_pending },
  { name: 'server_conflicts', get: (b) => b.session.server?.conflicts },
];

export const trialColumns: Column<TrialRecord>[] = [
  { name: 'session_id', get: (t) => t.session_id },
  { name: 'participant_id', get: (t) => t.participant_id },
  { name: 'mode', get: (t) => t.mode },
  { name: 'trial_uid', get: (t) => t.trial_uid },
  { name: 'trial_id', get: (t) => t.trial_id },
  { name: 'block', get: (t) => t.block },
  { name: 'trial_index', get: (t) => t.trial_index },
  { name: 'is_practice', get: (t) => t.is_practice },
  { name: 'first_condition', get: (t) => t.first_condition },
  { name: 'second_condition', get: (t) => t.second_condition },
  { name: 'is_self_comparison', get: (t) => t.is_self_comparison },
  { name: 'response', get: (t) => t.response },
  { name: 'chosen_condition', get: (t) => t.chosen_condition },
  { name: 'replay_count', get: (t) => t.replay_count },
  { name: 'presentation_attempt_count', get: (t) => t.presentation_attempt_count },
  { name: 'interrupted_attempt_count', get: (t) => t.interrupted_attempt_count },
  { name: 'response_time_ms', get: (t) => t.response_time_ms },
  { name: 'final_response_timestamp', get: (t) => t.final_response_timestamp },
  { name: 'trial_status', get: (t) => t.trial_status },
  { name: 'responded_after_valid_presentation', get: (t) => t.responded_after_valid_presentation },
  { name: 'trial_flags', get: (t) => t.flags.join(';') },
  { name: 'server_received_at', get: (t) => (t as TrialRecord & { server_received_at?: string }).server_received_at },
];

const bar = (a: AttemptRecord, pos: 'first' | 'second'): BarTiming | undefined => a.bars.find((b) => b.position === pos);
const barCols = (pos: 'first' | 'second'): Column<AttemptRecord>[] => [
  { name: `${pos}_nominal_start_ms`, get: (a) => bar(a, pos)?.nominal_start_ms },
  { name: `${pos}_first_frame_ms`, get: (a) => bar(a, pos)?.first_frame_ms },
  { name: `${pos}_completion_frame_ms`, get: (a) => bar(a, pos)?.completion_frame_ms },
  { name: `${pos}_observed_ms`, get: (a) => round(bar(a, pos)?.observed_ms) },
  { name: `${pos}_frame_count`, get: (a) => bar(a, pos)?.frame_count },
  { name: `${pos}_mean_frame_interval_ms`, get: (a) => round(bar(a, pos)?.mean_frame_interval_ms) },
  { name: `${pos}_max_frame_interval_ms`, get: (a) => round(bar(a, pos)?.max_frame_interval_ms) },
  { name: `${pos}_long_frame_count`, get: (a) => bar(a, pos)?.long_frame_count },
];
const round = (v: number | null | undefined) => (v === null || v === undefined ? v : Math.round(v * 1000) / 1000);

export const attemptColumns: Column<AttemptRecord>[] = [
  { name: 'session_id', get: (a) => a.session_id },
  { name: 'participant_id', get: (a) => a.participant_id },
  { name: 'mode', get: (a) => a.mode },
  { name: 'attempt_id', get: (a) => a.attempt_id },
  { name: 'trial_uid', get: (a) => a.trial_uid },
  { name: 'trial_id', get: (a) => a.trial_id },
  { name: 'block', get: (a) => a.block },
  { name: 'attempt_number', get: (a) => a.attempt_number },
  { name: 'attempt_kind', get: (a) => a.attempt_kind },
  { name: 'attempt_status', get: (a) => a.attempt_status },
  { name: 'is_valid', get: (a) => a.is_valid },
  { name: 'invalid_reason', get: (a) => a.invalid_reason },
  { name: 'attempt_flags', get: (a) => a.flags.join(';') },
  { name: 'started_at', get: (a) => a.started_at },
  { name: 'first_condition', get: (a) => a.first_condition },
  { name: 'second_condition', get: (a) => a.second_condition },
  { name: 'requested_bar_ms', get: (a) => a.requested_bar_ms },
  { name: 'inter_bar_ms', get: (a) => a.inter_bar_ms },
  ...barCols('first'),
  ...barCols('second'),
  { name: 'attempt_max_frame_interval_ms', get: (a) => round(a.attempt_max_frame_interval_ms) },
  { name: 'device_pixel_ratio', get: (a) => a.device_pixel_ratio },
  { name: 'viewport_width', get: (a) => a.viewport_width },
  { name: 'viewport_height', get: (a) => a.viewport_height },
  { name: 'server_received_at', get: (a) => (a as AttemptRecord & { server_received_at?: string }).server_received_at },
];

export const eventColumns: Column<EventRecord>[] = [
  { name: 'event_id', get: (e) => e.event_id },
  { name: 'event_uid', get: (e) => e.event_uid },
  { name: 'session_id', get: (e) => e.session_id },
  { name: 'trial_uid', get: (e) => e.trial_uid },
  { name: 'attempt_id', get: (e) => e.attempt_id },
  { name: 'type', get: (e) => e.type },
  { name: 'wall_time', get: (e) => e.wall_time },
  { name: 'perf_ms', get: (e) => round(e.perf_ms) },
  { name: 'detail_json', get: (e) => JSON.stringify(e.detail) },
];

export function scopeLabel(scope: ExportScope): string {
  return scope.kind === 'mode' ? `${scope.mode}-all-sessions` : `session-${scope.session_id}`;
}

export interface ExportFiles {
  baseName: string;
  files: Record<string, string>;
}

const BOM = '﻿';

export function buildExportFiles(input: ExportInput): ExportFiles {
  const { scope } = input;
  const bundles = input.bundles.filter((b) =>
    scope.kind === 'mode' ? b.session.mode === scope.mode : b.session.session_id === scope.session_id,
  );
  // Guard: a mode export must never contain rows from another mode.
  if (scope.kind === 'mode') {
    for (const b of bundles) {
      const leak = [b.session, ...b.trials, ...b.attempts].find((r) => (r as SessionRecord | TrialRecord | AttemptRecord).mode !== scope.mode);
      if (leak) throw new Error(`Export guard: record from mode "${(leak as SessionRecord).mode}" in a "${scope.mode}" export`);
    }
  }
  bundles.sort((a, b) => a.session.started_at.localeCompare(b.session.started_at));
  const modes = [...new Set(bundles.map((b) => b.session.mode))];
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const json = {
    export_format_version: EXPORT_FORMAT_VERSION,
    exported_at: exportedAt,
    app_version: input.appVersion,
    scope,
    modes_included: modes,
    synthetic_data: modes.includes('synthetic'),
    configuration: input.config,
    materials: input.materialsMeta,
    calibration_profile_on_device: input.calibrationProfile,
    sessions: bundles,
  };
  const syntheticBanner = modes.includes('synthetic')
    ? 'WARNING: THIS PACKAGE CONTAINS SYNTHETIC (SIMULATED) DATA. IT IS NOT REAL PARTICIPANT DATA.\r\n\r\n'
    : '';
  const readme =
    syntheticBanner +
    `Harrison et al. (2010) Study 2 reconstruction — data export\r\n` +
    `format: ${EXPORT_FORMAT_VERSION}; app ${input.appVersion}; exported ${exportedAt}\r\n` +
    `scope: ${scopeLabel(scope)}; modes: ${modes.join(', ') || '(none)'}; sessions: ${bundles.length}\r\n\r\n` +
    `Files: sessions.csv (1 row/session), trials.csv (1 row/scheduled trial, practice flagged), ` +
    `presentation_attempts.csv (1 row/presentation attempt incl. interrupted ones), events.csv, export.json (complete raw data).\r\n` +
    `Join keys: session_id; trial_uid (trials <-> attempts/events); attempt_id (attempts <-> events).\r\n` +
    `Encoding: UTF-8 with BOM, CRLF, RFC 4180 quoting. Empty field = missing value.\r\n` +
    `See docs/05-data-dictionary.md for every column.\r\n`;
  return {
    baseName: `study2-${scopeLabel(scope)}-${exportedAt.replace(/[:.]/g, '-')}`,
    files: {
      'README.txt': readme,
      'sessions.csv': BOM + toCsv(sessionColumns, bundles),
      'trials.csv': BOM + toCsv(trialColumns, bundles.flatMap((b) => b.trials)),
      'presentation_attempts.csv': BOM + toCsv(attemptColumns, bundles.flatMap((b) => b.attempts)),
      'events.csv': BOM + toCsv(eventColumns, bundles.flatMap((b) => b.events)),
      'export.json': JSON.stringify(json, null, 2),
    },
  };
}

export function exportZip(files: ExportFiles): Uint8Array {
  return makeZip(Object.entries(files.files).map(([name, data]) => ({ name, data })));
}
