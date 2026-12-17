import type { Item } from '../types';
import { fmtMoney } from '../lib/money';

const COLORS = ['#0A84FF', '#30D158', '#FF9F0A', '#BF5AF2', '#FF375F', '#5E5CE6', '#64D2FF', '#FFD60A'];

export function CategoryReport({
  expenses,
  caption = '本月支出',
}: {
  expenses: Item[];
  caption?: string;
}) {
  const map = new Map<string, number>();
  for (const i of expenses) {
    if (!i.amount) continue;
    const k = i.tags[0] || '其他';
    map.set(k, (map.get(k) || 0) + i.amount);
  }
  const sorted = [...map.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((s, [, v]) => s + v, 0);
  if (!total) return null;
  let entries: [string, number][];
  if (sorted.length <= 6) {
    entries = sorted;
  } else {
    const head = sorted.slice(0, 5);
    const rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
    const oi = head.findIndex(([k]) => k === '其他');
    if (oi >= 0) head[oi] = ['其他', head[oi][1] + rest];
    else head.push(['其他', rest]);
    entries = head.sort((a, b) => b[1] - a[1]);
  }

  const R = 52;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const segments = entries.map(([name, val], idx) => {
    const frac = val / total;
    const len = Math.max(frac * C - 3, 1.6);
    const seg = {
      name,
      val,
      color: COLORS[idx % COLORS.length],
      dash: `${len} ${C - len}`,
      offset: -acc,
      pct: Math.round(frac * 100),
    };
    acc += frac * C;
    return seg;
  });

  return (
    <div className="card chart-card">
      <div className="donut-wrap">
        <svg viewBox="0 0 128 128" className="donut" role="img" aria-label="支出分类占比">
          <circle className="donut-track" cx="64" cy="64" r={R} />
          {segments.map((sg) => (
            <circle
              key={sg.name}
              cx="64"
              cy="64"
              r={R}
              fill="none"
              stroke={sg.color}
              strokeWidth="14"
              strokeDasharray={sg.dash}
              strokeDashoffset={sg.offset}
              transform="rotate(-90 64 64)"
            />
          ))}
          <text x="64" y="60" textAnchor="middle" className="donut-sum">
            ¥{fmtMoney(total)}
          </text>
          <text x="64" y="77" textAnchor="middle" className="donut-cap">
            {caption}
          </text>
        </svg>
      </div>
      <div className="donut-legend">
        {segments.map((sg) => (
          <div className="donut-item" key={sg.name}>
            <i style={{ background: sg.color }} />
            <span className="donut-name">{sg.name}</span>
            <span className="donut-val">¥{fmtMoney(sg.val)}</span>
            <em>{sg.pct}%</em>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WeekBars({
  values,
  labels,
  highlight = -1,
}: {
  values: number[];
  labels: string[];
  highlight?: number;
}) {
  const max = Math.max(...values, 1);
  return (
    <div className="wk-bars">
      {values.map((v, i) => (
        <div className={`wk-bar ${i === highlight ? 'on' : ''}`} key={i}>
          <span className="wk-val">{v || ''}</span>
          <div className="wk-track">
            <i style={{ height: v ? `${Math.max((v / max) * 100, 7)}%` : '3px' }} />
          </div>
          <em>{labels[i]}</em>
        </div>
      ))}
    </div>
  );
}
