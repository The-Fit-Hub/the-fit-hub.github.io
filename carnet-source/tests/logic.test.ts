import { describe, it, expect } from 'vitest';
import { addDays, weekStart, dayKey, isoWeek, restAfter, e1rm, metricValue, fmtEntry, fmtTarget, rollingAvg, lastFor, prescription } from '../src/logic';
import type { Block, ExerciseLog, Workout } from '../src/types';

const slot = (id: string, sets: number) => ({ id, name: id, log: 'load' as const, sets, reps: [8, 10] as [number, number] });

describe('dates', () => {
  it('handles weeks and day keys', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekStart('2026-12-02')).toBe('2026-11-30'); // Wednesday → Monday
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // Sunday belongs to the same week
    expect(dayKey('2026-12-02')).toBe('wed');
    expect(isoWeek('2026-12-02')).toBe(49);
    expect(isoWeek('2026-09-14')).toBe(38);
    expect(isoWeek('2027-01-01')).toBe(53);
  });
});

describe('rest timer rules', () => {
  const ss: Block = { kind: 'superset', rest: 90, items: [slot('a1', 3), slot('a2', 3)] };
  const chain: Block = { kind: 'chain', rest: 60, items: [slot('c1', 3), slot('c2', 2)] };
  const single: Block = { kind: 'single', rest: 90, items: [slot('s', 3)] };
  it('rests only after the last exercise of a superset round', () => {
    expect(restAfter(ss, 0, 0)).toBe(false);
    expect(restAfter(ss, 1, 0)).toBe(true);
  });
  it('rests after A1 when A2 has no set at that index', () => {
    expect(restAfter(chain, 0, 1)).toBe(false);
    expect(restAfter(chain, 0, 2)).toBe(true);
  });
  it('rests after every set of a single exercise', () => {
    expect(restAfter(single, 0, 0)).toBe(true);
  });
});

describe('metrics and formatting', () => {
  const e: ExerciseLog = { slotId: 'x', name: 'Bench', log: 'load', sets: [
    { kg: 40, reps: 8, done: true }, { kg: 40, reps: 8, done: true }, { kg: 40, reps: 7, done: true },
  ] };
  it('computes Epley 1RM from the best set', () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(metricValue(e)).toBeCloseTo(50.7, 1);
  });
  it('compresses constant loads', () => {
    expect(fmtEntry(e)).toBe('40 kg × 8, 8, 7');
  });
  it('formats targets', () => {
    expect(fmtTarget('load', { kg: 42.5, reps: [8, 8, 8] })).toBe('42.5 kg · 3 × 8');
    expect(fmtTarget('bw', { kg: 0, reps: [7, 6, 6], text: 'slow negatives' })).toBe('7, 6, 6 reps — slow negatives');
  });
  it('cardio pace is lower-better', () => {
    const run: ExerciseLog = { slotId: 'r', name: 'Run', log: 'cardio', sets: [{ km: 5, min: 27.5, done: true }] };
    expect(metricValue(run)).toBe(5.5);
    expect(fmtEntry(run)).toBe('5 km · 27.5 min · 5:30/km');
  });
  it('prescription text', () => {
    expect(prescription({ ...slot('x', 3), side: 'per arm' })).toBe('3 × 8–10 per arm');
    expect(prescription({ id: 'p', name: 'Plank', log: 'time', sets: 3, sec: 40 })).toBe('3 × 40 s');
  });
  it('rolling average', () => {
    const r = rollingAvg([{ date: '2026-12-01', v: 72 }, { date: '2026-12-02', v: 73 }, { date: '2026-12-10', v: 71 }]);
    expect(r.map((p) => p.v)).toEqual([72, 72.5, 71]);
  });
  it('finds the previous log for a slot', () => {
    const mk = (id: string, date: string, reps: number): Workout => ({ id, date, programId: 'p', sessionId: 's', sessionName: 'S', startedAt: Date.parse(date), entries: { x: { ...e, sets: [{ kg: 40, reps, done: true }] } } });
    const ws = [mk('a', '2026-11-20', 6), mk('b', '2026-11-27', 8), mk('c', '2026-12-04', 9)];
    expect(lastFor(ws, 'x', 'c')!.date).toBe('2026-11-27');
  });
});
