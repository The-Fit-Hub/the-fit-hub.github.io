// Public-domain exercise library (Free Exercise DB): names, steps and start/end photos.
import type { Program } from './types';
import { allSlots } from './logic';

export interface LibExercise {
  n: string;
  c?: string;
  eq?: string;
  m?: string[];
  s?: string[];
  i?: string[];
  img: number;
}

const BASE = import.meta.env.BASE_URL;
let lib: Record<string, LibExercise> | null = null;
let loading: Promise<Record<string, LibExercise>> | null = null;

export function loadLibrary(): Promise<Record<string, LibExercise>> {
  if (lib) return Promise.resolve(lib);
  if (!loading) {
    loading = fetch(BASE + 'exercises.json')
      .then((r) => (r.ok ? r.json() : {}))
      .then((j) => (lib = j as Record<string, LibExercise>))
      .catch(() => (lib = {}));
  }
  return loading;
}
export function libraryNow(): Record<string, LibExercise> | null {
  return lib;
}

export function imageUrl(ex: string, frame: 0 | 1): string {
  return BASE + 'ex/' + encodeURIComponent(ex) + '/' + frame + '.jpg';
}

/**
 * Warm the offline cache with the demo photos of a program, so they show in the gym without signal.
 * The service worker serves /ex/* cache-first from the same cache name.
 */
export async function cacheProgramImages(p: Program): Promise<number> {
  if (!('caches' in window)) return 0;
  const ids = [...new Set(allSlots(p).map((s) => s.ex).filter((x): x is string => !!x))];
  const urls = ids.flatMap((id) => [imageUrl(id, 0), imageUrl(id, 1)]);
  try {
    const cache = await caches.open('exercise-images');
    let n = 0;
    await Promise.all(
      urls.map(async (u) => {
        const hit = await cache.match(u);
        if (hit) { n++; return; }
        try {
          const r = await fetch(u);
          if (r.ok) { await cache.put(u, r); n++; }
        } catch { /* offline: will be cached on first view */ }
      }),
    );
    return n;
  } catch {
    return 0;
  }
}
