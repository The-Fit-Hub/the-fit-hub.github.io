import { useState } from 'preact/hooks';
import { state, activeProgram, openWorkout, setHabit, saveBody, saveWorkout } from '../db';
import { today, addDays, weekStart, isoWeek, fmtWeekday, fmtLong, fmtShort, scheduledSession, workoutStats, fmtDuration, uid, num, fmtNum, blankEntry, fmtTiny } from '../logic';
import { DAY_KEYS, type Session, type Workout } from '../types';
import { go, isIOS, isStandalone, useStore } from './common';
import { ImportSheet } from './ImportSheet';
import { BackupButton } from './More';

export function startWorkout(session: Session, date = today()): Workout {
  const p = activeProgram()!;
  const entries: Workout['entries'] = {};
  session.blocks.forEach((b) => b.items.forEach((slot) => { entries[slot.id] = blankEntry(slot); }));
  const w: Workout = { id: uid('w'), date, programId: p.id, sessionId: session.id, sessionName: session.name, startedAt: Date.now(), finishedAt: null, entries };
  void saveWorkout(w);
  go('/workout/' + w.id);
  return w;
}

export function Today() {
  useStore();
  const [importing, setImporting] = useState(false);
  const t = today();
  const p = activeProgram();
  const open = openWorkout();
  const s = state.settings;
  const rec = scheduledSession(p, t);
  const doneToday = state.workouts.filter((w) => w.date === t && w.finishedAt);
  const ws = weekStart(t);
  const weekWorkouts = state.workouts.filter((w) => w.date >= ws && w.date <= addDays(ws, 6));
  const planned = p ? Object.keys(p.schedule).length : 0;
  const finishedThisWeek = weekWorkouts.filter((w) => w.finishedAt).length;
  const hasData = state.workouts.length > 0;
  const backupDue = hasData && (!s.lastBackupAt || Date.now() - s.lastBackupAt > 7 * 864e5);

  return (
    <div class="page">
      <div class="eyebrow">Week {isoWeek(t)}{p ? ' · ' + p.name : ''}</div>
      <h1 class="title">{fmtWeekday(t)}<span class="sub">{fmtLong(t).replace(fmtWeekday(t) + ' ', '')}{s.name ? ' · ' + s.name : ''}</span></h1>

      {!isStandalone() && isIOS() && (
        <div class="banner warn">
          <div><b>Install it:</b> tap the Share button in Safari, then <b>Add to Home Screen</b>. It then opens like an app and works offline.</div>
        </div>
      )}

      {open && (
        <div class="banner warn">
          <div><b>{open.sessionName}</b> in progress since {new Date(open.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{open.date !== t ? ' (' + fmtShort(open.date) + ')' : ''}</div>
          <button class="btn sm accent" onClick={() => go('/workout/' + open.id)}>Resume</button>
        </div>
      )}

      {backupDue && (
        <div class="banner">
          <div>{s.lastBackupAt ? 'Last backup ' + Math.floor((Date.now() - s.lastBackupAt) / 864e5) + ' days ago.' : 'No backup yet.'} Your data only lives on this phone.</div>
          <BackupButton small />
        </div>
      )}

      {!p && (
        <div class="card accent">
          <h2>No program yet</h2>
          <p>Ask Claude for your program's import code, then paste it here.</p>
          <button class="btn accent" onClick={() => setImporting(true)}>Paste a code from Claude</button>
        </div>
      )}

      {p?.note && (
        <div class="card">
          <h2>From Claude{p.noteDate ? ' · ' + fmtTiny(p.noteDate) : ''}</h2>
          {p.note.split('\n').filter(Boolean).map((line) => <p>{line}</p>)}
        </div>
      )}

      {p && (
        <>
          <div class="sec-h">Today<span class="aside">{finishedThisWeek}{planned ? '/' + planned : ''} this week</span></div>
          {doneToday.length > 0 ? (
            doneToday.map((w) => {
              const st = workoutStats(w);
              return (
                <button class="srow" style={{ borderColor: 'var(--success)', background: 'var(--success-soft)' }} onClick={() => go('/history/' + w.id)}>
                  <div>
                    <div class="srow-name">{w.sessionName} <span class="chip ok">Done</span></div>
                    <div class="srow-focus">{st.sets} sets · {fmtDuration(st.duration)}</div>
                  </div>
                  <div class="srow-meta">View ›</div>
                </button>
              );
            })
          ) : rec ? (
            <div class="card accent">
              <div class="srow-name">{rec.name}</div>
              {rec.focus && <div class="srow-focus">{rec.focus}</div>}
              <div class="row" style={{ marginTop: '12px' }}>
                <button class="btn accent" disabled={!!open} onClick={() => startWorkout(rec)}>Start {rec.name}</button>
                {rec.minutes && <span class="mono small muted">~{rec.minutes} min</span>}
              </div>
            </div>
          ) : (
            <div class="card"><p><b>Rest day.</b> Nothing scheduled. You can still start any session below.</p></div>
          )}

          <WeekStrip />

          <div class="sec-h">All sessions</div>
          {p.sessions.map((sess) => {
            const days = DAY_KEYS.filter((d) => p.schedule[d] === sess.id).map((d) => d.slice(0, 3));
            const done = weekWorkouts.some((w) => w.sessionId === sess.id && w.finishedAt);
            return (
              <button class={'srow' + (rec?.id === sess.id ? ' rec' : '')} disabled={!!open} onClick={() => startWorkout(sess)} aria-label={'Start ' + sess.name}>
                <div>
                  <div class="srow-name">{sess.name}{done && <span class="chip ok">✓ week</span>}</div>
                  {sess.focus && <div class="srow-focus">{sess.focus}</div>}
                </div>
                <div class="srow-meta">{days.join(' ')}{sess.minutes ? <><br />~{sess.minutes} min</> : null}</div>
              </button>
            );
          })}

          {p.habits.length > 0 && <Habits date={t} />}
          <WeighIn date={t} />
        </>
      )}
      {importing && <ImportSheet onClose={() => setImporting(false)} />}
    </div>
  );
}

function WeekStrip() {
  const p = activeProgram()!;
  const t = today();
  const ws = weekStart(t);
  return (
    <div class="week" aria-label="This week">
      {DAY_KEYS.map((d, i) => {
        const date = addDays(ws, i);
        const did = state.workouts.filter((w) => w.date === date && w.finishedAt);
        const sid = p.schedule[d];
        const sess = p.sessions.find((x) => x.id === sid);
        const label = did.length ? did.map((w) => w.sessionName).join(' + ') : sess ? sess.name : 'Rest';
        const cls = 'wday' + (date === t ? ' today' : '') + (did.length ? ' done' : '') + (!did.length && !sess ? ' rest' : '') + (!did.length && sess && date < t ? ' missed' : '');
        return (
          <div class={cls} aria-label={fmtWeekday(date) + ': ' + label + (did.length ? ', done' : '')}>
            <b>{d.slice(0, 3)}</b>
            <span>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

function Habits({ date }: { date: string }) {
  const p = activeProgram()!;
  const checks = state.habits[date]?.checks || {};
  const n = p.habits.filter((h) => checks[h.id]).length;
  return (
    <>
      <div class="sec-h">Daily habits<span class="aside">{n}/{p.habits.length}</span></div>
      <div class="tally" aria-hidden="true">{p.habits.map((h) => <div class={'tally-cell' + (checks[h.id] ? ' done' : '')} />)}</div>
      <div class="card" style={{ paddingTop: '4px', paddingBottom: '4px' }}>
        {p.habits.map((h) => (
          <label class={'item' + (checks[h.id] ? ' checked' : '')}>
            <input type="checkbox" class="check" checked={!!checks[h.id]} onChange={(e) => setHabit(date, h.id, (e.target as HTMLInputElement).checked)} />
            <span class="item-label">{h.label}</span>
            {h.meta && <span class="item-meta">{h.meta}</span>}
          </label>
        ))}
      </div>
    </>
  );
}

function WeighIn({ date }: { date: string }) {
  const b = state.body[date];
  const prev = Object.values(state.body).filter((x) => x.date < date && x.weightKg != null).sort((a, c) => (a.date < c.date ? 1 : -1))[0];
  const save = (field: 'weightKg' | 'waistCm', v: string) => {
    const n = num(v);
    void saveBody({ date, weightKg: b?.weightKg ?? null, waistCm: b?.waistCm ?? null, [field]: n });
  };
  return (
    <>
      <div class="sec-h">Body<span class="aside">optional · morning, before eating</span></div>
      <div class="card">
        <div class="row" style={{ flexWrap: 'nowrap' }}>
          <label class="field" style={{ flex: 1, margin: 0 }}>
            <span>Weight (kg)</span>
            <input class="input mono" inputMode="decimal" placeholder={prev?.weightKg ? fmtNum(prev.weightKg) : '72.0'} value={b?.weightKg != null ? fmtNum(b.weightKg) : ''} onChange={(e) => save('weightKg', (e.target as HTMLInputElement).value)} />
          </label>
          <label class="field" style={{ flex: 1, margin: 0 }}>
            <span>Waist (cm)</span>
            <input class="input mono" inputMode="decimal" placeholder="—" value={b?.waistCm != null ? fmtNum(b.waistCm) : ''} onChange={(e) => save('waistCm', (e.target as HTMLInputElement).value)} />
          </label>
        </div>
        <p class="small muted" style={{ marginTop: '8px' }}>Daily weight swings by 1–2 kg. Progress shows the 7-day average, which is the number that matters.</p>
      </div>
    </>
  );
}
