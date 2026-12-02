// Builds the offline exercise library from the public-domain Free Exercise DB
// (https://github.com/yuhonas/free-exercise-db, Unlicense).
// Output: public/exercises.json (names, steps, muscles) and public/ex/<id>/{0,1}.jpg (start/end photos, resized).
// Uses a local clone in .cache/free-exercise-db when present (CI), otherwise downloads over HTTPS.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = new URL('..', import.meta.url).pathname;
const CLONE = join(ROOT, '.cache/free-exercise-db');
const RAW = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/';
const OUT_IMG = join(ROOT, 'public/ex');
const OUT_JSON = join(ROOT, 'public/exercises.json');
const WIDTH = 480;

const exists = (p) => access(p).then(() => true, () => false);
const hasClone = await exists(join(CLONE, 'dist/exercises.json'));

async function source(path) {
  if (hasClone) return readFile(join(CLONE, path));
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(RAW + path);
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    if (attempt === 3) throw new Error(r.status + ' ' + path);
    await new Promise((res) => setTimeout(res, 500 * attempt));
  }
}

const list = JSON.parse((await source('dist/exercises.json')).toString('utf8'));
console.log((hasClone ? 'clone' : 'https') + ': ' + list.length + ' exercises');

const lib = {};
for (const e of list) {
  lib[e.id] = {
    n: e.name,
    c: e.category,
    eq: e.equipment || undefined,
    m: e.primaryMuscles,
    s: e.secondaryMuscles?.length ? e.secondaryMuscles : undefined,
    i: e.instructions,
    img: e.images.length,
  };
}
await mkdir(join(ROOT, 'public'), { recursive: true });
await writeFile(OUT_JSON, JSON.stringify(lib));
console.log('wrote exercises.json');

const jobs = list.flatMap((e) => e.images.map((img, k) => ({ id: e.id, src: 'exercises/' + img, out: join(OUT_IMG, e.id, k + '.jpg') })));
let done = 0, skipped = 0, failed = 0;
async function worker() {
  while (jobs.length) {
    const j = jobs.shift();
    if (await exists(j.out)) { skipped++; continue; }
    try {
      const buf = await source(j.src);
      await mkdir(join(OUT_IMG, j.id), { recursive: true });
      await sharp(buf).resize({ width: WIDTH, withoutEnlargement: true }).jpeg({ quality: 68, progressive: true, mozjpeg: true }).toFile(j.out);
      done++;
    } catch (err) {
      failed++;
      console.warn('failed', j.src, err.message);
    }
  }
}
await Promise.all(Array.from({ length: hasClone ? 8 : 16 }, worker));
console.log('images: ' + done + ' new, ' + skipped + ' already there, ' + failed + ' failed');
if (failed > 20) process.exit(1);
