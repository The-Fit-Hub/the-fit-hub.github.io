import { useState } from 'preact/hooks';
import { state, activeProgram } from '../db';
import { addDays, entryHasData, fmtEntry, fmtNum, fmtTiny, isoWeek, metricInfo, metricValue, rollingAvg, today, weekStart, allSlots } from '../logic';
import type { ExerciseLog, Slot } from '../types';
import { useStore } from './common';
import { LineChart, WeekBars, type Pt } from './Charts';

export function ProgressPage() {
  useStore();
  const [tab, setTab] = useState<'lifts' | 'body' | 'weeks'>('lifts');
  const [filter, setFilter] = useState('all');
  const p = activeProgram();
  return (
    <div class="page">
      <div class="eyebrow">Your numbers over time</div>
      <h1 class="title">Progress</h1>
      <div class="seg" role="group" aria-label="View" style={{ marginBottom: '14px' }}>
        <button aria-pressed={tab === 'lifts'} onClick={() => setTab('lifts')}>Exercises</button>
        <button aria-pressed={tab === 'body'} onClick={() => setTab('body')}>Body</button>
        <button aria-pressed={tab === 'weeks'} onClick={() => setTab('weeks')}>Consistency</button>
      </div>
      {tab === 'lifts' && <Lifts filter={filter} setFilter={setFilter} slots={p ? p.sessions : []} />}
      {tab === 'body' && <Body />}
      {tab === 'weeks' && <Weeks />}
    </div>
  );
}

function Lifts(props: { filter: string; setFilter: (f: string) => void; slots: { id: string; name: string; blocks: { items: Slot[] }[] }[] }) {
  const sessions = props.slots;
  // Collect every logged exercise, in program order first, then anything no longer in the program.
  const series = new Map<string, { name: string; log: ExerciseLog['log']; pts: (Pt & { e: ExerciseLog })[] }>();
  const sorted = [...state.workouts].sort((a, b) => (a.date === b.date ? a.startedAt - b.startedAt : a.date < b.date ? -1 : 1));
  for (const w of sorted) {
    for (const e of Object.values(w.entries)) {
      if (!entryHasData(e)) continue;
      const v = metricValue(e);
      if (!series.has(e.slotId)) series.set(e.slotId, { name: e.name, log: e.log, pts: [] });
      const s = series.get(e.slotId)!;
      if (v === null) continue;
      // one point per day: keep the best of the day
      const same = s.pts.find((x) => x.date === w.date);
      const better = (a: number, b: number) => (metricInfo(e.log).higherIsBetter ? a > b : a < b);
      if (same) { if (better(v, same.v)) Object.assign(same, { v, e, caption: fmtEntry(e) }); }
      else s.pts.push({ date: w.date, v, e, caption: fmtEntry(e) });
    }
  }
  if (!series.size) return <p class="empty">Charts appear after your first logged workout. Tick a few sets in a session and come back.</p>;

  const groups: { title: string; ids: string[] }[] = [];
  const shown = new Set<string>();
  for (const s of sessions) {
    if (props.filter !== 'all' && props.filter !== s.id) continue;
    const ids = s.blocks.flatMap((b) => b.items.map((i) => i.id)).filter((id) => series.has(id) && !shown.has(id));
    ids.forEach((id) => shown.add(id));
    groups.push({ title: s.name, ids });
  }
  if (props.filter === 'all') {
    const programIds = new Set(allSlots(activeProgram()).map((s) => s.id));
    const rest = [...series.keys()].filter((id) => !shown.has(id) && !programIds.has(id));
    if (rest.length) groups.push({ title: 'Other exercises', ids: rest });
  }
  return (
    <>
      <div class="chips" role="group" aria-label="Filter by session">
        <button aria-pressed={props.filter === 'all'} onClick={() => props.setFilter('all')}>All</button>
        {sessions.map((s) => <button aria-pressed={props.filter === s.id} onClick={() => props.setFilter(s.id)}>{s.name}</button>)}
      </div>
      {groups.map((g) => (
        <>
          <div class="sec-h">{g.title}</div>
          {g.ids.length === 0 && <p class="small muted">Nothing logged yet for this session.</p>}
          {g.ids.map((id) => {
            const s = series.get(id)!;
            const info = metricInfo(s.log);
            const pts = s.pts;
            if (!pts.length) {
              return (
                <div class="evo"><div class="evo-name">{s.name}</div><div class="evo-sub">Logged, but no number to chart yet (add the load or reps).</div></div>
              );
            }
            const first = pts[0].v;
            const lastV = pts[pts.length - 1].v;
            const delta = Math.round((lastV - first) * 10) / 10;
            const good = info.higherIsBetter ? delta > 0 : delta < 0;
            return (
              <div class="evo">
                <div class="evo-h">
                  <div class="evo-name">{s.name}</div>
                  <div class="evo-v">{fmtNum(lastV)} {info.unit}</div>
                </div>
                <div class="evo-sub">
                  {info.label}
                  {pts.length > 1 ? ' · ' + (delta > 0 ? '+' : delta < 0 ? '−' : '±') + fmtNum(Math.abs(delta)) + ' ' + info.unit + ' since ' + fmtTiny(pts[0].date) + (good ? ' ↗' : '') : ' · first session logged'}
                </div>
                <LineChart points={pts} unit={info.unit} label={s.name + ', ' + info.label} />
              </div>
            );
          })}
        </>
      ))}
      <p class="small muted" style={{ marginTop: '18px' }}>Weighted exercises: estimated 1RM (Epley), one number that sums up load and reps. Bodyweight: reps of your best set. Cardio: pace (lower is faster).</p>
    </>
  );
}

function Body() {
  const entries = Object.values(state.body).sort((a, b) => (a.date < b.date ? -1 : 1));
  const weights = entries.filter((e) => e.weightKg != null).map((e) => ({ date: e.date, v: e.weightKg as number }));
  const waist = entries.filter((e) => e.waistCm != null).map((e) => ({ date: e.date, v: e.waistCm as number }));
  if (!weights.length && !waist.length) return <p class="empty">Log your weight or waist on the Today screen. The trend shows up here.</p>;
  const avg = rollingAvg(weights);
  const lastAvg = avg[avg.length - 1];
  const weekAgo = avg.filter((p) => p.date <= addDays(lastAvg?.date || today(), -7)).slice(-1)[0];
  return (
    <>
      {weights.length > 0 && (
        <div class="evo">
          <div class="evo-h"><div class="evo-name">Weight</div><div class="evo-v">{fmtNum(lastAvg.v)} kg</div></div>
          <div class="evo-sub">7-day average{weekAgo ? ' · ' + (lastAvg.v - weekAgo.v > 0 ? '+' : lastAvg.v - weekAgo.v < 0 ? '−' : '±') + fmtNum(Math.abs(lastAvg.v - weekAgo.v)) + ' kg vs a week earlier' : ''}</div>
          <div class="legend"><span><i class="dot" />Daily</span><span><i />7-day average</span></div>
          <LineChart points={avg} raw={weights} unit="kg" label="Weight, 7-day average" />
        </div>
      )}
      {waist.length > 0 && (
        <div class="evo">
          <div class="evo-h"><div class="evo-name">Waist</div><div class="evo-v">{fmtNum(waist[waist.length - 1].v)} cm</div></div>
          <div class="evo-sub">Measured at the navel{waist.length > 1 ? ' · ' + (waist[waist.length - 1].v - waist[0].v > 0 ? '+' : '−') + fmtNum(Math.abs(waist[waist.length - 1].v - waist[0].v)) + ' cm since the first measure' : ''}</div>
          <LineChart points={waist} unit="cm" label="Waist" />
        </div>
      )}
    </>
  );
}

function Weeks() {
  const p = activeProgram();
  const t = today();
  const ws = weekStart(t);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const start = addDays(ws, -7 * (7 - i));
    const end = addDays(start, 6);
    const v = state.workouts.filter((w) => w.finishedAt && w.date >= start && w.date <= end).length;
    return { label: String(isoWeek(start)), v, current: start === ws };
  });
  const plan = p ? Object.keys(p.schedule).length : 0;
  // streak: consecutive finished weeks (before this one) that met the plan
  let streak = 0;
  for (let i = weeks.length - 2; i >= 0; i--) {
    if (plan && weeks[i].v >= plan) streak++;
    else break;
  }
  const habits = p?.habits || [];
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, -6 + i));
  return (
    <>
      <div class="stats">
        <div class="stat"><div class="k">This week</div><div class="v">{weeks[7].v}{plan ? '/' + plan : ''}</div></div>
        <div class="stat"><div class="k">8-wk avg</div><div class="v">{fmtNum(weeks.slice(0, 7).reduce((s, w) => s + w.v, 0) / 7)}</div></div>
        <div class="stat"><div class="k">Plan streak</div><div class="v">{streak} wk</div></div>
      </div>
      <div class="evo">
        <div class="evo-name">Sessions per week</div>
        <div class="evo-sub">Finished workouts, by week number</div>
        <WeekBars weeks={weeks} plan={plan || undefined} />
      </div>
      {habits.length > 0 && (
        <div class="evo">
          <div class="evo-name">Habits, last 7 days</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '8px', fontSize: '14px' }}>
            <tbody>
              {habits.map((h) => {
                const n = days.filter((d) => state.habits[d]?.checks[h.id]).length;
                return (
                  <tr style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '8px 0' }}>{h.label}</td>
                    <td style={{ width: '112px' }}>
                      <div class="tally" style={{ margin: 0 }} aria-label={n + ' of 7 days'}>
                        {days.map((d) => <div class={'tally-cell' + (state.habits[d]?.checks[h.id] ? ' done' : '')} style={{ width: '12px', height: '16px' }} />)}
                      </div>
                    </td>
                    <td class="mono small" style={{ textAlign: 'right', width: '34px' }}>{n}/7</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
