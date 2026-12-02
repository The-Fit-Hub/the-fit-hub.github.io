import type { Block, DayKey, ExerciseLog, LogKind, Program, Session, SetLog, Slot, Target, Workout } from './types';
import { DAY_KEYS } from './types';

/* ---------- dates (always local calendar days, stored as YYYY-MM-DD) ---------- */

const pad = (n: number) => (n < 10 ? '0' + n : '' + n);

export function ymd(d: Date): string {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
export function today(): string {
  return ymd(new Date());
}
export function parseDay(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // noon avoids DST edge cases
}
export function addDays(s: string, n: number): string {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 864e5);
}
/** Monday of the week containing s. */
export function weekStart(s: string): string {
  const dow = (parseDay(s).getDay() + 6) % 7;
  return addDays(s, -dow);
}
export function dayKey(s: string): DayKey {
  return DAY_KEYS[(parseDay(s).getDay() + 6) % 7];
}
export function isoWeek(s: string): number {
  const [y, m, dd] = s.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, dd));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 864e5 + 1) / 7);
}

const LONG = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const TINY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
export const fmtLong = (s: string) => LONG.format(parseDay(s));
export const fmtShort = (s: string) => SHORT.format(parseDay(s));
export const fmtTiny = (s: string) => TINY.format(parseDay(s));
export const fmtWeekday = (s: string) => WEEKDAY.format(parseDay(s));

/* ---------- numbers ---------- */

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
export function fmtNum(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  const f = Math.pow(10, digits);
  return String(Math.round(n * f) / f);
}
export function fmtDuration(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return m + ' min';
  return Math.floor(m / 60) + ' h ' + pad(m % 60);
}
export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return Math.floor(s / 60) + ':' + pad(s % 60);
}

/* ---------- program helpers ---------- */

export function allSlots(p: Program | null | undefined): Slot[] {
  if (!p) return [];
  return p.sessions.flatMap((s) => s.blocks.flatMap((b) => b.items));
}
export function findSession(p: Program | null | undefined, id: string): Session | undefined {
  return p?.sessions.find((s) => s.id === id);
}
export function scheduledSession(p: Program | null | undefined, date: string): Session | undefined {
  if (!p) return undefined;
  const id = p.schedule[dayKey(date)];
  return id ? findSession(p, id) : undefined;
}
export function repRange(slot: Slot): string {
  if (!slot.reps) return '';
  return slot.reps[0] === slot.reps[1] ? String(slot.reps[0]) : slot.reps[0] + '–' + slot.reps[1];
}
/** "3 × 6–10 per arm", "3 × 30 s", "5 km", "45 min" */
export function prescription(slot: Slot): string {
  const side = slot.side ? ' ' + slot.side : '';
  switch (slot.log) {
    case 'time':
      return slot.sets + ' × ' + (slot.sec ? slot.sec + ' s' : 'hold') + side;
    case 'cardio': {
      const bits = [slot.km ? slot.km + ' km' : '', slot.min ? slot.min + ' min' : ''].filter(Boolean);
      return bits.join(' · ') || 'Cardio';
    }
    case 'check':
      return slot.min ? slot.min + ' min' : 'Session';
    default:
      return slot.sets + ' × ' + (repRange(slot) || '—') + side;
  }
}
export function restText(b: Block): string {
  if (b.restMax && b.restMax !== b.rest) return b.rest + '–' + b.restMax + ' s';
  return b.rest + ' s';
}
export function blockTitle(b: Block, index: number): string {
  if (b.label) return b.label;
  switch (b.kind) {
    case 'explosive': return 'Explosive';
    case 'superset': return 'Superset ' + index;
    case 'chain': return 'Back-to-back';
    case 'circuit': return 'Circuit ' + index;
    default: return 'Block ' + index;
  }
}
export function blockHint(b: Block): string {
  switch (b.kind) {
    case 'explosive': return 'right after the warm-up · rest ' + restText(b);
    case 'superset': return 'alternate · rest ' + restText(b) + ' after each pair';
    case 'chain': return 'no rest between them · rest ' + restText(b) + ' after';
    case 'circuit': return 'one round = every exercise · rest ' + restText(b) + ' after each round';
    default: return 'rest ' + restText(b) + ' between sets';
  }
}

/**
 * Should the rest timer start after ticking set `setIndex` of item `itemIndex`?
 * In supersets/circuits/chains you move straight to the next exercise and rest after the last one
 * of the round. If a later exercise has no set at this index (2 sets vs 3), rest now.
 */
export function restAfter(block: Block, itemIndex: number, setIndex: number): boolean {
  if (block.items.length < 2 || block.kind === 'single' || block.kind === 'explosive') return true;
  for (let k = itemIndex + 1; k < block.items.length; k++) {
    if (block.items[k].sets > setIndex) return false;
  }
  return true;
}

/* ---------- logs ---------- */

export function setHasData(s: SetLog | undefined): boolean {
  if (!s) return false;
  return [s.kg, s.reps, s.sec, s.km, s.min].some((v) => v !== null && v !== undefined) || s.done;
}
export function entryHasData(e: ExerciseLog | undefined): boolean {
  return !!e && e.sets.some((s) => s.done || [s.reps, s.sec, s.km, s.min].some((v) => v !== null && v !== undefined));
}
export function doneSets(e: ExerciseLog | undefined): SetLog[] {
  return e ? e.sets.filter((s) => s.done) : [];
}
export function workoutStats(w: Workout) {
  let sets = 0;
  let volume = 0;
  let exercises = 0;
  for (const e of Object.values(w.entries)) {
    const d = doneSets(e);
    if (d.length) exercises++;
    sets += d.length;
    if (e.log === 'load') for (const s of d) volume += (s.kg || 0) * (s.reps || 0);
  }
  const duration = w.finishedAt ? w.finishedAt - w.startedAt : 0;
  return { sets, volume: Math.round(volume), exercises, duration };
}

/** One set as text, according to the log kind. */
export function fmtSet(log: LogKind, s: SetLog): string {
  switch (log) {
    case 'load':
      return (s.kg !== null && s.kg !== undefined ? fmtNum(s.kg, 2) : '?') + '×' + (s.reps ?? '?');
    case 'bw':
      return (s.kg ? '+' + fmtNum(s.kg, 2) + 'kg×' : '') + (s.reps ?? '?');
    case 'height':
      return (s.kg !== null && s.kg !== undefined ? fmtNum(s.kg, 1) + 'cm×' : '') + (s.reps ?? '?');
    case 'reps':
      return String(s.reps ?? '?');
    case 'time':
      return (s.sec ?? '?') + 's';
    case 'cardio': {
      const bits = [];
      if (s.km !== null && s.km !== undefined) bits.push(fmtNum(s.km, 2) + ' km');
      if (s.min !== null && s.min !== undefined) bits.push(fmtNum(s.min, 1) + ' min');
      const p = pace(s);
      if (p) bits.push(p + '/km');
      return bits.join(' · ') || 'done';
    }
    case 'check':
      return s.min ? fmtNum(s.min, 0) + ' min' : 'done';
  }
}
export function fmtEntry(e: ExerciseLog): string {
  const d = doneSets(e);
  const sets = d.length ? d : e.sets.filter(setHasData);
  if (!sets.length) return '—';
  // compress "40×8, 40×8, 40×7" → "40 kg × 8, 8, 7" when the load is constant
  if ((e.log === 'load' || e.log === 'height') && sets.every((s) => s.kg === sets[0].kg) && sets[0].kg != null) {
    const unit = e.log === 'load' ? ' kg' : ' cm';
    return fmtNum(sets[0].kg, 2) + unit + ' × ' + sets.map((s) => s.reps ?? '?').join(', ');
  }
  return sets.map((s) => fmtSet(e.log, s)).join(', ');
}
export function fmtTarget(log: LogKind, t: Target | undefined): string {
  if (!t) return '';
  const parts: string[] = [];
  if (t.kg !== null && t.kg !== undefined) {
    if (log === 'load') parts.push(fmtNum(t.kg, 2) + ' kg');
    else if (log === 'bw' && t.kg) parts.push('+' + fmtNum(t.kg, 2) + ' kg');
    else if (log === 'height') parts.push(fmtNum(t.kg, 1) + ' cm');
  }
  if (t.reps && t.reps.length) {
    const same = t.reps.every((r) => r === t.reps![0]);
    parts.push(same ? t.reps.length + ' × ' + t.reps[0] : t.reps.join(', ') + ' reps');
  }
  if (t.sec) parts.push(t.sec + ' s');
  if (t.km) parts.push(t.km + ' km');
  if (t.min) parts.push(t.min + ' min');
  return [parts.join(' · '), t.text].filter(Boolean).join(' — ');
}

export function pace(s: SetLog): string | null {
  if (!s.km || !s.min || s.km <= 0) return null;
  const secPerKm = (s.min * 60) / s.km;
  return fmtClock(secPerKm);
}

/** Last finished-or-not workout that logged this slot before `beforeDate` (or excluding workout id). */
export function lastFor(workouts: Workout[], slotId: string, excludeId?: string, beforeDate?: string): { date: string; e: ExerciseLog } | null {
  let best: { date: string; e: ExerciseLog; t: number } | null = null;
  for (const w of workouts) {
    if (w.id === excludeId) continue;
    if (beforeDate && w.date > beforeDate) continue;
    const e = w.entries[slotId];
    if (!entryHasData(e)) continue;
    const t = w.startedAt;
    if (!best || w.date > best.date || (w.date === best.date && t > best.t)) best = { date: w.date, e, t };
  }
  return best ? { date: best.date, e: best.e } : null;
}

/* ---------- progress metrics ---------- */

/** Epley estimated 1RM, the usual single number that sums up load × reps. */
export function e1rm(kg: number, reps: number): number {
  if (reps <= 0) return 0;
  if (reps === 1) return kg;
  return kg * (1 + reps / 30);
}

export interface MetricInfo { label: string; unit: string; higherIsBetter: boolean }
export function metricInfo(log: LogKind): MetricInfo {
  switch (log) {
    case 'load': return { label: 'Estimated 1RM', unit: 'kg', higherIsBetter: true };
    case 'bw': return { label: 'Best set (reps)', unit: 'reps', higherIsBetter: true };
    case 'height': return { label: 'Box height', unit: 'cm', higherIsBetter: true };
    case 'reps': return { label: 'Best set (reps)', unit: 'reps', higherIsBetter: true };
    case 'time': return { label: 'Longest hold', unit: 's', higherIsBetter: true };
    case 'cardio': return { label: 'Pace', unit: 'min/km', higherIsBetter: false };
    case 'check': return { label: 'Duration', unit: 'min', higherIsBetter: true };
  }
}
export function metricValue(e: ExerciseLog): number | null {
  const sets = doneSets(e).length ? doneSets(e) : e.sets.filter(setHasData);
  if (!sets.length) return null;
  let v: number | null = null;
  const max = (x: number | null | undefined) => {
    if (x === null || x === undefined || !Number.isFinite(x)) return;
    v = v === null ? x : Math.max(v, x);
  };
  switch (e.log) {
    case 'load':
      sets.forEach((s) => s.kg && s.reps && max(e1rm(s.kg, s.reps)));
      break;
    case 'bw':
    case 'reps':
      sets.forEach((s) => max(s.reps));
      break;
    case 'height':
      sets.forEach((s) => max(s.kg));
      break;
    case 'time':
      sets.forEach((s) => max(s.sec));
      break;
    case 'check':
      sets.forEach((s) => max(s.min));
      break;
    case 'cardio': {
      // best (lowest) pace in min/km
      let best: number | null = null;
      for (const s of sets) {
        if (s.km && s.min && s.km > 0) {
          const p = s.min / s.km;
          best = best === null ? p : Math.min(best, p);
        }
      }
      return best === null ? null : Math.round(best * 100) / 100;
    }
  }
  return v === null ? null : Math.round((v as number) * 10) / 10;
}

/* ---------- body ---------- */

/** Average of values over the 7 days ending on each date that has a value. */
export function rollingAvg(points: { date: string; v: number }[], days = 7): { date: string; v: number }[] {
  const sorted = [...points].sort((a, b) => (a.date < b.date ? -1 : 1));
  return sorted.map((p) => {
    const from = addDays(p.date, -(days - 1));
    const win = sorted.filter((q) => q.date >= from && q.date <= p.date);
    return { date: p.date, v: Math.round((win.reduce((s, q) => s + q.v, 0) / win.length) * 10) / 10 };
  });
}

/* ---------- ids ---------- */

export function uid(prefix = ''): string {
  const r = Math.random().toString(36).slice(2, 8);
  return prefix + Date.now().toString(36) + r;
}

/** Empty log rows for a slot, pre-filled from the target load (weight is usually constant). */
export function blankEntry(slot: Slot): ExerciseLog {
  const sets: SetLog[] = [];
  for (let i = 0; i < Math.max(1, slot.sets); i++) sets.push({ done: false });
  return { slotId: slot.id, name: slot.name, log: slot.log, ex: slot.ex, side: slot.side, sets, target: slot.target };
}
