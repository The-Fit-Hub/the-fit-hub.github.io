import { describe, it, expect } from 'vitest';
import { parseImport, applyTargets, ImportError } from '../src/program';

const prog = {
  carnet: 1, kind: 'program',
  program: {
    id: 'mat-gym', name: 'Gym', schedule: { mon: 'push', Thursday: 'rest', fri: 'nope' },
    habits: ['Zero coke / milk tea', { id: 'snack', label: 'Snack', meta: '16h' }],
    sessions: [{ id: 'push', name: 'Push', blocks: [
      { kind: 'superset', rest: 90, items: [
        { id: 'push-bench', name: 'Bench', sets: 3, reps: [6, 10], target: { kg: 40, reps: [8, 8, 8] } },
        { name: 'Lateral raise', sets: 3, reps: [12, 15], side: 'per arm' },
      ] },
      { name: 'Plank', log: 'time', sets: 3, sec: 40 },
    ] }],
  },
};

describe('parseImport', () => {
  it('reads a program pasted inside a code fence with smart quotes around', () => {
    const text = 'Here you go:\n```json\n' + JSON.stringify(prog) + '\n```\nEnjoy';
    const r = parseImport(text);
    expect(r.kind).toBe('program');
    if (r.kind !== 'program') return;
    expect(r.program.sessions[0].blocks[0].items[1].id).toBe('push-lateral-raise');
    expect(r.program.sessions[0].blocks[1].kind).toBe('single');
    expect(r.program.schedule).toEqual({ mon: 'push' });
    expect(r.program.habits.map((h) => h.id)).toEqual(['zero-coke-milk-tea', 'snack']);
    expect(r.warnings.some((w) => w.includes('nope'))).toBe(true);
  });
  it('explains truncated codes', () => {
    expect(() => parseImport(JSON.stringify(prog).slice(0, 80) + '}')).toThrow(ImportError);
    expect(() => parseImport('')).toThrow(/Nothing to import/);
  });
  it('reads a targets update and applies it', () => {
    const r = parseImport(JSON.stringify({ carnet: 1, kind: 'targets', program: 'mat-gym', note: 'Good week', targets: { 'push-bench': { kg: 42.5, reps: [8, 8, 8] }, ghost: 'x' } }));
    expect(r.kind).toBe('targets');
    const p = parseImport(JSON.stringify(prog));
    if (r.kind !== 'targets' || p.kind !== 'program') return;
    const out = applyTargets(p.program, r.targets, r.note, '2026-12-07');
    expect(out.applied).toBe(1);
    expect(out.unknown).toEqual(['ghost']);
    expect(out.program.sessions[0].blocks[0].items[0].target).toEqual({ kg: 42.5, reps: [8, 8, 8] });
    expect(out.program.note).toBe('Good week');
  });
  it('rejects unknown log types with a clear message', () => {
    const bad = JSON.parse(JSON.stringify(prog));
    bad.program.sessions[0].blocks[1].log = 'swim';
    expect(() => parseImport(JSON.stringify(bad))).toThrow(/unknown log type/);
  });
});
