// App icons: a tally mark (four strokes and a strike) on the carnet's warm dark ground.
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';

const OUT = new URL('../public/', import.meta.url).pathname;
function svg(size, pad, round) {
  const s = size, p = pad;
  const inner = s - 2 * p;
  const x0 = p + inner * 0.22, x1 = p + inner * 0.78, top = p + inner * 0.24, bot = p + inner * 0.76;
  const gap = (x1 - x0) / 3.6;
  const sw = inner * 0.075;
  let bars = '';
  for (let i = 0; i < 4; i++) {
    const x = x0 + gap * 0.3 + i * gap;
    bars += `<line x1="${x}" y1="${top}" x2="${x}" y2="${bot}" stroke="#F3EEE4" stroke-width="${sw}" stroke-linecap="round"/>`;
  }
  const strike = `<line x1="${x0 - inner * 0.04}" y1="${bot - inner * 0.06}" x2="${x1 + inner * 0.02}" y2="${top + inner * 0.08}" stroke="#E3AC4F" stroke-width="${sw * 1.05}" stroke-linecap="round"/>`;
  const bg = round ? `<rect width="${s}" height="${s}" rx="${s * 0.22}" fill="#221D15"/>` : `<rect width="${s}" height="${s}" fill="#221D15"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${bg}${bars}${strike}</svg>`;
}
const jobs = [
  ['icon-192.png', 192, 0, false],
  ['icon-512.png', 512, 0, false],
  ['maskable-512.png', 512, 64, false],
  ['apple-touch-icon.png', 180, 0, false],
];
for (const [name, size, pad, round] of jobs) {
  await sharp(Buffer.from(svg(size, pad, round))).png().toFile(OUT + name);
}
await writeFile(OUT + 'favicon.svg', svg(64, 0, true));
console.log('icons written');
