import { useEffect, useState, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { subscribe, getVersion } from '../db';
import { imageUrl, libraryNow, loadLibrary } from '../exercises';

/** Re-render whenever stored data changes. */
export function useStore(): number {
  const [v, setV] = useState(getVersion());
  useEffect(() => {
    const off = subscribe(() => setV(getVersion()));
    return () => { off(); };
  }, []);
  return v;
}

/* ---------- navigation ---------- */
export function go(path: string) {
  if (location.hash !== '#' + path) location.hash = path;
}
export function useRoute(): string[] {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'today').split('/');
  const [r, setR] = useState(read());
  useEffect(() => {
    const on = () => setR(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

/* ---------- toast ---------- */
let toastSet: ((t: string | null) => void) | null = null;
let toastTimer: number | undefined;
export function toast(text: string, ms = 2800) {
  toastSet?.(text);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastSet?.(null), ms);
}
export function ToastHost() {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => { toastSet = setT; return () => { toastSet = null; }; }, []);
  return t ? <div class="toast" role="status" aria-live="polite">{t}</div> : null;
}

/* ---------- bottom sheet ---------- */
export function Sheet(props: { title?: string; onClose: () => void; children: ComponentChildren; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') props.onClose(); };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, []);
  return (
    <div class="scrim" onClick={(e) => { if (e.target === e.currentTarget) props.onClose(); }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={props.label || props.title} tabIndex={-1} ref={ref}>
        <button type="button" class="sheet-x" aria-label="Close" onClick={props.onClose}>×</button>
        {props.title && <h3>{props.title}</h3>}
        {props.children}
      </div>
    </div>
  );
}

/* ---------- exercise demo (start/end photos played as a loop) ---------- */
export function Demo(props: { ex?: string; name: string; large?: boolean; onOpen?: () => void }) {
  const [lib, setLib] = useState(libraryNow());
  const [broken, setBroken] = useState(false);
  useEffect(() => { if (!lib) loadLibrary().then(setLib); }, []);
  const info = props.ex && lib ? lib[props.ex] : undefined;
  const has = !!props.ex && !broken && (!lib || (info && info.img >= 1));
  const cls = 'demo' + (props.large ? ' lg' : '') + (has ? '' : ' none');
  const inner = has ? (
    <>
      <img src={imageUrl(props.ex!, 0)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      {(!info || info.img > 1) && <img class="f1" src={imageUrl(props.ex!, 1)} alt="" loading="lazy" decoding="async" />}
      {!props.large && props.onOpen && <span class="more" aria-hidden="true">i</span>}
    </>
  ) : (
    <span aria-hidden="true">{initials(props.name)}</span>
  );
  if (props.large || !props.onOpen) return <div class={cls} role="img" aria-label={'Demo: ' + props.name}>{inner}</div>;
  return (
    <button type="button" class={cls} onClick={props.onOpen} aria-label={'How to do ' + props.name}>
      {inner}
    </button>
  );
}
function initials(s: string) {
  return s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
}

/* ---------- icons ---------- */
const P = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
export const Icon = {
  today: () => (<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" {...P} /><path d="M8 3v4M16 3v4M3.5 10h17" {...P} /><path d="M8.5 14.5l2.2 2.2 4.6-4.6" {...P} /></svg>),
  history: () => (<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" {...P} /></svg>),
  progress: () => (<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16" {...P} /><path d="M7.5 15l4-4.5 3 3L20 7.5" {...P} /></svg>),
  more: () => (<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" {...P} /><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" {...P} /></svg>),
};

export function TabBar(props: { current: string }) {
  const tabs: [string, string, () => preact.JSX.Element][] = [
    ['today', 'Today', Icon.today],
    ['history', 'History', Icon.history],
    ['progress', 'Progress', Icon.progress],
    ['more', 'More', Icon.more],
  ];
  return (
    <nav class="tabbar" aria-label="Main">
      <div class="tabbar-in">
        {tabs.map(([id, label, I]) => (
          <a href={'#/' + id} aria-current={props.current === id ? 'page' : undefined}>
            <I />
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

export function isStandalone(): boolean {
  return (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}
export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
