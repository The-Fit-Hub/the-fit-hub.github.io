// "Copy for Claude": a readable summary plus a compact JSON block, so Claude can review the
// period precisely and send back next-session targets keyed on the same exercise ids.
import type { State } from './db';
import type { Program } from './types';
import { ymd, addDays, doneSets, entryHasData, fmtEntry, fmtShort, fmtTarget, prescription, rollingAvg, workoutStats, fmtDuration, allSlots, fmtNum } from './logic';

export interface ExportRange { from: string; to: string }

export function buildClaudeExport(s: State, program: Program | null, range: ExportRange, now = new Date()): string {
  const { from, to } = range;
  const name = s.settings.name || 'Me';
  const workouts = s.workouts
    .filter((w) => w.date >= from && w.date <= to)
    .sort((a, b) => (a.date === b.date ? a.startedAt - b.startedAt : a.date < b.date ? -1 : 1));
  const L: string[] = [];
  L.push('# Carnet export · ' + name + ' · ' + from + ' → ' + to);
  L.push('');
  if (program) {
    L.push('Program: ' + program.name + ' (id `' + program.id + '`' + (program.rev ? ', rev ' + program.rev : '') + ')');
  }
  L.push('Exported ' + ymd(now) + ' ' + now.toTimeString().slice(0, 5) + '. Please review and send back a targets update for the next sessions.');
  L.push('');

  // Workouts
  L.push('## Workouts (' + workouts.length + ')');
  if (!workouts.length) L.push('No workout logged in this period.');
  const slotIndex = new Map(allSlots(program).map((x) => [x.id, x]));
  for (const w of workouts) {
    const st = workoutStats(w);
    L.push('');
    L.push('### ' + fmtShort(w.date) + ' · ' + w.sessionName + (st.duration ? ' · ' + fmtDuration(st.duration) : '') + (w.finishedAt ? '' : ' · not finished'));
    const entries = Object.values(w.entries).filter(entryHasData);
    if (!entries.length) L.push('- nothing logged');
    for (const e of entries) {
      const slot = slotIndex.get(e.slotId);
      const presc = slot ? prescription(slot) : '';
      const tgt = fmtTarget(e.log, e.target);
      const planned = slot ? slot.sets : e.sets.length;
      const done = doneSets(e).length;
      L.push(
        '- ' + e.name + ' `' + e.slotId + '`' + (presc ? ' (' + presc + ')' : '') +
          ': ' + fmtEntry(e) +
          (done < planned ? ' [' + done + '/' + planned + ' sets]' : '') +
          (tgt ? ' · target was ' + tgt : ''),
      );
    }
    if (w.note) L.push('- Note: ' + w.note);
  }

  // Habits
  const habits = program?.habits || [];
  if (habits.length) {
    L.push('');
    L.push('## Daily habits');
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    for (const h of habits) {
      const n = days.filter((d) => s.habits[d]?.checks[h.id]).length;
      L.push('- ' + h.label + ': ' + n + '/' + days.length + ' days');
    }
  }

  // Body
  const body = Object.values(s.body).filter((b) => b.date >= addDays(from, -7) && b.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
  const inRange = body.filter((b) => b.date >= from);
  if (inRange.length) {
    L.push('');
    L.push('## Body');
    const w = body.filter((b) => b.weightKg != null).map((b) => ({ date: b.date, v: b.weightKg as number }));
    const wr = w.filter((p) => p.date >= from);
    if (wr.length) {
      const avg = rollingAvg(w).filter((p) => p.date >= from);
      L.push('- Weight: ' + wr.map((p) => p.date.slice(5) + ' ' + fmtNum(p.v)).join(', ') + ' · 7-day average now ' + fmtNum(avg[avg.length - 1].v) + ' kg');
    }
    const waist = inRange.filter((b) => b.waistCm != null);
    if (waist.length) L.push('- Waist: ' + waist.map((b) => b.date.slice(5) + ' ' + fmtNum(b.waistCm) + ' cm').join(', '));
  }

  // Machine-readable block
  const data = {
    carnet: 1,
    kind: 'export',
    name,
    program: program ? { id: program.id, rev: program.rev ?? null } : null,
    from,
    to,
    workouts: workouts.map((w) => ({
      date: w.date,
      session: w.sessionId,
      min: w.finishedAt ? Math.round((w.finishedAt - w.startedAt) / 60000) : null,
      note: w.note || undefined,
      ex: Object.fromEntries(
        Object.values(w.entries)
          .filter(entryHasData)
          .map((e) => [
            e.slotId,
            doneSets(e).length
              ? doneSets(e).map((x) => compactSet(e.log, x))
              : e.sets.filter((x) => x.reps != null || x.sec != null || x.km != null).map((x) => compactSet(e.log, x)),
          ]),
      ),
    })),
    habits: habits.length
      ? Object.fromEntries(habits.map((h) => [h.id, Object.values(s.habits).filter((d) => d.date >= from && d.date <= to && d.checks[h.id]).map((d) => d.date)]))
      : undefined,
    body: inRange.length ? inRange.map((b) => ({ d: b.date, kg: b.weightKg ?? undefined, waist: b.waistCm ?? undefined })) : undefined,
  };
  L.push('');
  L.push('```json');
  L.push(JSON.stringify(data));
  L.push('```');
  return L.join('\n');
}

function compactSet(log: string, s: { kg?: number | null; reps?: number | null; sec?: number | null; km?: number | null; min?: number | null }) {
  switch (log) {
    case 'load':
    case 'bw':
    case 'height':
      return s.kg ? [s.kg, s.reps ?? null] : [0, s.reps ?? null];
    case 'reps':
      return s.reps ?? null;
    case 'time':
      return s.sec ?? null;
    case 'cardio':
      return [s.km ?? null, s.min ?? null];
    default:
      return s.min ?? 1;
  }
}
