// Local storage: one IndexedDB database on the phone. Everything is also kept in memory
// (a few hundred workouts at most) so screens render instantly and work offline.
import { openDB, type IDBPDatabase } from 'idb';
import type { BackupFile, BodyEntry, HabitDay, Program, Settings, Workout } from './types';
import { DEFAULT_SETTINGS } from './types';

const DB_NAME = 'carnet';

export interface State {
  settings: Settings;
  programs: Program[];
  workouts: Workout[];
  habits: Record<string, HabitDay>;
  body: Record<string, BodyEntry>;
}

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  if (!dbp) {
    dbp = openDB(DB_NAME, 1, {
      upgrade(d) {
        d.createObjectStore('kv');
        d.createObjectStore('programs', { keyPath: 'id' });
        const w = d.createObjectStore('workouts', { keyPath: 'id' });
        w.createIndex('date', 'date');
        d.createObjectStore('habits', { keyPath: 'date' });
        d.createObjectStore('body', { keyPath: 'date' });
      },
    });
  }
  return dbp;
}

export const state: State = {
  settings: { ...DEFAULT_SETTINGS },
  programs: [],
  workouts: [],
  habits: {},
  body: {},
};

/* ---------- change notifications (screens re-render on any change) ---------- */
type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribe(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let version = 0;
export function getVersion() {
  return version;
}
function emit() {
  version++;
  listeners.forEach((l) => l());
}

export async function loadAll(): Promise<void> {
  const d = await db();
  const settings = (await d.get('kv', 'settings')) as Settings | undefined;
  state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  state.programs = (await d.getAll('programs')) as Program[];
  state.workouts = ((await d.getAll('workouts')) as Workout[]).sort(byDateDesc);
  state.habits = Object.fromEntries(((await d.getAll('habits')) as HabitDay[]).map((h) => [h.date, h]));
  state.body = Object.fromEntries(((await d.getAll('body')) as BodyEntry[]).map((b) => [b.date, b]));
  emit();
}

function byDateDesc(a: Workout, b: Workout) {
  return a.date === b.date ? b.startedAt - a.startedAt : a.date < b.date ? 1 : -1;
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/* ---------- settings ---------- */
export async function saveSettings(patch: Partial<Settings>) {
  state.settings = { ...state.settings, ...patch };
  emit();
  await (await db()).put('kv', clone(state.settings), 'settings');
}

/* ---------- programs ---------- */
export function activeProgram(): Program | null {
  const id = state.settings.activeProgramId;
  return state.programs.find((p) => p.id === id) || state.programs[0] || null;
}
export async function saveProgram(p: Program, makeActive = false) {
  const i = state.programs.findIndex((x) => x.id === p.id);
  if (i >= 0) state.programs[i] = p;
  else state.programs.push(p);
  await (await db()).put('programs', clone(p));
  if (makeActive || !state.settings.activeProgramId) await saveSettings({ activeProgramId: p.id });
  emit();
}
export async function deleteProgram(id: string) {
  state.programs = state.programs.filter((p) => p.id !== id);
  await (await db()).delete('programs', id);
  if (state.settings.activeProgramId === id) await saveSettings({ activeProgramId: state.programs[0]?.id ?? null });
  emit();
}

/* ---------- workouts ---------- */
export async function saveWorkout(w: Workout) {
  const i = state.workouts.findIndex((x) => x.id === w.id);
  if (i >= 0) state.workouts[i] = w;
  else state.workouts.push(w);
  state.workouts.sort(byDateDesc);
  emit();
  await (await db()).put('workouts', clone(w));
}
export async function deleteWorkout(id: string) {
  state.workouts = state.workouts.filter((w) => w.id !== id);
  emit();
  await (await db()).delete('workouts', id);
}
/** The workout in progress, if any (started, not finished). */
export function openWorkout(): Workout | null {
  return state.workouts.find((w) => !w.finishedAt) || null;
}

/* ---------- habits ---------- */
export async function setHabit(date: string, habitId: string, on: boolean) {
  const h = state.habits[date] || { date, checks: {} };
  h.checks = { ...h.checks, [habitId]: on };
  state.habits = { ...state.habits, [date]: h };
  emit();
  await (await db()).put('habits', clone(h));
}

/* ---------- body ---------- */
export async function saveBody(entry: BodyEntry) {
  const empty = (entry.weightKg === null || entry.weightKg === undefined) && (entry.waistCm === null || entry.waistCm === undefined);
  const next = { ...state.body };
  if (empty) delete next[entry.date];
  else next[entry.date] = entry;
  state.body = next;
  emit();
  const d = await db();
  if (empty) await d.delete('body', entry.date);
  else await d.put('body', clone(entry));
}

/* ---------- backup ---------- */
export function makeBackup(): BackupFile {
  return clone({
    carnet: 1 as const,
    kind: 'backup' as const,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    programs: state.programs,
    workouts: state.workouts,
    habits: Object.values(state.habits),
    body: Object.values(state.body),
  });
}

export async function restoreBackup(b: BackupFile) {
  const d = await db();
  const tx = d.transaction(['kv', 'programs', 'workouts', 'habits', 'body'], 'readwrite');
  await Promise.all([
    tx.objectStore('programs').clear(),
    tx.objectStore('workouts').clear(),
    tx.objectStore('habits').clear(),
    tx.objectStore('body').clear(),
  ]);
  const settings = { ...DEFAULT_SETTINGS, ...(b.settings || {}), onboarded: true };
  await tx.objectStore('kv').put(settings, 'settings');
  for (const p of b.programs || []) await tx.objectStore('programs').put(p);
  for (const w of b.workouts || []) await tx.objectStore('workouts').put(w);
  for (const h of b.habits || []) await tx.objectStore('habits').put(h);
  for (const e of b.body || []) await tx.objectStore('body').put(e);
  await tx.done;
  await loadAll();
}

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* not supported */
  }
  return false;
}

/** Test helper: wipe everything. */
export async function _resetForTests() {
  if (dbp) (await dbp).close();
  dbp = null;
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
  state.settings = { ...DEFAULT_SETTINGS };
  state.programs = [];
  state.workouts = [];
  state.habits = {};
  state.body = {};
}
