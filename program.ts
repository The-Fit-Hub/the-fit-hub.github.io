// Turns the text pasted from Claude (or a file) into a validated program, a targets update or a backup.
import type { BackupFile, Block, BlockKind, DayKey, Habit, LogKind, Program, Session, Slot, Target } from './types';
import { DAY_KEYS, LOG_KINDS } from './types';

export type ParsedImport =
  | { kind: 'program'; program: Program; warnings: string[] }
  | { kind: 'targets'; programId: string; note?: string; date?: string; targets: Record<string, Target>; warnings: string[] }
  | { kind: 'backup'; backup: BackupFile; warnings: string[] };

export class ImportError extends Error {}

const BLOCK_KINDS: BlockKind[] = ['single', 'superset', 'chain', 'explosive', 'circuit'];
const DAY_ALIASES: Record<string, DayKey> = {
  mon: 'mon', monday: 'mon', tue: 'tue', tuesday: 'tue', wed: 'wed', wednesday: 'wed', thu: 'thu', thursday: 'thu',
  fri: 'fri', friday: 'fri', sat: 'sat', saturday: 'sat', sun: 'sun', sunday: 'sun',
};

/** Pull the JSON object out of whatever was pasted (code fences, text around it, smart quotes). */
export function extractJson(text: string): unknown {
  let t = (text || '').trim();
  if (!t) throw new ImportError('Nothing to import: paste the code Claude gave you.');
  t = t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) throw new ImportError('This doesn\'t look like an import code (no { … } found).');
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch (e) {
    throw new ImportError('The code is incomplete or was cut while copying. Copy the whole block again. (' + (e as Error).message + ')');
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());
const posNum = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
}

export function normalizeTarget(v: unknown): Target | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v.trim() ? { text: v.trim() } : undefined;
  if (!isObj(v)) return undefined;
  const t: Target = {};
  if (v.kg !== undefined && v.kg !== null) { const k = posNum(v.kg); if (k !== undefined) t.kg = k; }
  if (Array.isArray(v.reps)) {
    const r = v.reps.map((x) => Math.round(Number(x))).filter((x) => Number.isFinite(x) && x >= 0);
    if (r.length) t.reps = r;
  } else if (v.reps !== undefined) {
    const r = posNum(v.reps); if (r !== undefined) t.reps = [Math.round(r)];
  }
  for (const k of ['sec', 'km', 'min'] as const) { const n = posNum(v[k]); if (n !== undefined && n > 0) t[k] = n; }
  if (str(v.text)) t.text = str(v.text);
  return Object.keys(t).length ? t : undefined;
}

function normalizeSlot(v: unknown, where: string, seen: Set<string>, sessionId: string, warnings: string[]): Slot {
  if (!isObj(v)) throw new ImportError(where + ' is not an exercise.');
  const name = str(v.name);
  if (!name) throw new ImportError(where + ' has no name.');
  const log = (str(v.log) || 'load') as LogKind;
  if (!LOG_KINDS.includes(log)) throw new ImportError(where + ' (' + name + '): unknown log type "' + log + '". Use one of ' + LOG_KINDS.join(', ') + '.');
  let id = str(v.id) || sessionId + '-' + slugify(name);
  if (seen.has(id)) {
    let n = 2;
    while (seen.has(id + '-' + n)) n++;
    warnings.push('Duplicate exercise id "' + id + '" renamed to "' + id + '-' + n + '".');
    id = id + '-' + n;
  }
  seen.add(id);
  const sets = Math.max(1, Math.min(20, Math.round(posNum(v.sets) ?? (log === 'cardio' || log === 'check' ? 1 : 3))));
  const slot: Slot = { id, name, log, sets };
  if (Array.isArray(v.reps) && v.reps.length) {
    const lo = Math.round(Number(v.reps[0]));
    const hi = Math.round(Number(v.reps[v.reps.length - 1]));
    if (Number.isFinite(lo) && Number.isFinite(hi)) slot.reps = [Math.min(lo, hi), Math.max(lo, hi)];
  } else if (posNum(v.reps) !== undefined) {
    const r = Math.round(posNum(v.reps)!);
    slot.reps = [r, r];
  }
  for (const k of ['sec', 'km', 'min', 'inc'] as const) { const n = posNum(v[k]); if (n !== undefined && n > 0) slot[k] = n; }
  for (const k of ['ex', 'side', 'cue', 'demoNote'] as const) { const s = str(v[k]); if (s) slot[k] = s; }
  const t = normalizeTarget(v.target);
  if (t) slot.target = t;
  return slot;
}

function normalizeBlock(v: unknown, where: string, seen: Set<string>, sessionId: string, warnings: string[]): Block {
  // Allow a bare exercise where a block is expected.
  if (isObj(v) && !Array.isArray(v.items) && v.name) {
    v = { kind: 'single', rest: v.rest ?? 90, items: [v] };
  }
  if (!isObj(v) || !Array.isArray(v.items) || !v.items.length) throw new ImportError(where + ' has no exercises.');
  let kind = (str(v.kind) || (v.items.length > 1 ? 'superset' : 'single')) as BlockKind;
  if (!BLOCK_KINDS.includes(kind)) {
    warnings.push(where + ': unknown block kind "' + kind + '", treated as ' + (v.items.length > 1 ? 'superset' : 'single') + '.');
    kind = v.items.length > 1 ? 'superset' : 'single';
  }
  const rest = Math.round(posNum(v.rest) ?? 90);
  const block: Block = {
    kind,
    rest,
    items: v.items.map((it, i) => normalizeSlot(it, where + ', exercise ' + (i + 1), seen, sessionId, warnings)),
  };
  const rm = posNum(v.restMax);
  if (rm && rm > rest) block.restMax = Math.round(rm);
  if (str(v.label)) block.label = str(v.label);
  return block;
}

function normalizeSession(v: unknown, i: number, seen: Set<string>, ids: Set<string>, warnings: string[]): Session {
  if (!isObj(v)) throw new ImportError('Session ' + (i + 1) + ' is not valid.');
  const name = str(v.name) || 'Session ' + (i + 1);
  let id = str(v.id) || slugify(name);
  while (ids.has(id)) id = id + '-2';
  ids.add(id);
  if (!Array.isArray(v.blocks) || !v.blocks.length) throw new ImportError('Session "' + name + '" has no exercises.');
  const s: Session = {
    id,
    name,
    blocks: v.blocks.map((b, j) => normalizeBlock(b, 'Session "' + name + '", block ' + (j + 1), seen, id, warnings)),
  };
  if (str(v.focus)) s.focus = str(v.focus);
  const m = posNum(v.minutes);
  if (m) s.minutes = Math.round(m);
  if (Array.isArray(v.warmup)) {
    s.warmup = v.warmup
      .map((w): [string, string] | null => {
        if (Array.isArray(w)) return [str(w[0]), str(w[1])];
        if (typeof w === 'string') return ['', w.trim()];
        if (isObj(w)) return [str(w.time ?? w.duration), str(w.text ?? w.what)];
        return null;
      })
      .filter((w): w is [string, string] => !!w && !!(w[0] || w[1]));
  }
  return s;
}

export function normalizeProgram(raw: unknown, now = new Date()): { program: Program; warnings: string[] } {
  if (!isObj(raw)) throw new ImportError('The program is empty.');
  const warnings: string[] = [];
  const name = str(raw.name) || 'My program';
  const id = str(raw.id) || slugify(name);
  if (!Array.isArray(raw.sessions) || !raw.sessions.length) throw new ImportError('The program has no sessions.');
  const seen = new Set<string>();
  const ids = new Set<string>();
  const sessions = raw.sessions.map((s, i) => normalizeSession(s, i, seen, ids, warnings));
  const schedule: Program['schedule'] = {};
  if (isObj(raw.schedule)) {
    for (const [k, v] of Object.entries(raw.schedule)) {
      const day = DAY_ALIASES[k.toLowerCase()];
      const sid = str(v);
      if (!day) { warnings.push('Unknown day "' + k + '" in the schedule was ignored.'); continue; }
      if (!sid || sid === 'rest') continue;
      const match = sessions.find((s) => s.id === sid) || sessions.find((s) => s.name.toLowerCase() === sid.toLowerCase());
      if (!match) { warnings.push('Schedule: "' + sid + '" on ' + day + ' is not a session of this program.'); continue; }
      schedule[day] = match.id;
    }
  }
  const habits: Habit[] = [];
  if (Array.isArray(raw.habits)) {
    const hs = new Set<string>();
    raw.habits.forEach((h) => {
      const label = typeof h === 'string' ? h.trim() : isObj(h) ? str(h.label) : '';
      if (!label) return;
      let hid = isObj(h) && str(h.id) ? str(h.id) : slugify(label);
      while (hs.has(hid)) hid += '-2';
      hs.add(hid);
      const habit: Habit = { id: hid, label };
      if (isObj(h) && str(h.meta)) habit.meta = str(h.meta);
      habits.push(habit);
    });
  }
  const iso = now.toISOString();
  const program: Program = { id, name, schedule, habits, sessions, importedAt: iso, updatedAt: iso };
  for (const k of ['rev', 'owner', 'note', 'noteDate'] as const) { const s = str(raw[k]); if (s) program[k] = s; }
  return { program, warnings };
}

export function parseImport(text: string): ParsedImport {
  const data = extractJson(text);
  if (!isObj(data)) throw new ImportError('This code is not an object.');
  const kind = str(data.kind) || (data.sessions ? 'program' : data.targets ? 'targets' : data.workouts ? 'backup' : '');
  if (kind === 'program') {
    const raw = isObj(data.program) ? data.program : data;
    const { program, warnings } = normalizeProgram(raw);
    return { kind: 'program', program, warnings };
  }
  if (kind === 'targets') {
    const programId = str(data.program ?? data.programId);
    if (!programId) throw new ImportError('This update doesn\'t say which program it is for.');
    if (!isObj(data.targets)) throw new ImportError('This update has no targets.');
    const targets: Record<string, Target> = {};
    for (const [k, v] of Object.entries(data.targets)) {
      const t = normalizeTarget(v);
      if (t) targets[k] = t;
    }
    return { kind: 'targets', programId, note: str(data.note) || undefined, date: str(data.date) || undefined, targets, warnings: [] };
  }
  if (kind === 'backup') {
    const b = data as unknown as BackupFile;
    if (!Array.isArray(b.workouts) || !Array.isArray(b.programs)) throw new ImportError('This backup file is damaged.');
    return { kind: 'backup', backup: b, warnings: [] };
  }
  throw new ImportError('Unknown code type. Expected a program, a targets update or a backup.');
}

/** Apply a targets update to a program. Returns the updated program and the ids it didn't know. */
export function applyTargets(p: Program, targets: Record<string, Target>, note?: string, date?: string, now = new Date()): { program: Program; applied: number; unknown: string[] } {
  const next: Program = JSON.parse(JSON.stringify(p));
  let applied = 0;
  const known = new Set<string>();
  for (const s of next.sessions) for (const b of s.blocks) for (const it of b.items) {
    known.add(it.id);
    if (targets[it.id]) { it.target = targets[it.id]; applied++; }
  }
  if (note !== undefined) { next.note = note; next.noteDate = date || now.toISOString().slice(0, 10); }
  next.updatedAt = now.toISOString();
  return { program: next, applied, unknown: Object.keys(targets).filter((k) => !known.has(k)) };
}

export function programStats(p: Program) {
  const exercises = p.sessions.reduce((n, s) => n + s.blocks.reduce((m, b) => m + b.items.length, 0), 0);
  const withTargets = p.sessions.reduce((n, s) => n + s.blocks.reduce((m, b) => m + b.items.filter((i) => i.target).length, 0), 0);
  return { sessions: p.sessions.length, exercises, withTargets, days: Object.keys(p.schedule).length };
}

export { DAY_KEYS };
