import { useState } from 'preact/hooks';
import { fmtTiny, fmtNum } from '../logic';

export interface Pt { date: string; v: number; caption?: string }

const W = 340;
const H = 150;
const L = 38;
const R = 14;
const T = 16;
const B = 22;

function niceTicks(min: number, max: number, count = 3): number[] {
  if (max - min < 1e-9) { min -= 1; max += 1; }
  const span = max - min;
  const raw = span / (count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

/**
 * Single-measure line over time. `raw` (optional) draws the daily values as small muted dots behind
 * the line (body weight: daily dots, 7-day average line). Tap a point to read it.
 */
export function LineChart(props: { points: Pt[]; raw?: Pt[]; unit: string; label: string; digits?: number }) {
  const { points, raw = [], unit } = props;
  const [sel, setSel] = useState<number | null>(null);
  if (!points.length) return null;
  const digits = props.digits ?? 1;
  const all = [...points, ...raw];
  const vs = all.map((p) => p.v);
  const ticks = niceTicks(Math.min(...vs), Math.max(...vs));
  const min = ticks[0];
  const max = ticks[ticks.length - 1];
  const dates = [...new Set(all.map((p) => p.date))].sort();
  const t0 = Date.parse(dates[0]);
  const t1 = Date.parse(dates[dates.length - 1]);
  const X = (d: string) => (t1 === t0 ? L + (W - L - R) / 2 : L + ((W - L - R) * (Date.parse(d) - t0)) / (t1 - t0));
  const Y = (v: number) => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  const path = points.map((p, i) => (i ? 'L' : 'M') + X(p.date).toFixed(1) + ',' + Y(p.v).toFixed(1)).join(' ');
  const area = points.length > 1 ? path + ` L${X(points[points.length - 1].date).toFixed(1)},${H - B} L${X(points[0].date).toFixed(1)},${H - B} Z` : '';
  const last = points[points.length - 1];
  const s = sel !== null ? points[sel] : null;
  const dense = points.length > 12;
  return (
    <div>
      <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={props.label}>
        {ticks.map((v) => (
          <g>
            <line class="ch-grid" x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} />
            <text class="ch-txt" x={L - 6} y={Y(v) + 3} text-anchor="end">{fmtNum(v, digits)}</text>
          </g>
        ))}
        {area && !raw.length && <path class="ch-area" d={area} />}
        {raw.map((p) => <circle class="ch-dot raw" cx={X(p.date)} cy={Y(p.v)} r={3} />)}
        {points.length > 1 && <path class="ch-line" d={path} />}
        {s && <line class="ch-cross" x1={X(s.date)} x2={X(s.date)} y1={T - 4} y2={H - B} />}
        {points.map((p, i) => (dense && i !== points.length - 1 && sel !== i ? null : (
          <circle class={'ch-dot' + (sel === i ? ' sel' : '')} cx={X(p.date)} cy={Y(p.v)} r={i === points.length - 1 || sel === i ? 5 : 4} />
        )))}
        <text class="ch-txt strong" x={Math.min(X(last.date), W - R)} y={Y(last.v) - 10} text-anchor={points.length > 1 ? 'end' : 'middle'}>{fmtNum(last.v, digits)}</text>
        <text class="ch-txt" x={L} y={H - 5}>{fmtTiny(dates[0])}</text>
        {dates.length > 1 && <text class="ch-txt" x={W - R} y={H - 5} text-anchor="end">{fmtTiny(dates[dates.length - 1])}</text>}
        {points.map((p, i) => (
          <circle class="ch-hit" cx={X(p.date)} cy={Y(p.v)} r={16} onClick={() => setSel(sel === i ? null : i)}>
            <title>{fmtTiny(p.date) + ': ' + fmtNum(p.v, digits) + ' ' + unit}</title>
          </circle>
        ))}
      </svg>
      <div class="cap" aria-live="polite">
        {s ? fmtTiny(s.date) + ' · ' + fmtNum(s.v, digits) + ' ' + unit + (s.caption ? ' · ' + s.caption : '') : last.caption ? 'Latest · ' + last.caption : 'Tap a point to read it'}
      </div>
      <details class="small muted">
        <summary>Numbers</summary>
        <table style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '12px', marginTop: '6px' }}>
          <tbody>
            {[...points].reverse().map((p) => <tr><td>{fmtTiny(p.date)}</td><td style={{ textAlign: 'right' }}>{fmtNum(p.v, digits)} {unit}</td><td style={{ paddingLeft: '10px' }}>{p.caption || ''}</td></tr>)}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Sessions per week, last N weeks. The current week is drawn lighter (not finished yet). */
export function WeekBars(props: { weeks: { label: string; v: number; current: boolean }[]; plan?: number }) {
  const { weeks, plan } = props;
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(plan || 0, ...weeks.map((w) => w.v), 1);
  const top = Math.ceil(max);
  const band = (W - L - R) / weeks.length;
  const bw = Math.min(24, band - 6);
  const Y = (v: number) => T + (H - T - B) * (1 - v / top);
  return (
    <div>
      <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sessions per week">
        {[0, top].map((v) => (
          <g>
            <line class="ch-grid" x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} />
            <text class="ch-txt" x={L - 6} y={Y(v) + 3} text-anchor="end">{v}</text>
          </g>
        ))}
        {plan ? (
          <g>
            <line class="ch-cross" x1={L} x2={W - R} y1={Y(plan)} y2={Y(plan)} />
            <text class="ch-txt" x={W - R} y={Y(plan) - 4} text-anchor="end">plan {plan}</text>
          </g>
        ) : null}
        {weeks.map((w, i) => {
          const x = L + band * i + (band - bw) / 2;
          const y = Y(w.v);
          const h = H - B - y;
          const r = Math.min(4, h);
          const d = h > 0 ? `M${x},${H - B} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + bw - r},${y} Q${x + bw},${y} ${x + bw},${y + r} L${x + bw},${H - B} Z` : '';
          return (
            <g>
              {d && <path class={'ch-bar' + (w.current ? ' cur' : '')} d={d} />}
              {(w.v > 0 && (i === weeks.length - 1 || sel === i)) && <text class="ch-txt strong" x={x + bw / 2} y={y - 5} text-anchor="middle">{w.v}</text>}
              <text class="ch-txt" x={x + bw / 2} y={H - 6} text-anchor="middle">{w.label}</text>
              <rect class="ch-hit" x={L + band * i} y={T} width={band} height={H - T - B} onClick={() => setSel(sel === i ? null : i)}>
                <title>{w.label + ': ' + w.v + ' sessions'}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <div class="cap">{sel !== null ? 'Week ' + weeks[sel].label + ' · ' + weeks[sel].v + ' sessions' + (weeks[sel].current ? ' so far' : '') : 'Lighter bar: this week so far'}</div>
    </div>
  );
}
