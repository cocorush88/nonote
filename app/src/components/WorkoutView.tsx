import { useStore } from '../data/store';
import type { Item } from '../types';
import { dayjs, dayKey, fmtDayTitle } from '../lib/date';
import { fmtDistance } from '../lib/sport';
import { ItemRow } from './ItemRow';
import { WeekBars } from './Charts';
import { Icon } from './Icons';

const DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export function WorkoutView({ items, onOpen }: { items: Item[]; onOpen: (it: Item) => void }) {
  const s = useStore();
  const now = dayjs();
  const weekStart = now.subtract((now.day() + 6) % 7, 'day').startOf('day');
  const at = (i: Item) => dayjs(i.due_at || i.created_at);

  const weekItems = items.filter(
    (i) => i.kind === 'workout' && !at(i).startOf('day').isBefore(weekStart)
  );
  const weekMin = weekItems.reduce((sum, i) => sum + (i.duration || 0), 0);
  const weekActions = weekItems.reduce((sum, i) => sum + (i.exercises?.length || 0), 0);
  const weekDist = weekItems.reduce((sum, i) => sum + (i.distance || 0), 0);
  const weekCount = weekItems.length;
  const totalValue = weekMin > 0 ? weekMin : weekActions > 0 ? weekActions : weekCount;
  const totalUnit = weekMin > 0 ? '分钟' : weekActions > 0 ? '个动作' : '次';

  const metric = weekMin > 0 ? 'min' : weekActions > 0 ? 'act' : 'count';
  const days = [...Array(7)].map((_, i) => weekStart.add(i, 'day'));
  const values = days.map((d) => {
    const dayItems = weekItems.filter((i) => at(i).isSame(d, 'day'));
    if (metric === 'min') return dayItems.reduce((sum, i) => sum + (i.duration || 0), 0);
    if (metric === 'act') return dayItems.reduce((sum, i) => sum + (i.exercises?.length || 0), 0);
    return dayItems.length;
  });
  const todayIdx = days.findIndex((d) => d.isSame(now, 'day'));

  const list = items
    .filter((i) => i.kind === 'workout')
    .sort((a, b) => (b.due_at || b.created_at).localeCompare(a.due_at || a.created_at));

  const groups = new Map<string, Item[]>();
  for (const it of list) {
    const k = dayKey(it.due_at || it.created_at);
    const arr = groups.get(k);
    if (arr) arr.push(it);
    else groups.set(k, [it]);
  }

  const badgeParts: string[] = [`${weekCount} 次`];
  if (weekMin > 0) badgeParts.push(`${weekMin} 分钟`);
  if (weekActions > 0 && weekMin > 0) badgeParts.push(`${weekActions} 个动作`);
  if (weekDist > 0) badgeParts.push(fmtDistance(weekDist));

  return (
    <div className="groups">
      <div className="card wk-card">
        <div className="wk-head">
          <div>
            <div className="wk-label">本周运动</div>
            <div className="wk-total">
              <strong>{totalValue}</strong>
              <span>{totalUnit}</span>
            </div>
          </div>
          <div className="wk-side">
            <span className="wk-badge">
              <Icon name="activity" size={13} />
              {badgeParts.join(' · ')}
            </span>
            <button className="wk-add" onClick={() => s.setView('home')}>
              去记一笔
            </button>
          </div>
        </div>
        <WeekBars values={values} labels={DAY_LABELS} highlight={todayIdx} />
      </div>

      {[...groups.entries()].map(([k, its]) => (
        <section className="group" key={k}>
          <div className="section-title">
            {fmtDayTitle(k)}
            <span>
              {(() => {
                const mins = its.reduce((sum, i) => sum + (i.duration || 0), 0);
                const acts = its.reduce((sum, i) => sum + (i.exercises?.length || 0), 0);
                const dist = its.reduce((sum, i) => sum + (i.distance || 0), 0);
                const parts: string[] = [];
                if (mins > 0) parts.push(`${mins} 分钟`);
                if (acts > 0) parts.push(`${acts} 个动作`);
                if (dist > 0) parts.push(fmtDistance(dist));
                if (!parts.length) parts.push(`${its.length} 次`);
                return parts.join(' · ');
              })()}
            </span>
          </div>
          <div className="card rows">
            {its.map((it) => (
              <ItemRow key={it.id} item={it} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
