import { useEffect, useState } from 'preact/hooks';
import { state, activeProgram, saveSettings, saveProgram, deleteProgram, makeBackup, requestPersistence } from '../db';
import { buildClaudeExport } from '../exportClaude';
import { addDays, today, fmtTiny, prescription, fmtTarget, uid } from '../logic';
import { slugify } from '../program';
import { DAY_KEYS } from '../types';
import { ImportSheet } from './ImportSheet';
import { Sheet, toast, useStore, isStandalone } from './common';
import { beep, setSound, unlockAudio } from '../timer';

declare const __APP_VERSION__: string;

export function MorePage() {
  useStore();
  const [importing, setImporting] = useState(false);
  const [viewing, setViewing] = useState(false);
  const s = state.settings;
  const p = activeProgram();
  return (
    <div class="page">
      <div class="eyebrow">Programs, sharing, backup</div>
      <h1 class="title">More</h1>

      <div class="sec-h">Program</div>
      {p ? (
        <div class="card">
          <p><b>{p.name}</b>{p.rev ? <span class="muted"> · {p.rev}</span> : null}</p>
          <p class="small muted">
            {p.sessions.length} sessions · updated {fmtTiny(p.updatedAt.slice(0, 10))} ·{' '}
            {DAY_KEYS.filter((d) => p.schedule[d]).map((d) => d.slice(0, 3) + ' ' + (p.sessions.find((x) => x.id === p.schedule[d])?.name || '')).join(', ') || 'no fixed days'}
          </p>
          <div class="row" style={{ marginTop: '10px' }}>
            <button class="btn accent sm" onClick={() => setImporting(true)}>Paste code from Claude</button>
            <button class="btn ghost sm" onClick={() => setViewing(true)}>View program</button>
          </div>
        </div>
      ) : (
        <div class="card accent">
          <p>No program yet. Ask Claude for an import code and paste it here.</p>
          <button class="btn accent" onClick={() => setImporting(true)}>Paste code from Claude</button>
        </div>
      )}
      {state.programs.length > 1 && (
        <div class="card">
          <h2>Other programs on this phone</h2>
          {state.programs.filter((x) => x.id !== p?.id).map((x) => (
            <div class="toggle">
              <span>{x.name}</span>
              <span class="row">
                <button class="btn ghost sm" onClick={() => saveSettings({ activeProgramId: x.id })}>Use</button>
                <button class="btn danger sm" onClick={() => { if (confirm('Delete "' + x.name + '"? Workouts already logged are kept.')) void deleteProgram(x.id); }}>Delete</button>
              </span>
            </div>
          ))}
        </div>
      )}

      {p && <HabitEditor />}

      <div class="sec-h">Share with Claude</div>
      <ClaudeExport />

      <div class="sec-h">Backup</div>
      <div class="card">
        <p>Your data lives only on this phone. Save a backup file to iCloud Drive or Files once a week: if the phone is lost or reset, you restore it here.</p>
        <p class="small muted">{s.lastBackupAt ? 'Last backup: ' + new Date(s.lastBackupAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No backup yet.'}</p>
        <div class="row" style={{ marginTop: '10px' }}>
          <BackupButton />
          <button class="btn ghost" onClick={() => setImporting(true)}>Restore…</button>
        </div>
      </div>

      <div class="sec-h">Settings</div>
      <Settings />

      {!isStandalone() && (
        <>
          <div class="sec-h">Install</div>
          <div class="card">
            <p>On iPhone: open this page in <b>Safari</b>, tap the <b>Share</b> button, then <b>Add to Home Screen</b>. Open it from the new icon from then on: it works offline and keeps its data.</p>
          </div>
        </>
      )}

      <StorageInfo />
      <div class="foot">
        Carnet {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''} · private, offline, no account. Nothing leaves this phone unless you copy or share it.
        <br />Exercise photos and steps: Free Exercise DB (public domain). Fonts: Oswald, Karla, JetBrains Mono (SIL Open Font License).
      </div>
      {importing && <ImportSheet onClose={() => setImporting(false)} />}
      {viewing && p && <ProgramView onClose={() => setViewing(false)} />}
    </div>
  );
}

function ClaudeExport() {
  const s = state.settings;
  const sinceLast = s.lastExportAt ? new Date(s.lastExportAt).toISOString().slice(0, 10) : null;
  const [range, setRange] = useState<'7' | '14' | '30' | 'last' | 'all'>(sinceLast ? 'last' : '7');
  const [fallback, setFallback] = useState('');
  const t = today();
  const first = state.workouts.length ? state.workouts[state.workouts.length - 1].date : t;
  const from = range === 'all' ? first : range === 'last' ? (sinceLast && sinceLast < t ? sinceLast : addDays(t, -6)) : addDays(t, -(Number(range) - 1));
  const count = state.workouts.filter((w) => w.date >= from && w.date <= t).length;

  function text() {
    return buildClaudeExport(state, activeProgram(), { from, to: t });
  }
  async function copy() {
    const md = text();
    try {
      await navigator.clipboard.writeText(md);
      await saveSettings({ lastExportAt: Date.now() });
      toast('Copied. Paste it in your Claude chat.');
      setFallback('');
    } catch {
      setFallback(md);
    }
  }
  async function share() {
    const md = text();
    try {
      await navigator.share({ title: 'Carnet export', text: md });
      await saveSettings({ lastExportAt: Date.now() });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setFallback(md);
    }
  }
  return (
    <div class="card">
      <p>Copies a summary of your workouts, habits and body numbers. Paste it to Claude: it sends back a code with your next targets.</p>
      <div class="chips" role="group" aria-label="Period">
        {sinceLast && <button aria-pressed={range === 'last'} onClick={() => setRange('last')}>Since last share</button>}
        <button aria-pressed={range === '7'} onClick={() => setRange('7')}>7 days</button>
        <button aria-pressed={range === '14'} onClick={() => setRange('14')}>14 days</button>
        <button aria-pressed={range === '30'} onClick={() => setRange('30')}>30 days</button>
        <button aria-pressed={range === 'all'} onClick={() => setRange('all')}>Everything</button>
      </div>
      <p class="small muted">{fmtTiny(from)} → {fmtTiny(t)} · {count} workout{count === 1 ? '' : 's'}</p>
      <div class="row" style={{ marginTop: '10px' }}>
        <button class="btn accent" onClick={copy}>Copy for Claude</button>
        {'share' in navigator && <button class="btn ghost" onClick={share}>Share…</button>}
      </div>
      {fallback && (
        <label class="field" style={{ marginTop: '12px' }}>
          <span>Select all and copy</span>
          <textarea class="textarea" readOnly value={fallback} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
        </label>
      )}
    </div>
  );
}

export function BackupButton({ small }: { small?: boolean }) {
  async function run() {
    const data = JSON.stringify(makeBackup());
    const name = 'carnet-backup-' + (state.settings.name ? slugify(state.settings.name) + '-' : '') + today() + '.json';
    const file = new File([data], name, { type: 'application/json' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      await saveSettings({ lastBackupAt: Date.now() });
      toast('Backup saved');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('Backup failed: ' + (e as Error).message);
    }
  }
  return <button class={'btn ' + (small ? 'sm accent' : '')} onClick={run}>{small ? 'Back up' : 'Save backup file'}</button>;
}

function HabitEditor() {
  const p = activeProgram()!;
  const [label, setLabel] = useState('');
  async function add() {
    const l = label.trim();
    if (!l) return;
    let id = slugify(l);
    if (p.habits.some((h) => h.id === id)) id = id + '-' + uid().slice(-4);
    await saveProgram({ ...p, habits: [...p.habits, { id, label: l }], updatedAt: new Date().toISOString() });
    setLabel('');
  }
  async function remove(id: string) {
    await saveProgram({ ...p, habits: p.habits.filter((h) => h.id !== id), updatedAt: new Date().toISOString() });
  }
  return (
    <>
      <div class="sec-h">Daily habits</div>
      <div class="card">
        {p.habits.length === 0 && <p class="small muted">No daily habits. Add the ones you want to tick each day.</p>}
        {p.habits.map((h) => (
          <div class="toggle">
            <span>{h.label}{h.meta ? <span class="muted small"> · {h.meta}</span> : null}</span>
            <button class="linkbtn" aria-label={'Remove ' + h.label} onClick={() => remove(h.id)}>Remove</button>
          </div>
        ))}
        <div class="row" style={{ marginTop: '10px', flexWrap: 'nowrap' }}>
          <input class="input" placeholder="e.g. Zero coke / milk tea" value={label} onInput={(e) => setLabel((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
          <button class="btn sm" onClick={add} disabled={!label.trim()}>Add</button>
        </div>
      </div>
    </>
  );
}

function Settings() {
  const s = state.settings;
  return (
    <div class="card">
      <label class="field">
        <span>Your name</span>
        <input class="input" value={s.name} onChange={(e) => saveSettings({ name: (e.target as HTMLInputElement).value.trim() })} />
      </label>
      <div class="toggle">
        <span>Beep when rest is over<br /><span class="small muted">Silent when your iPhone is on silent. The screen always flashes green.</span></span>
        <input type="checkbox" class="check" checked={s.sound} onChange={(e) => { const on = (e.target as HTMLInputElement).checked; setSound(on); void saveSettings({ sound: on }); }} />
      </div>
      <div class="toggle">
        <span>Test the beep</span>
        <button class="btn ghost sm" onClick={() => { unlockAudio(); window.setTimeout(() => beep(true), 60); }}>Play</button>
      </div>
      <div class="toggle" style={{ flexDirection: 'column', alignItems: 'stretch', paddingTop: '10px' }}>
        <span style={{ marginBottom: '8px' }}>Appearance</span>
        <div class="seg" role="group" aria-label="Appearance">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button aria-pressed={s.theme === t} onClick={() => saveSettings({ theme: t })}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

function StorageInfo() {
  const [info, setInfo] = useState('');
  useEffect(() => {
    (async () => {
      const persisted = await requestPersistence();
      let used = '';
      try {
        const e = await navigator.storage?.estimate?.();
        if (e?.usage) used = ' · ' + (e.usage / 1048576).toFixed(1) + ' MB used';
      } catch { /* ignore */ }
      setInfo((persisted ? 'Storage: protected from automatic clean-up' : 'Storage: standard (install to the Home Screen to protect it)') + used);
    })();
  }, []);
  return info ? <p class="small muted" style={{ marginTop: '18px' }}>{info}</p> : null;
}

function ProgramView({ onClose }: { onClose: () => void }) {
  const p = activeProgram()!;
  return (
    <Sheet title={p.name} onClose={onClose}>
      {p.note && <p class="small muted">From Claude: {p.note}</p>}
      {p.sessions.map((s) => (
        <>
          <div class="sec-h">{s.name}<span class="aside">{DAY_KEYS.filter((d) => p.schedule[d] === s.id).map((d) => d.slice(0, 3)).join(' ')}</span></div>
          <ul class="dlist">
            {s.blocks.flatMap((b) => b.items).map((it) => (
              <li>
                <b>{it.name}</b> <span class="mono small muted">{prescription(it)}</span>
                {it.target && <div class="small">Target: {fmtTarget(it.log, it.target)}</div>}
              </li>
            ))}
          </ul>
        </>
      ))}
    </Sheet>
  );
}
