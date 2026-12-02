// Data model shared by the whole app. Everything lives in IndexedDB on the phone.

/** How a slot is logged. Decides which inputs each set row shows. */
export type LogKind =
  | 'load'    // kg × reps (weights, machines, cables)
  | 'bw'      // bodyweight reps, optional added kg (pull-ups, dips)
  | 'height'  // box height in cm × reps (box jumps)
  | 'reps'    // reps only, quality focus (plyo push-ups)
  | 'time'    // seconds per set (planks, holds, stretches)
  | 'cardio'  // km + minutes (run, bike, swim, row)
  | 'check';  // done + minutes (a class, a tennis session, a mobility routine)

export const LOG_KINDS: LogKind[] = ['load', 'bw', 'height', 'reps', 'time', 'cardio', 'check'];

/** Next-session target written by Claude. Every field is optional. */
export interface Target {
  kg?: number | null;
  reps?: number[];
  sec?: number;
  km?: number;
  min?: number;
  text?: string;
}

export interface Slot {
  id: string;            // stable id: logs and targets are keyed on it, across program revisions
  name: string;
  ex?: string;           // exercise id in the public-domain demo library
  log: LogKind;
  sets: number;
  reps?: [number, number]; // rep range, e.g. [6, 10]
  sec?: number;          // default seconds per set (time)
  km?: number;           // planned distance (cardio)
  min?: number;          // planned minutes (cardio / check)
  side?: string;         // "per arm", "per leg"…
  inc?: number;          // usual load step in kg (shown as info)
  cue?: string;          // coaching cue shown in the detail sheet
  demoNote?: string;     // what differs between the demo photo and the real exercise
  target?: Target;
}

export type BlockKind = 'single' | 'superset' | 'chain' | 'explosive' | 'circuit';

export interface Block {
  kind: BlockKind;
  rest: number;          // seconds, used by the rest timer
  restMax?: number;      // upper bound when the rest is a range (shown as text)
  label?: string;
  items: Slot[];
}

export interface Session {
  id: string;
  name: string;
  focus?: string;
  minutes?: number;
  warmup?: [string, string][]; // [duration, what to do]
  blocks: Block[];
}

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const DAY_KEYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export interface Habit {
  id: string;
  label: string;
  meta?: string;
}

export interface Program {
  id: string;
  name: string;
  rev?: string;
  owner?: string;
  note?: string;       // coach note from Claude, shown on Today
  noteDate?: string;
  schedule: Partial<Record<DayKey, string>>; // day → session id
  habits: Habit[];
  sessions: Session[];
  importedAt: string;  // ISO timestamp
  updatedAt: string;
}

export interface SetLog {
  kg?: number | null;
  reps?: number | null;
  sec?: number | null;
  km?: number | null;
  min?: number | null;
  done: boolean;
}

export interface ExerciseLog {
  slotId: string;
  name: string;
  log: LogKind;
  ex?: string;
  side?: string;
  sets: SetLog[];
  target?: Target;     // the target that was shown when the workout was done
}

export interface Workout {
  id: string;
  date: string;        // YYYY-MM-DD (local)
  programId: string;
  sessionId: string;
  sessionName: string;
  startedAt: number;
  finishedAt?: number | null;
  note?: string;
  entries: Record<string, ExerciseLog>;
}

export interface HabitDay {
  date: string;
  checks: Record<string, boolean>;
}

export interface BodyEntry {
  date: string;
  weightKg?: number | null;
  waistCm?: number | null;
}

export interface Settings {
  name: string;
  activeProgramId: string | null;
  lastBackupAt: number | null;
  lastExportAt: number | null;
  sound: boolean;
  theme: 'system' | 'light' | 'dark';
  onboarded: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  activeProgramId: null,
  lastBackupAt: null,
  lastExportAt: null,
  sound: true,
  theme: 'system',
  onboarded: false,
};

export interface BackupFile {
  carnet: 1;
  kind: 'backup';
  exportedAt: string;
  settings: Settings;
  programs: Program[];
  workouts: Workout[];
  habits: HabitDay[];
  body: BodyEntry[];
}
