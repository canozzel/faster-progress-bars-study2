import { describe, expect, it } from 'vitest';
import { studyConfig } from '../src/config';
import { csvField, parseCsv } from '../src/data/csv';
import { attemptColumns, buildExportFiles, exportZip, sessionColumns, trialColumns } from '../src/data/export';
import { crc32 } from '../src/data/zip';
import type { SessionBundle } from '../src/types';
import { makeSession } from './helpers';

function bundle(seed: number, mode: 'pilot' | 'main' | 'demo', answer = true): SessionBundle {
  const { session, trials } = makeSession(seed, mode);
  if (answer) {
    trials.filter((t) => !t.is_practice).slice(0, 3).forEach((t, i) => {
      t.response = (['first', 'second', 'equal'] as const)[i];
      t.chosen_condition = i === 0 ? t.first_condition : i === 1 ? t.second_condition : null;
      t.trial_status = 'answered';
      t.response_time_ms = 812.4;
    });
  }
  session.notes = 'note with "quotes", commas,\nand a newline — and ü/ç/ş';
  return { session, trials, attempts: [], events: [] };
}

const input = (bundles: SessionBundle[], scope: Parameters<typeof buildExportFiles>[0]['scope']) => ({
  scope,
  bundles,
  appVersion: 'test',
  config: studyConfig,
  materialsMeta: { materials_version: 'draft-0.1', status: 'DRAFT' },
  calibrationProfile: null,
  exportedAt: '2026-11-06T12:00:00.000Z',
});

describe('CSV', () => {
  it('escapes quotes, commas, newlines; missing stays empty', () => {
    expect(csvField(null)).toBe('');
    expect(csvField(undefined)).toBe('');
    expect(csvField(0)).toBe('0');
    expect(csvField(false)).toBe('false');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('line1\nline2')).toBe('"line1\nline2"');
  });

  it('round-trips trials.csv: same columns, values, and missing responses stay missing', () => {
    const b = bundle(5, 'pilot');
    const files = buildExportFiles(input([b], { kind: 'mode', mode: 'pilot' }));
    expect(files.files['trials.csv'].startsWith('﻿')).toBe(true);
    const rows = parseCsv(files.files['trials.csv']);
    expect(rows[0]).toEqual(trialColumns.map((c) => c.name));
    expect(rows).toHaveLength(1 + b.trials.length);
    const idx = (n: string) => rows[0].indexOf(n);
    const data = rows.slice(1);
    for (const [i, t] of b.trials.entries()) {
      expect(data[i][idx('trial_uid')]).toBe(t.trial_uid);
      expect(data[i][idx('response')]).toBe(t.response ?? '');
      expect(data[i][idx('response_time_ms')]).toBe(t.response_time_ms === null ? '' : String(t.response_time_ms));
    }
    const unanswered = data.filter((r) => r[idx('trial_status')] === 'pending');
    expect(unanswered.length).toBeGreaterThan(0);
    expect(unanswered.every((r) => r[idx('response')] === '' && r[idx('chosen_condition')] === '')).toBe(true);
  });

  it('sessions.csv contains every required field and survives awkward text', () => {
    const files = buildExportFiles(input([bundle(6, 'main')], { kind: 'mode', mode: 'main' }));
    const rows = parseCsv(files.files['sessions.csv']);
    for (const f of ['session_id', 'participant_id', 'mode', 'session_status', 'app_version', 'configuration_version', 'materials_version', 'random_seed', 'started_at', 'completed_at', 'completed_trial_count', 'user_agent', 'viewport_width', 'viewport_height', 'device_pixel_ratio', 'calibration_status', 'pixels_per_mm']) {
      expect(rows[0]).toContain(f);
    }
    expect(rows[0]).toEqual(sessionColumns.map((c) => c.name));
    expect(rows[1][rows[0].indexOf('completed_trial_count')]).toBe('3');
    expect(rows[1][rows[0].indexOf('pixels_per_mm')]).toBe('');
    const json = JSON.parse(files.files['export.json']);
    expect(json.sessions[0].session.notes).toContain('"quotes", commas,\nand a newline — and ü/ç/ş');
  });

  it('presentation_attempts.csv header has per-bar timing columns', () => {
    const names = attemptColumns.map((c) => c.name);
    for (const p of ['first', 'second']) for (const s of ['observed_ms', 'frame_count', 'max_frame_interval_ms']) expect(names).toContain(`${p}_${s}`);
  });
});

describe('mode separation', () => {
  it('a main export never includes pilot or demo sessions', () => {
    const files = buildExportFiles(input([bundle(1, 'pilot'), bundle(2, 'main'), bundle(3, 'demo')], { kind: 'mode', mode: 'main' }));
    const rows = parseCsv(files.files['sessions.csv']);
    expect(rows).toHaveLength(2);
    expect(rows[1][rows[0].indexOf('mode')]).toBe('main');
    const trows = parseCsv(files.files['trials.csv']);
    expect(trows.slice(1).every((r) => r[trows[0].indexOf('mode')] === 'main')).toBe(true);
  });

  it('the guard throws if a mislabeled record would leak into a mode export', () => {
    const b = bundle(4, 'main');
    b.trials[0].mode = 'pilot';
    expect(() => buildExportFiles(input([b], { kind: 'mode', mode: 'main' }))).toThrow(/Export guard/);
  });
});

describe('ZIP', () => {
  it('produces a valid stored zip with the expected files', () => {
    const files = buildExportFiles(input([bundle(1, 'pilot')], { kind: 'session', session_id: 'S-TEST-1-pilot' }));
    const zip = exportZip(files);
    expect(new DataView(zip.buffer).getUint32(0, true)).toBe(0x04034b50);
    const text = new TextDecoder().decode(zip);
    for (const n of ['sessions.csv', 'trials.csv', 'presentation_attempts.csv', 'events.csv', 'export.json', 'README.txt']) expect(text).toContain(n);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});
