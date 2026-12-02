import { useState } from 'preact/hooks';
import { Sheet, toast } from './common';
import { parseImport, applyTargets, programStats, ImportError, type ParsedImport } from '../program';
import { state, saveProgram, restoreBackup, activeProgram } from '../db';
import { cacheProgramImages } from '../exercises';

/** Paste a code from Claude (program, targets update) or pick a file (program or backup). */
export function ImportSheet(props: { onClose: () => void; onDone?: () => void }) {
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  function check(t: string) {
    setErr('');
    setParsed(null);
    try {
      setParsed(parseImport(t));
    } catch (e) {
      setErr(e instanceof ImportError ? e.message : 'Could not read this code: ' + (e as Error).message);
    }
  }
  async function pickFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const t = await f.text();
    setText(t.length > 4000 ? '(file: ' + f.name + ')' : t);
    check(t);
  }
  async function pasteClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      check(t);
    } catch {
      toast('Tap in the box and use Paste instead');
    }
  }

  async function confirm() {
    if (!parsed) return;
    setBusy(true);
    try {
      if (parsed.kind === 'program') {
        const existing = state.programs.find((p) => p.id === parsed.program.id);
        const p = { ...parsed.program, importedAt: existing?.importedAt || parsed.program.importedAt };
        await saveProgram(p, true);
        toast(existing ? 'Program updated' : 'Program added');
        void cacheProgramImages(p);
      } else if (parsed.kind === 'targets') {
        const p = state.programs.find((x) => x.id === parsed.programId) || null;
        if (!p) throw new ImportError('This update is for program "' + parsed.programId + '", which is not on this phone.');
        const { program, applied } = applyTargets(p, parsed.targets, parsed.note, parsed.date);
        await saveProgram(program);
        toast(applied + ' targets updated');
      } else {
        await restoreBackup(parsed.backup);
        toast('Backup restored');
      }
      props.onDone?.();
      props.onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Import from Claude" onClose={props.onClose}>
      <p class="lead">Paste the code Claude gave you: a new program or a weekly targets update. You can also pick a backup file.</p>
      <label class="field">
        <span>Code</span>
        <textarea
          class="textarea"
          value={text}
          placeholder='{"carnet":1,"kind":"program", …}'
          autocomplete="off"
          autocorrect="off"
          spellcheck={false}
          onInput={(e) => { const t = (e.target as HTMLTextAreaElement).value; setText(t); setParsed(null); setErr(''); }}
          onPaste={(e) => { const t = e.clipboardData?.getData('text') || ''; if (t) window.setTimeout(() => check(t), 0); }}
        />
      </label>
      <div class="row">
        <button type="button" class="btn ghost sm" onClick={pasteClipboard}>Paste</button>
        <label class="btn ghost sm">
          Choose file
          <input type="file" accept=".json,application/json,text/plain" class="sr-only" onChange={pickFile} />
        </label>
        <button type="button" class="btn sm" style={{ marginLeft: 'auto' }} disabled={!text.trim()} onClick={() => check(text)}>Check</button>
      </div>
      {err && <p class="err" role="alert">{err}</p>}
      {parsed && <Preview parsed={parsed} />}
      {parsed && (
        <button type="button" class="btn accent block" style={{ marginTop: '14px' }} disabled={busy} onClick={confirm}>
          {parsed.kind === 'program'
            ? state.programs.some((p) => p.id === parsed.program.id) ? 'Replace this program' : 'Add program'
            : parsed.kind === 'targets' ? 'Apply targets' : 'Replace everything with this backup'}
        </button>
      )}
    </Sheet>
  );
}

function Preview({ parsed }: { parsed: ParsedImport }) {
  if (parsed.kind === 'program') {
    const p = parsed.program;
    const st = programStats(p);
    const existing = state.programs.find((x) => x.id === p.id);
    return (
      <div class="card accent" style={{ marginTop: '14px' }}>
        <h2>Program</h2>
        <p><b>{p.name}</b>{p.rev ? ' · ' + p.rev : ''}</p>
        <p class="small muted">
          {st.sessions} sessions · {st.exercises} exercises · {st.withTargets} with a target · {st.days} scheduled days · {p.habits.length} daily habits
        </p>
        {existing && <p class="small">Replaces your current version. Your logged workouts are kept.</p>}
        {parsed.warnings.length > 0 && <ul class="warnlist">{parsed.warnings.map((w) => <li>{w}</li>)}</ul>}
      </div>
    );
  }
  if (parsed.kind === 'targets') {
    const p = state.programs.find((x) => x.id === parsed.programId) || activeProgram();
    const n = Object.keys(parsed.targets).length;
    const known = p && p.id === parsed.programId;
    return (
      <div class="card accent" style={{ marginTop: '14px' }}>
        <h2>Targets update</h2>
        <p>{n} exercise targets for <b>{known ? p!.name : parsed.programId}</b>{parsed.date ? ' · ' + parsed.date : ''}</p>
        {parsed.note && <p class="small">“{parsed.note}”</p>}
        {!known && <p class="err">This program isn't on this phone. Import the program first.</p>}
      </div>
    );
  }
  const b = parsed.backup;
  return (
    <div class="card accent" style={{ marginTop: '14px' }}>
      <h2>Backup</h2>
      <p>From {b.exportedAt?.slice(0, 10)}: {b.workouts.length} workouts, {b.programs.length} programs, {(b.body || []).length} body entries.</p>
      <p class="small"><b>Everything currently on this phone will be replaced.</b></p>
    </div>
  );
}
