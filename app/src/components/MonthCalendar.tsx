import { useMemo, useState } from 'react';
import type { Item } from '../types';
import { dayjs, dayKey, fmtDayTitle } from '../lib/date';
import { itemColor } from '../lib/colors';
import { Icon } from './Icons';
import { ItemRow } from './ItemRow';

const MAX_CHIPS = 3;

export function MonthCalendar({ items, onOpen }: { items: Item[]; onOpen: (it: Item) => void }) {
  const [cursor, setCursor] = useState(() => dayjs().startOf('month'));
  const [selected, setSelected] = useState(() => dayjs().format('YYYY-MM-DD'));

  const cells = useMemo(() => {
    const start = cursor.startOf('month');
    const offset = (start.day() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => start.subtract(offset, 'day').add(i, 'day'));
  }, [cursor]);

  const byDay = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of items) {
      if (!it.due_at) continue;
      if (it.kind === 'expense' || it.kind === 'income' || it.kind === 'shop' || it.kind === 'dream') continue;
      if (it.kind === 'research' && !it.due_at) continue;
      const k = dayKey(it.due_at);
      const arr = map.get(k) || [];
      arr.push(it);
      map.set(k, arr);
    }
    return map;
  }, [items]);

  const dayItems = (byDay.get(selected) || []).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    return (a.due_at || '').localeCompare(b.due_at || '');
  });

  const today = dayjs().format('YYYY-MM-DD');

  return (
    <div className="cal">
      <div className="card cal-card">
        <div className="cal-head">
          <div className="cal-title">{cursor.format('YYYY年M月')}</div>
          <div className="cal-nav">
            <button
              className="icon-btn"
              onClick={() => setCursor(cursor.subtract(1, 'month'))}
              aria-label="上个月"
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <button
              className="cal-today"
              onClick={() => {
                setCursor(dayjs().startOf('month'));
                setSelected(today);
              }}
            >
              今天
            </button>
            <button
              className="icon-btn"
              onClick={() => setCursor(cursor.add(1, 'month'))}
              aria-label="下个月"
            >
              <Icon name="chevronRight" size={16} />
            </button>
          </div>
        </div>

        <div className="cal-week">
          {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        <div className="cal-grid">
          {cells.map((d) => {
            const k = d.format('YYYY-MM-DD');
            const list = (byDay.get(k) || []).slice().sort((a, b) => {
              if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
              return (a.due_at || '').localeCompare(b.due_at || '');
            });
            const hasTask = list.some((i) => i.status === 'open' && i.kind === 'task');
            const hasMemo = list.some((i) => i.status === 'open' && i.kind === 'memo');
            return (
              <div
                key={k}
                role="button"
                tabIndex={0}
                className={`cal-cell ${d.month() !== cursor.month() ? 'dim' : ''} ${
                  k === selected ? 'sel' : ''
                } ${k === today ? 'today' : ''}`}
                onClick={() => setSelected(k)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(k);
                  }
                }}
              >
                <span className="num">{d.date()}</span>
                <span className="cal-chips">
                  {list.slice(0, MAX_CHIPS).map((it) => (
                    <span
                      key={it.id}
                      className={`cal-chip ${it.status === 'done' ? 'done' : ''}`}
                      style={{ background: itemColor(it) }}
                      title={it.title}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(it);
                      }}
                    >
                      {it.title}
                    </span>
                  ))}
                  {list.length > MAX_CHIPS && (
                    <span className="cal-more">+{list.length - MAX_CHIPS}</span>
                  )}
                </span>
                <span className="dots">
                  {hasTask && <i />}
                  {hasMemo && <i className="memo" />}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="section-title">{fmtDayTitle(selected)}</div>
      {dayItems.length ? (
        <div className="card rows">
          {dayItems.map((it) => (
            <ItemRow key={it.id} item={it} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <div className="empty small">
          <p>这一天没有安排</p>
        </div>
      )}
    </div>
  );
}
