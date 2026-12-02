import { useEffect, useRef, useState } from 'preact/hooks';
import { state, activeProgram, saveWorkout, deleteWorkout } from '../db';
import type { Block, ExerciseLog, LogKind, SetLog, Slot, Workout } from '../types';
import {
  blockHint, blockTitle, repRange, fmtEntry, fmtNum, fmtTarget, fmtTiny, lastFor, num, prescription, restAfter, today, blankEntry, fmtClock, fmtDuration,
} from '../logic';
import { Demo, Sheet, go, toast, useStore } from './common';
import { addTime, dismissGo, onTimer, remaining, skip, startRest, timerState, unlockAudio } from '../timer';
import { libraryNow, loadLibrary, type LibExercise } from '../exercises';

type Field = 'kg' | 'reps' | 'sec' | 'km' | 'min';
interface Col { f: Field; label: string; mode: 'decimal' | 'numeric'; required?: boolean }

export function columnsFor(log: LogKind): Col[] {
  switch (log) {
    case 'load': return [{ f: 'kg', label: 'kg', mode: 'decimal' }, { f: 'reps', label: 'reps', mode: 'numeric', required: true }];
    case 'bw': return [{ f: 'kg', label: '+kg', mode: 'decimal' }, { f: 'reps', label: 'reps', mode: 'numeric', required: true }];
    case 'height': return [{ f: 'kg', label: 'box cm', mode: 'decimal' }, { f: 'reps', label: 'reps', mode: 'numeric', required: true }];
    case 'reps': return [{ f: 'reps', label: 'reps', mode: 'numeric', required: true }];
    case 'time': return [{ f: 'sec', label: 'seconds', mode: 'numeric', required: true }];
    case 'cardio': return [{ f: 'km', label: 'km', mode: 'decimal' }, { f: 'min', label: 'minutes', mode: 'decimal' }];
    case 'check': return [{ f: 'min', label: 'minutes', mode: 'decimal' }];
  }
}

/** What to show greyed-out in an empty cell: the target, else what you did last time. */
function placeholder(slot: Slot, entry: ExerciseLog, last: ExerciseLog | null, i: number, f: Field): number | null {
  const t = slot.target;
  const prev = entry.sets[i - 1];
  const ls = last ? (last.sets.filter((s) => s.done)[i] || last.sets.filter((s) => s.done).slice(-1)[0]) : undefined;
  switch (f) {
    case 'kg':
      if (prev?.kg != null) return prev.kg;
      if (t?.kg != null) return t.kg;
      return ls?.kg ?? null;
    case 'reps':
      if (t?.reps?.length) return t.reps[Math.min(i, t.reps.length - 1)];
      return ls?.reps ?? prev?.reps ?? null;
    case 'sec':
      return t?.sec ?? ls?.sec ?? slot.sec ?? null;
    case 'km':
      return t?.km ?? ls?.km ?? slot.km ?? null;
    case 'min':
      return t?.min ?? ls?.min ?? slot.min ?? null;
  }
}

export function WorkoutPage({ id }: { id: string }) {
  useStore();
  const w = state.workouts.find((x) => x.id === id);
  const [detail, setDetail] = useState<Slot | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useWakeLock(!!w && !w.finishedAt);

  if (!w) {
    return (
      <div class="page no-tabs">
        <p class="empty">This workout doesn't exist anymore.</p>
        <button class="btn block" onClick={() => go('/today')}>Back to Today</button>
      </div>
    );
  }
  const p = state.programs.find((x) => x.id === w.programId) || activeProgram();
  const session = p?.sessions.find((s) => s.id === w.sessionId);
  const blocks: Block[] = session ? session.blocks : fallbackBlocks(w);
  const editing = !!w.finishedAt;
  const others = state.workouts;

  function mutate(fn: (x: Workout) => void) {
    const next: Workout = JSON.parse(JSON.stringify(w));
    fn(next);
    void saveWorkout(next);
  }
  function entryOf(x: Workout, slot: Slot): ExerciseLog {
    if (!x.entries[slot.id]) x.entries[slot.id] = blankEntry(slot);
    const e = x.entries[slot.id];
    if (!editing) e.target = slot.target; // keep the target that was shown at the time
    return e;
  }

  function nextLabel(bi: number, ii: number, si: number): string {
    const b = blocks[bi];
    const rest = restAfter(b, ii, si);
    if (!rest) {
      for (let k = ii + 1; k < b.items.length; k++) if (b.items[k].sets > si) return tagFor(b, k) + b.items[k].name + ' · set ' + (si + 1);
    }
    const first = b.items.findIndex((it) => it.sets > si + 1);
    if (first >= 0) return tagFor(b, first) + b.items[first].name + ' · set ' + (si + 2);
    const nb = blocks[bi + 1];
    return nb ? nb.items[0].name + ' · set 1' : 'Last set done. Finish when ready.';
  }

  function tickSet(bi: number, ii: number, slot: Slot, si: number) {
    unlockAudio();
    const e0 = w!.entries[slot.id] || blankEntry(slot);
    const wasDone = !!e0.sets[si]?.done;
    const last = lastFor(others, slot.id, w!.id, w!.date)?.e || null;
    const flag = { missing: '' };
    mutate((x) => {
      const e = entryOf(x, slot);
      while (e.sets.length <= si) e.sets.push({ done: false });
      const s = e.sets[si];
      if (wasDone) { s.done = false; return; }
      for (const c of columnsFor(slot.log)) {
        if (s[c.f] == null) {
          const ph = placeholder(slot, e, last, si, c.f);
          if (ph != null) s[c.f] = ph;
        }
        if (c.required && s[c.f] == null) flag.missing = c.label;
      }
      if (flag.missing) return;
      s.done = true;
      // carry the load forward to the next empty sets
      if (s.kg != null) for (let k = si + 1; k < e.sets.length; k++) if (!e.sets[k].done && e.sets[k].kg == null) e.sets[k].kg = s.kg;
    });
    if (flag.missing) { toast('Enter the ' + flag.missing + ' first'); return; }
    if (!wasDone && !editing) {
      const b = blocks[bi];
      if (restAfter(b, ii, si)) startRest(b.rest, nextLabel(bi, ii, si));
    }
  }

  function setField(slot: Slot, si: number, f: Field, v: number | null) {
    mutate((x) => {
      const e = entryOf(x, slot);
      while (e.sets.length <= si) e.sets.push({ done: false });
      e.sets[si][f] = v;
      if (f === 'kg' && v != null) for (let k = si + 1; k < e.sets.length; k++) if (!e.sets[k].done && e.sets[k].kg == null) e.sets[k].kg = v;
    });
  }
  function addSet(slot: Slot) { mutate((x) => { entryOf(x, slot).sets.push({ done: false }); }); }
  function removeSet(slot: Slot) { mutate((x) => { const e = entryOf(x, slot); if (e.sets.length > 1) e.sets.pop(); }); }

  async function finish() {
    const done = Object.values(w!.entries).reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    if (!done && !editing) {
      if (confirm('No set ticked yet. Discard this workout?')) { await deleteWorkout(w!.id); skip(); go('/today'); }
      return;
    }
    skip();
    if (!editing) mutate((x) => { x.finishedAt = Date.now(); });
    go('/history/' + w!.id);
    if (!editing) toast('Workout saved');
  }
  async function discard() {
    if (!confirm(editing ? 'Delete this workout from your history?' : 'Discard this workout? Nothing will be saved.')) return;
    await deleteWorkout(w!.id);
    skip();
    go(editing ? '/history' : '/today');
  }

  const elapsed = (w.finishedAt || now) - w.startedAt;
  let n = 0;
  return (
    <>
      <div class="wbar">
        <div class="wbar-in">
          <button class="backbtn" onClick={() => go(editing ? '/history/' + w.id : '/today')}>‹ {editing ? 'Back' : 'Today'}</button>
          <div class="clock">
            {editing ? 'Editing' : fmtDuration(elapsed)}
            <small>{w.sessionName}</small>
          </div>
          <button class="btn sm accent" onClick={finish}>{editing ? 'Done' : 'Finish'}</button>
        </div>
      </div>
      <TimerSpacer>
        <div class="eyebrow">{session?.minutes ? '~' + session.minutes + ' min with warm-up' : 'Session'}</div>
        <h1 class="title">{w.sessionName}</h1>
        {session?.focus && <p class="lead">{session.focus}</p>}
        <label class="field" style={{ maxWidth: '220px' }}>
          <span>Date</span>
          <input type="date" class="input mono" value={w.date} max={today()} onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v) mutate((x) => { x.date = v; }); }} />
        </label>

        {session?.warmup && session.warmup.length > 0 && (
          <section class="card">
            <h2>Warm-up</h2>
            <table class="warm"><tbody>{session.warmup.map(([d, t]) => <tr><td>{d}</td><td>{t}</td></tr>)}</tbody></table>
          </section>
        )}

        {blocks.map((b, bi) => {
          if (b.kind !== 'explosive') n++;
          return (
            <div class="blk">
              <div class="blk-h">{blockTitle(b, n)}<span class="hint">{blockHint(b)}</span></div>
              {b.items.map((slot, ii) => (
                <ExerciseCard
                  key={slot.id}
                  slot={slot}
                  tag={b.items.length > 1 ? tagFor(b, ii).trim() : ''}
                  entry={w.entries[slot.id] || blankEntry(slot)}
                  last={lastFor(others, slot.id, w.id, w.date)}
                  editing={editing}
                  onTick={(si) => tickSet(bi, ii, slot, si)}
                  onField={(si, f, v) => setField(slot, si, f, v)}
                  onAdd={() => addSet(slot)}
                  onRemove={() => removeSet(slot)}
                  onInfo={() => setDetail(slot)}
                />
              ))}
            </div>
          );
        })}

        <label class="field">
          <span>Session note</span>
          <textarea class="textarea" style={{ minHeight: '80px', fontFamily: 'var(--font-body)', fontSize: '16px' }} placeholder="How it felt, knee, equipment used…"
            value={w.note || ''} onChange={(e) => { const v = (e.target as HTMLTextAreaElement).value; mutate((x) => { x.note = v; }); }} />
        </label>
        <button class="btn accent block" onClick={finish}>{editing ? 'Done' : 'Finish workout'}</button>
        <div class="row" style={{ justifyContent: 'center', marginTop: '10px' }}>
          <button class="linkbtn" onClick={discard}>{editing ? 'Delete this workout' : 'Discard workout'}</button>
        </div>
      </TimerSpacer>
      {!editing && <RestTimer />}
      {detail && <ExerciseSheet slot={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function firstTimeHint(slot: Slot): string {
  const r = slot.reps ? repRange(slot) : '';
  switch (slot.log) {
    case 'load': return 'First time: pick a load you can do for ' + (r || 'the prescribed') + ' reps with clean form.';
    case 'bw': return 'Bodyweight first' + (r ? ', aim for ' + r + ' reps' : '') + '. Add weight later when Claude says so.';
    case 'height': return 'Start with a low box and log its height in cm.';
    case 'reps': return 'Full speed on every rep. Stop when speed drops.';
    default: return '';
  }
}

function tagFor(b: Block, i: number) {
  if (b.items.length < 2) return '';
  return 'A' + (i + 1) + ' ';
}

/** Page wrapper that leaves room for the rest timer when it's visible. */
function TimerSpacer({ children }: { children: preact.ComponentChildren }) {
  const [on, setOn] = useState(!!timerState().endsAt);
  useEffect(() => onTimer(() => setOn(!!timerState().endsAt || !!timerState().finishedAt)) as () => void, []);
  return <div class={'page no-tabs' + (on ? ' has-timer' : '')} style={{ paddingTop: '14px' }}>{children}</div>;
}

function ExerciseCard(props: {
  slot: Slot; tag: string; entry: ExerciseLog; last: { date: string; e: ExerciseLog } | null; editing: boolean;
  onTick: (i: number) => void; onField: (i: number, f: Field, v: number | null) => void; onAdd: () => void; onRemove: () => void; onInfo: () => void;
}) {
  const { slot, entry, last } = props;
  const cols = columnsFor(slot.log);
  const target = props.editing ? entry.target : slot.target;
  const allDone = entry.sets.length > 0 && entry.sets.every((s) => s.done);
  const lastText = last ? fmtEntry(last.e) : '';
  return (
    <div class={'ex' + (allDone ? ' complete' : '')}>
      <div class="ex-head">
        <Demo ex={slot.ex} name={slot.name} onOpen={props.onInfo} />
        <div class="ex-main">
          <div class="ex-name">{props.tag && <span class="tag">{props.tag}</span>}{slot.name}</div>
          <div class="ex-presc">{prescription(slot)}</div>
          {target && <div class="ex-line target"><b>Target:</b> {fmtTarget(slot.log, target)}</div>}
          {last && <div class="ex-line"><b>Last ({fmtTiny(last.date)}):</b> {lastText}</div>}
          {!target && !last && firstTimeHint(slot) && <div class="ex-line">{firstTimeHint(slot)}</div>}
        </div>
      </div>
      <div class="sets">
        <div class={'sets-h' + (cols.length === 1 ? ' one' : '')}>
          <span style={{ textAlign: 'center' }}>set</span>
          {cols.map((c) => <span style={{ textAlign: 'center' }}>{c.label}</span>)}
          <span />
        </div>
        {entry.sets.map((s, i) => (
          <div class={'setrow' + (cols.length === 1 ? ' one' : '') + (s.done ? ' done' : '')}>
            <span class="n">{i + 1}</span>
            {cols.map((c) => (
              <NumCell
                value={s[c.f] ?? null}
                placeholder={placeholder(slot, entry, last?.e || null, i, c.f)}
                mode={c.mode}
                label={c.label + ', set ' + (i + 1) + ', ' + slot.name}
                onCommit={(v) => props.onField(i, c.f, v)}
              />
            ))}
            <button type="button" class="tick" aria-pressed={s.done} aria-label={(s.done ? 'Undo set ' : 'Done set ') + (i + 1)} onClick={() => props.onTick(i)}>✓</button>
          </div>
        ))}
        <div class="setctl">
          {entry.sets.length > 1 && <button type="button" onClick={props.onRemove}>− set</button>}
          <button type="button" onClick={props.onAdd}>+ set</button>
        </div>
      </div>
    </div>
  );
}

/** Number input that keeps what you type ("42," "42.") and saves the parsed number. */
function NumCell(props: { value: number | null; placeholder: number | null; mode: 'decimal' | 'numeric'; label: string; onCommit: (v: number | null) => void }) {
  const [text, setText] = useState(props.value != null ? fmtNum(props.value, 2) : '');
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(props.value != null ? fmtNum(props.value, 2) : '');
  }, [props.value]);
  return (
    <input
      class="cell"
      inputMode={props.mode}
      enterKeyHint="next"
      autocomplete="off"
      aria-label={props.label}
      value={text}
      placeholder={props.placeholder != null ? fmtNum(props.placeholder, 2) : ''}
      onFocus={(e) => { focused.current = true; (e.target as HTMLInputElement).select(); }}
      onBlur={() => { focused.current = false; props.onCommit(num(text)); }}
      onInput={(e) => setText((e.target as HTMLInputElement).value)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

export function RestTimer() {
  const [, force] = useState(0);
  useEffect(() => onTimer(() => force((x) => x + 1)) as () => void, []);
  const st = timerState();
  const [flash, setFlash] = useState(0);
  const prevFinished = useRef<number | null>(null);
  useEffect(() => {
    if (st.finishedAt && st.finishedAt !== prevFinished.current) {
      prevFinished.current = st.finishedAt;
      if (Date.now() - st.finishedAt < 3000) {
        const id = st.finishedAt;
        setFlash(id);
        window.setTimeout(() => setFlash((f) => (f === id ? 0 : f)), 1500);
      }
    }
  });
  if (!st.endsAt && !st.finishedAt) return flash ? <div class="flash" key={flash} onAnimationEnd={() => setFlash(0)} /> : null;
  if (st.finishedAt) {
    return (
      <>
        {flash ? <div class="flash" key={flash} onAnimationEnd={() => setFlash(0)} /> : null}
        <div class="timer go" role="status" aria-live="assertive">
          <div class="timer-in">
            <div class="timer-top">
              <div class="big">GO</div>
              <div class="next"><b>Next</b>{st.label}</div>
              <button class="btn sm ghost" style={{ color: 'inherit', borderColor: 'rgba(255,255,255,.5)' }} onClick={dismissGo}>OK</button>
            </div>
          </div>
        </div>
      </>
    );
  }
  const left = remaining();
  const pct = st.total ? Math.max(0, Math.min(100, (left / st.total) * 100)) : 0;
  return (
    <div class="timer" role="timer" aria-label="Rest timer">
      <div class="timer-in">
        <div class="timer-top">
          <div class="big">{fmtClock(left)}</div>
          <div class="next"><b>Rest · next</b>{st.label}</div>
        </div>
        <div class="bar"><i style={{ width: pct + '%' }} /></div>
        <div class="ctl">
          <button type="button" onClick={() => addTime(-15)}>−15 s</button>
          <button type="button" onClick={() => addTime(15)}>+15 s</button>
          <button type="button" onClick={skip}>Skip</button>
        </div>
      </div>
    </div>
  );
}

export function ExerciseSheet({ slot, onClose }: { slot: Slot; onClose: () => void }) {
  const [lib, setLib] = useState(libraryNow());
  useEffect(() => { if (!lib) loadLibrary().then(setLib); }, []);
  const info: LibExercise | undefined = slot.ex && lib ? lib[slot.ex] : undefined;
  return (
    <Sheet title={slot.name} onClose={onClose}>
      <div class="ex-presc" style={{ marginBottom: '10px' }}>{prescription(slot)}{slot.inc ? ' · steps of ' + slot.inc + ' kg' : ''}</div>
      <Demo ex={slot.ex} name={slot.name} large />
      {slot.target && <p style={{ marginTop: '12px' }}><b>Target from Claude:</b> {fmtTarget(slot.log, slot.target)}</p>}
      {slot.cue && <div class="card accent" style={{ marginTop: '12px' }}><h2>Coach cue</h2><p>{slot.cue}</p></div>}
      {slot.demoNote && <p class="small muted" style={{ marginTop: '8px' }}>About the photos: {slot.demoNote}</p>}
      {info?.i && info.i.length > 0 && (
        <>
          <div class="sec-h">How to{info.n !== slot.name ? <span class="aside">{info.n}</span> : null}</div>
          <ol class="steps">{info.i.map((s) => <li>{s}</li>)}</ol>
        </>
      )}
      {info && (
        <dl class="kv">
          {info.m?.length ? <><dt>Main muscles</dt><dd>{info.m.join(', ')}</dd></> : null}
          {info.s?.length ? <><dt>Also works</dt><dd>{info.s.join(', ')}</dd></> : null}
          {info.eq ? <><dt>Equipment</dt><dd>{info.eq}</dd></> : null}
        </dl>
      )}
      {!slot.ex && <p class="small muted">No demo for this exercise.</p>}
      {slot.ex && lib && !info && <p class="small muted">Steps unavailable offline for this exercise.</p>}
      <p class="small muted" style={{ marginTop: '16px' }}>Photos and steps: Free Exercise DB, public domain.</p>
    </Sheet>
  );
}

function fallbackBlocks(w: Workout): Block[] {
  return Object.values(w.entries).map((e) => ({
    kind: 'single' as const,
    rest: 90,
    items: [{ id: e.slotId, name: e.name, log: e.log, ex: e.ex, side: e.side, sets: e.sets.length, target: e.target }],
  }));
}

function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const req = async () => {
      try { lock = await navigator.wakeLock.request('screen'); } catch { /* denied or unsupported */ }
    };
    const onVis = () => { if (alive && document.visibilityState === 'visible') void req(); };
    void req();
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => {}); };
  }, [active]);
}

export type { SetLog };
