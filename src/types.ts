// Shared record types. These shapes are what is persisted in IndexedDB and exported.

export type Mode = 'demo' | 'pilot' | 'main' | 'synthetic';
export type ResponseCode = 'first' | 'second' | 'equal';
export type Block = 'practice' | 'main';

export type SessionStatus =
  | 'in_progress'
  | 'completed'
  | 'stopped_by_participant'
  | 'declined_consent'
  | 'ineligible_device'
  | 'terminated_by_researcher';

export type Stage =
  | 'consent'
  | 'device_check'
  | 'calibration'
  | 'instructions'
  | 'practice'
  | 'practice_done'
  | 'main'
  | 'debrief'
  | 'complete'
  | 'stopped';

export type ConditionId =
  | 'still'
  | 'backward_accelerating'
  | 'backward_decelerating'
  | 'backward_constant'
  | 'forward_accelerating'
  | 'forward_decelerating'
  | 'forward_constant';

export interface Condition {
  id: ConditionId;
  code: number;
  label: string;
  v0_mm_s: number;
  v1_mm_s: number;
}

export interface CalibrationProfile {
  /** card = match an ID-1 card (85.60 mm) twice; ruler = measure an on-screen bar; skipped = none. */
  method: 'card' | 'ruler' | 'skipped';
  reference_css_px: number;
  measured_mm: number;
  css_px_per_mm: number;
  /** Individual settings (CSS px per mm) when the method was repeated (card: 2–3 settings). */
  repeats?: number[];
  /** Half-range of the repeated settings relative to their mean (null if not repeated). */
  uncertainty_rel?: number | null;
  /** Smallest adjustment step available to the participant, in CSS px. */
  adjust_step_css_px?: number;
  device_pixel_ratio: number;
  screen_width: number;
  screen_height: number;
  user_agent: string;
  created_at: string;
}

export type CalibrationStatus = 'calibrated' | 'uncalibrated' | 'stale';

export interface ScaleInfo {
  scale_mode_configured: string;
  scale_mode_used: 'physical_calibrated' | 'css_one_to_one';
  css_px_per_opx: number;
  calibration_status: CalibrationStatus;
  css_px_per_mm: number | null;
  /** Physical size of one original pixel, only known when calibrated. */
  mm_per_opx: number | null;
}

export interface DisplayInfo {
  user_agent: string;
  viewport_width: number;
  viewport_height: number;
  screen_width: number;
  screen_height: number;
  device_pixel_ratio: number;
  color_depth: number;
  prefers_reduced_motion: boolean;
  est_refresh_hz: number | null;
  fullscreen: boolean;
}

/** Participant self-report (not technically verified). */
export interface Declarations {
  quiet_environment: boolean;
  other_apps_closed: boolean;
  zoom_100: boolean;
  same_device: boolean;
  no_tab_switching: boolean;
  declared_at: string;
}

/** Technical device checks (measured by the browser, not self-report). */
export interface DeviceCheck {
  fine_pointer_available: boolean;
  coarse_pointer_only: boolean;
  max_touch_points: number;
  mobile_user_agent: boolean;
  viewport_ok_unscaled: boolean;
  eligible: boolean;
  reasons: string[];
  checked_at: string;
}

/** Added by the server; never sent by the client. */
export interface ServerSessionInfo {
  created_at: string;
  last_sync_at: string | null;
  client_pending: number | null;
  main_trials_received: number;
  practice_trials_received: number;
  attempts_received: number;
  events_received: number;
  conflicts: number;
  sync_state: 'complete' | 'pending_sync' | 'in_progress' | 'incomplete';
}

export interface ScheduledTrial {
  trial_id: string;
  block: Block;
  trial_index: number;
  first_condition: ConditionId;
  second_condition: ConditionId;
}

export interface SessionRecord {
  session_id: string;
  participant_id: string;
  mode: Mode;
  session_status: SessionStatus;
  stage: Stage;
  app_version: string;
  config_version: string;
  config_hash: string;
  materials_version: string;
  materials_status: string;
  schedule_algorithm: string;
  random_seed: number;
  schedule: ScheduledTrial[];
  started_at: string;
  completed_at: string | null;
  ended_at: string | null;
  display: DisplayInfo;
  calibration: CalibrationProfile | null;
  scale: ScaleInfo;
  affirmations: { arrangements_in_place: boolean; materials_approved: boolean };
  declarations?: Declarations | null;
  device_check?: DeviceCheck | null;
  server?: ServerSessionInfo;
  resume_count: number;
  flags: string[];
  notes: string;
}

export interface TrialRecord {
  trial_uid: string;
  session_id: string;
  participant_id: string;
  mode: Mode;
  trial_id: string;
  block: Block;
  trial_index: number;
  is_practice: boolean;
  first_condition: ConditionId;
  second_condition: ConditionId;
  is_self_comparison: boolean;
  response: ResponseCode | null;
  chosen_condition: ConditionId | null;
  replay_count: number;
  presentation_attempt_count: number;
  interrupted_attempt_count: number;
  response_time_ms: number | null;
  final_response_timestamp: string | null;
  trial_status: 'pending' | 'answered';
  responded_after_valid_presentation: boolean | null;
  flags: string[];
}

export interface BarTiming {
  position: 'first' | 'second';
  condition: ConditionId;
  requested_ms: number;
  /** All *_ms times are relative to the attempt's first frame (software clock). */
  nominal_start_ms: number;
  first_frame_ms: number | null;
  completion_frame_ms: number | null;
  observed_ms: number | null;
  frame_count: number;
  mean_frame_interval_ms: number | null;
  max_frame_interval_ms: number | null;
  long_frame_count: number;
}

export type AttemptKind = 'initial' | 'replay' | 'restart';

export interface AttemptRecord {
  attempt_id: string;
  session_id: string;
  participant_id: string;
  mode: Mode;
  trial_uid: string;
  trial_id: string;
  block: Block;
  attempt_number: number;
  attempt_kind: AttemptKind;
  attempt_status: 'running' | 'completed' | 'interrupted';
  is_valid: boolean | null;
  invalid_reason: string | null;
  flags: string[];
  started_at: string;
  perf_origin_ms: number | null;
  first_condition: ConditionId;
  second_condition: ConditionId;
  requested_bar_ms: number;
  inter_bar_ms: number;
  bars: BarTiming[];
  attempt_max_frame_interval_ms: number | null;
  device_pixel_ratio: number;
  viewport_width: number;
  viewport_height: number;
}

export interface EventRecord {
  event_id?: number;
  /** Random ID used for idempotent upload. */
  event_uid?: string;
  session_id: string;
  trial_uid: string | null;
  attempt_id: string | null;
  type: string;
  wall_time: string;
  perf_ms: number;
  detail: Record<string, unknown>;
}

export interface SessionBundle {
  session: SessionRecord;
  trials: TrialRecord[];
  attempts: AttemptRecord[];
  events: EventRecord[];
}
