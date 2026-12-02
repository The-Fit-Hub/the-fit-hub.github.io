import { state, activeProgram } from '../db';
import { addDays, doneSets, entryHasData, fmtDuration, fmtEntry, fmtSet, fmtShort, fmtTarget, isoWeek, weekStart, workoutStats, fmtTiny, fmtNum } from '../logic';
import { go, useStore } from './common';

export function HistoryPage() {
  useStore();
  const ws = state.workouts;
  if (!ws.length) {
    return (
      <div class="page">
        <div class="eyebrow">Every session you log</div>
        <h1 class="title">History</h1>
        <p class="empty">Nothing logged yet. Start a session from Today and tick your sets: they show up here.</p>
      </div>
    );
  }
  const weeks = new Map<string, typeof ws>();
  for (const w of ws) {
    const k = weekStart(w.date);
    if (!weeks.has(k)) weeks.set(k, []);
    weeks.get(k)!.push(w);
  }
  return (
    <div class="page">
      <div class="eyebrow">{ws.length} workouts</div>
      <h1 class="title">History</h1>
      {[...weeks.entries()].map(([k, list]) => {
        const done = list.filter((w) => w.finishedAt).length;
        return (
          <>
            <div class="sec-h">Week {isoWeek(k)}<span class="aside">{fmtTiny(k)} – {fmtTiny(addDays(k, 6))} · {done} done</span></div>
            {list.map((w) => {
              const st = workoutStats(w);
              return (
                <button class="hrow" onClick={() => go(w.finishedAt ? '/history/' + w.id : '/workout/' + w.id)}>
                  <span class="d">{fmtShort(w.date)}</span>
                  <span class="s">
                    <b>{w.sessionName}</b>
                    <div>{w.finishedAt ? st.sets + ' sets · ' + fmtDuration(st.duration) + (st.volume ? ' · ' + st.volume.toLocaleString('en-GB') + ' kg moved' : '') : 'In progress'}</div>
                  </span>
                  <span class="chev" aria-hidden="true">›</span>
                </button>
              );
            })}
          </>
        );
      })}
    </div>
  );
}

export function WorkoutDetail({ id }: { id: string }) {
  useStore();
  const w = state.workouts.find((x) => x.id === id);
  if (!w) {
    return (
      <div class="page">
        <p class="empty">This workout was deleted.</p>
        <button class="btn block" onClick={() => go('/history')}>Back to History</button>
      </div>
    );
  }
  const st = workoutStats(w);
  const p = state.programs.find((x) => x.id === w.programId) || activeProgram();
  const order = p?.sessions.find((s) => s.id === w.sessionId)?.blocks.flatMap((b) => b.items.map((i) => i.id)) || [];
  const entries = Object.values(w.entries)
    .filter(entryHasData)
    .sort((a, b) => (order.indexOf(a.slotId) + 1 || 999) - (order.indexOf(b.slotId) + 1 || 999));
  return (
    <div class="page">
      <button class="backbtn" style={{ padding: '0 0 8px' }} onClick={() => history.length > 1 ? history.back() : go('/history')}>‹ Back</button>
      <div class="eyebrow">{fmtShort(w.date)}{w.finishedAt ? '' : ' · in progress'}</div>
      <h1 class="title">{w.sessionName}</h1>
      <div class="stats">
        <div class="stat"><div class="k">Time</div><div class="v">{st.duration ? fmtDuration(st.duration) : '—'}</div></div>
        <div class="stat"><div class="k">Sets</div><div class="v">{st.sets}</div></div>
        <div class="stat"><div class="k">Volume</div><div class="v">{st.volume ? fmtNum(st.volume / 1000, 1) + ' t' : '—'}</div></div>
      </div>
      <div class="card">
        {entries.length ? (
          <ul class="dlist">
            {entries.map((e) => {
              const d = doneSets(e);
              const t = fmtTarget(e.log, e.target);
              return (
                <li>
                  <b>{e.name}</b>
                  <div class="v">{fmtEntry(e)}</div>
                  {t && <div class="small muted">Target was {t}{hitTarget(e) ? ' · ✓ hit' : ''}</div>}
                  {d.length < e.sets.length && <div class="small muted">{d.length}/{e.sets.length} sets ticked{e.sets.filter((s) => !s.done && s.reps != null).length ? ' · unticked: ' + e.sets.filter((s) => !s.done && s.reps != null).map((s) => fmtSet(e.log, s)).join(', ') : ''}</div>}
                </li>
              );
            })}
          </ul>
        ) : <p class="muted">No sets logged.</p>}
      </div>
      {w.note && <div class="card"><h2>Note</h2><p>{w.note}</p></div>}
      <div class="row">
        <button class="btn ghost" onClick={() => go('/workout/' + w.id)}>{w.finishedAt ? 'Edit' : 'Resume'}</button>
      </div>
    </div>
  );
}

function hitTarget(e: { log: string; sets: { done: boolean; reps?: number | null; kg?: number | null }[]; target?: { kg?: number | null; reps?: number[] } }): boolean {
  const t = e.target;
  if (!t?.reps?.length) return false;
  const d = e.sets.filter((s) => s.done);
  if (d.length < t.reps.length) return false;
  return t.reps.every((r, i) => (d[i].reps ?? 0) >= r && (t.kg == null || (d[i].kg ?? 0) >= t.kg));
}
