// Rest timer. Time is computed from an end timestamp, so it stays right even if iOS pauses the
// page while the phone is locked. At the end: a short beep (respects the silent switch), a green
// screen flash and, on iOS 18+, a light haptic tap where Safari allows it.

export interface TimerState {
  endsAt: number | null;   // ms timestamp
  total: number;           // seconds
  label: string;           // what's next
  finishedAt: number | null;
}

let st: TimerState = { endsAt: null, total: 0, label: '', finishedAt: null };
const listeners = new Set<() => void>();
let tick: number | null = null;
let soundOn = true;

export function setSound(on: boolean) { soundOn = on; }
export function timerState() { return st; }
export function onTimer(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach((l) => l()); }

export function remaining(now = Date.now()): number {
  return st.endsAt ? Math.max(0, (st.endsAt - now) / 1000) : 0;
}

export function startRest(seconds: number, label: string) {
  unlockAudio();
  st = { endsAt: Date.now() + seconds * 1000, total: seconds, label, finishedAt: null };
  loop();
  emit();
}
export function addTime(delta: number) {
  if (!st.endsAt) return;
  const left = remaining() + delta;
  if (left <= 0) return finish(false);
  st = { ...st, endsAt: Date.now() + left * 1000, total: Math.max(st.total + delta, left) };
  emit();
}
export function skip() {
  st = { endsAt: null, total: 0, label: '', finishedAt: null };
  stopLoop();
  emit();
}
export function dismissGo() {
  st = { ...st, finishedAt: null };
  emit();
}

function loop() {
  stopLoop();
  tick = window.setInterval(() => {
    if (st.endsAt && Date.now() >= st.endsAt) finish(true);
    else emit();
  }, 250);
}
function stopLoop() {
  if (tick !== null) { clearInterval(tick); tick = null; }
}
function finish(alert: boolean) {
  stopLoop();
  const late = st.endsAt ? Date.now() - st.endsAt : 0;
  st = { ...st, endsAt: null, finishedAt: Date.now() };
  // Only alert if we noticed the end on time (not when coming back to the app minutes later).
  if (alert && late < 3000) { beep(); haptic(); }
  emit();
  window.setTimeout(() => { if (st.finishedAt && Date.now() - st.finishedAt >= 3900) dismissGo(); }, 4000);
}

/* ---------- sound ---------- */
let ctx: AudioContext | null = null;
export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no audio */ }
}
export function beep(force = false) {
  if ((!soundOn && !force) || !ctx) return;
  try {
    const t0 = ctx.currentTime + 0.02;
    [0, 0.22, 0.44].forEach((dt, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.16);
      o.connect(g).connect(ctx!.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.18);
    });
  } catch { /* ignore */ }
}

/* ---------- haptics ---------- */
// Android: Vibration API. iOS 18+: toggling a hidden <input switch> produces a system haptic.
let hapticLabel: HTMLLabelElement | null = null;
function haptic() {
  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') { navigator.vibrate([120, 80, 120]); return; }
    if (!hapticLabel) {
      const id = 'haptic-switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      input.setAttribute('switch', '');
      input.style.display = 'none';
      hapticLabel = document.createElement('label');
      hapticLabel.htmlFor = id;
      hapticLabel.style.display = 'none';
      document.body.append(input, hapticLabel);
    }
    hapticLabel.click();
  } catch { /* ignore */ }
}
