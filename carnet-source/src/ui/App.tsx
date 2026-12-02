import { useEffect, useState } from 'preact/hooks';
import { state, saveSettings, openWorkout } from '../db';
import { ToastHost, TabBar, useRoute, useStore, go, isIOS, isStandalone } from './common';
import { Today } from './Today';
import { WorkoutPage } from './Workout';
import { HistoryPage, WorkoutDetail } from './History';
import { ProgressPage } from './Progress';
import { MorePage } from './More';
import { ImportSheet } from './ImportSheet';
import { setSound } from '../timer';

export function App() {
  useStore();
  const route = useRoute();
  const s = state.settings;

  useEffect(() => {
    const root = document.documentElement;
    if (s.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', s.theme);
    setSound(s.sound);
  }, [s.theme, s.sound]);

  // Coming back to the app with a workout open: go straight back to it.
  useEffect(() => {
    const open = openWorkout();
    if (open && (route[0] === 'today' || route[0] === '') && sessionStorage.getItem('carnet-resumed') !== open.id) {
      try { sessionStorage.setItem('carnet-resumed', open.id); } catch { /* private mode */ }
      go('/workout/' + open.id);
    }
  }, []);

  useEffect(() => { window.scrollTo(0, 0); }, [route.join('/')]);

  if (!s.onboarded) return (<><Onboarding /><ToastHost /></>);

  let page;
  let tab = route[0];
  switch (route[0]) {
    case 'workout':
      page = <WorkoutPage id={route[1]} />;
      break;
    case 'history':
      page = route[1] ? <WorkoutDetail id={route[1]} /> : <HistoryPage />;
      break;
    case 'progress':
      page = <ProgressPage />;
      break;
    case 'more':
      page = <MorePage />;
      break;
    default:
      tab = 'today';
      page = <Today />;
  }
  return (
    <>
      {page}
      {tab !== 'workout' && <TabBar current={tab} />}
      <UpdateBanner hidden={tab === 'workout'} />
      <ToastHost />
    </>
  );
}

/** A new version was downloaded in the background: offer to reload (never mid-workout). */
function UpdateBanner({ hidden }: { hidden: boolean }) {
  const [ready, setReady] = useState(!!(window as unknown as { __carnetUpdateReady?: boolean }).__carnetUpdateReady);
  useEffect(() => {
    const on = () => setReady(true);
    window.addEventListener('carnet-update', on);
    return () => window.removeEventListener('carnet-update', on);
  }, []);
  if (!ready || hidden) return null;
  return (
    <div class="toast" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
      <span>New version ready</span>
      <button class="btn sm accent" onClick={() => (window as unknown as { __carnetUpdate: () => void }).__carnetUpdate()}>Update</button>
    </div>
  );
}

function Onboarding() {
  const [name, setName] = useState('');
  const [importing, setImporting] = useState(false);
  const base = import.meta.env.BASE_URL;
  async function finish() {
    await saveSettings({ name: name.trim(), onboarded: true });
    go('/today');
  }
  return (
    <div class="page no-tabs">
      <div class="onb">
        <img class="logo" src={base + 'icon-192.png'} alt="" width={64} height={64} />
        <div class="eyebrow">Private training notebook</div>
        <h1 class="title">Carnet</h1>
        <p class="lead">Your program, your sets and your progress, stored only on this phone. Works offline, no account.</p>
        {!isStandalone() && isIOS() && (
          <div class="banner warn"><div><b>First, install it:</b> in Safari tap <b>Share</b> → <b>Add to Home Screen</b>, then open Carnet from the new icon. Data saved in Safari and in the installed app are separate.</div></div>
        )}
        <label class="field">
          <span>Your first name</span>
          <input class="input" value={name} autocomplete="given-name" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <div class="card">
          <h2>Your program</h2>
          <p>Claude gives you an import code for your program. Paste it here. You can also do it later from <b>More</b>.</p>
          <button class="btn accent" onClick={() => setImporting(true)}>{state.programs.length ? 'Program added ✓ · paste another' : 'Paste a code from Claude'}</button>
          {state.programs.length > 0 && <p class="small" style={{ marginTop: '8px' }}>Loaded: <b>{state.programs.map((p) => p.name).join(', ')}</b></p>}
        </div>
        <button class="btn block" style={{ marginTop: '8px' }} disabled={!name.trim()} onClick={finish}>{state.programs.length ? 'Start' : 'Start without a program'}</button>
        <p class="small muted" style={{ marginTop: '14px' }}>Restoring a backup? Tap “Paste a code from Claude” and choose your backup file.</p>
      </div>
      {importing && <ImportSheet onClose={() => setImporting(false)} onDone={() => { if (state.settings.onboarded) go('/today'); }} />}
    </div>
  );
}
