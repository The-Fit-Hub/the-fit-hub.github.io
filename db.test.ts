import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { state, loadAll, saveProgram, saveWorkout, setHabit, saveBody, makeBackup, restoreBackup, _resetForTests, activeProgram } from '../src/db';
import { parseImport } from '../src/program';
import { buildClaudeExport } from '../src/exportClaude';

const program = () => {
  const r = parseImport(JSON.stringify({ kind: 'program', program: { id: 'p', name: 'P', habits: ['Water'], schedule: { wed: 'push' }, sessions: [{ id: 'push', name: 'Push', blocks: [{ items: [{ id: 'bench', name: 'Bench', sets: 2, reps: [8, 10], target: { kg: 40, reps: [8, 8] } }] }] }] } }));
  if (r.kind !== 'program') throw new Error();
  return r.program;
};

describe('storage round trip', () => {
  beforeEach(async () => { await _resetForTests(); });
  it('persists, exports for Claude, backs up and restores', async () => {
    await saveProgram(program(), true);
    await saveWorkout({ id: 'w1', date: '2026-12-02', programId: 'p', sessionId: 'push', sessionName: 'Push', startedAt: 1, finishedAt: 1 + 35 * 60000, note: 'knee fine',
      entries: { bench: { slotId: 'bench', name: 'Bench', log: 'load', target: { kg: 40, reps: [8, 8] }, sets: [{ kg: 40, reps: 9, done: true }, { kg: 40, reps: 8, done: true }] } } });
    await setHabit('2026-12-02', 'water', true);
    await saveBody({ date: '2026-12-02', weightKg: 72.4, waistCm: 80 });
    await loadAll();
    expect(state.workouts).toHaveLength(1);
    expect(activeProgram()!.id).toBe('p');

    const md = buildClaudeExport(state, activeProgram(), { from: '2026-11-26', to: '2026-12-02' }, new Date('2026-12-02T20:00:00Z'));
    expect(md).toContain('Bench `bench` (2 × 8–10): 40 kg × 9, 8 · target was 40 kg · 2 × 8');
    expect(md).toContain('Water: 1/7 days');
    expect(md).toContain('"ex":{"bench":[[40,9],[40,8]]}');

    const b = makeBackup();
    await _resetForTests();
    await loadAll();
    expect(state.workouts).toHaveLength(0);
    await restoreBackup(JSON.parse(JSON.stringify(b)));
    expect(state.workouts[0].note).toBe('knee fine');
    expect(state.body['2026-12-02'].waistCm).toBe(80);
    expect(state.habits['2026-12-02'].checks.water).toBe(true);
  });
});
