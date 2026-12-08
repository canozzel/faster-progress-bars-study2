// Generates a clearly labelled SYNTHETIC example export (mode = "synthetic") using the app's own
// schedule, session and export code, so the example files have exactly the real format.
// Responses are random draws that do NOT depend on condition: no effect is built in.
//
//   npm run synthetic            → examples/synthetic/ (folder) + examples/synthetic-export.zip

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { studyConfig, materials } from '../src/config';
import { mulberry32 } from '../src/core/schedule';
import { buildExportFiles, exportZip } from '../src/data/export';
import { buildSession, chosenCondition } from '../src/engine/session-factory';
import type { AttemptRecord, BarTiming, ResponseCode, SessionBundle } from '../src/types';

const OUT = join(process.cwd(), 'examples');
const N_PARTICIPANTS = 12;
const rand = mulberry32(20261106);
const pick = (): ResponseCode => {
  const r = rand();
  return r < 0.36 ? 'first' : r < 0.72 ? 'second' : 'equal';
};

const bundles: SessionBundle[] = [];
for (let p = 1; p <= N_PARTICIPANTS; p++) {
  const sid = `S-SYNTH-${String(p).padStart(3, '0')}`;
  const start = Date.UTC(2026, 10, 6, 9 + p, 0, 0);
  const { session, trials } = buildSession({
    participant_id: `SYN-${String(p).padStart(3, '0')}`,
    mode: 'synthetic',
    seed: 1000 + p,
    conditions: studyConfig.conditions,
    practice_count: studyConfig.practice.trial_count,
    app_version: 'synthetic-generator',
    config_version: studyConfig.config_version,
    config_hash: 'synthetic',
    materials_version: materials.materials_version,
    materials_status: materials.status,
    display: { user_agent: 'SYNTHETIC', viewport_width: 1440, viewport_height: 900, screen_width: 1440, screen_height: 900, device_pixel_ratio: 2, color_depth: 30, prefers_reduced_motion: false, est_refresh_hz: 60, fullscreen: true },
    calibration: null,
    scale: { scale_mode_configured: 'physical_calibrated', scale_mode_used: 'physical_calibrated', css_px_per_opx: 1.15, calibration_status: 'calibrated', css_px_per_mm: 5.0, mm_per_opx: 1 / studyConfig.scale.original_px_per_mm },
    affirmations: { arrangements_in_place: false, materials_approved: false },
    flags: ['SYNTHETIC_DATA'],
    session_id: sid,
    started_at: new Date(start).toISOString(),
  });
  const attempts: AttemptRecord[] = [];
  const stopAt = p === N_PARTICIPANTS ? 30 : Infinity; // last synthetic participant "stops" after 30 main trials
  let t = start + 120_000;
  for (const tr of trials) {
    if (!tr.is_practice && tr.trial_index > stopAt) continue;
    const interrupted = rand() < 0.03;
    const kinds: AttemptRecord['attempt_kind'][] = interrupted ? ['initial', 'restart'] : ['initial'];
    if (rand() < 0.05) kinds.push('replay');
    kinds.forEach((kind, k) => {
      const bad = interrupted && k === 0;
      const bar = (position: 'first' | 'second'): BarTiming => ({
        position,
        condition: position === 'first' ? tr.first_condition : tr.second_condition,
        requested_ms: 5000,
        nominal_start_ms: position === 'first' ? 0 : 5000,
        first_frame_ms: position === 'first' ? 0 : bad ? null : 5000 + rand() * 16,
        completion_frame_ms: bad ? null : (position === 'first' ? 5000 : 10000) + rand() * 16,
        observed_ms: bad ? null : 5000 + rand() * 16,
        frame_count: bad ? 120 : 300,
        mean_frame_interval_ms: 16.67,
        max_frame_interval_ms: 17 + rand() * 3,
        long_frame_count: 0,
      });
      tr.presentation_attempt_count++;
      if (kind === 'replay') tr.replay_count++;
      if (bad) tr.interrupted_attempt_count++;
      attempts.push({
        attempt_id: `${tr.trial_uid}/A${String(tr.presentation_attempt_count).padStart(2, '0')}`,
        session_id: sid, participant_id: session.participant_id, mode: 'synthetic', trial_uid: tr.trial_uid, trial_id: tr.trial_id, block: tr.block,
        attempt_number: tr.presentation_attempt_count, attempt_kind: kind, attempt_status: bad ? 'interrupted' : 'completed', is_valid: !bad,
        invalid_reason: bad ? 'visibility_hidden' : null, flags: [], started_at: new Date((t += 11_000)).toISOString(), perf_origin_ms: t - start,
        first_condition: tr.first_condition, second_condition: tr.second_condition, requested_bar_ms: 5000, inter_bar_ms: 0,
        bars: [bar('first'), bar('second')], attempt_max_frame_interval_ms: 19, device_pixel_ratio: 2, viewport_width: 1440, viewport_height: 900,
      });
    });
    const r = pick();
    tr.response = r;
    tr.chosen_condition = chosenCondition(tr, r);
    tr.response_time_ms = Math.round(600 + rand() * 2500);
    tr.final_response_timestamp = new Date((t += 2000)).toISOString();
    tr.trial_status = 'answered';
    tr.responded_after_valid_presentation = true;
  }
  if (stopAt !== Infinity) {
    session.session_status = 'stopped_by_participant';
    session.stage = 'stopped';
    session.ended_at = new Date(t).toISOString();
  } else {
    session.session_status = 'completed';
    session.stage = 'complete';
    session.completed_at = session.ended_at = new Date(t).toISOString();
  }
  session.notes = 'SYNTHETIC — generated by scripts/make-synthetic-export.ts; not a real participant.';
  bundles.push({ session, trials, attempts, events: [{ event_id: p, session_id: sid, trial_uid: null, attempt_id: null, type: 'synthetic_session_generated', wall_time: session.started_at, perf_ms: 0, detail: { generator_seed: 20261106 } }] });
}

const files = buildExportFiles({
  scope: { kind: 'mode', mode: 'synthetic' },
  bundles,
  appVersion: 'synthetic-generator',
  config: studyConfig,
  materialsMeta: { materials_version: materials.materials_version, status: materials.status },
  calibrationProfile: null,
  exportedAt: '2026-11-06T12:00:00.000Z',
});
const dir = join(OUT, 'synthetic');
mkdirSync(dir, { recursive: true });
for (const [name, text] of Object.entries(files.files)) writeFileSync(join(dir, name), text);
writeFileSync(join(OUT, 'synthetic-export.zip'), exportZip(files));
console.log(`Wrote ${dir}/ and examples/synthetic-export.zip (${bundles.length} SYNTHETIC sessions).`);
