import type { Item } from '../types';
import { fmtDue, isOverdue } from '../lib/date';
import { fmtMoney } from '../lib/money';
import { fmtDistance, SPORTS, sportOf } from '../lib/sport';
import { useStore } from '../data/store';
import { Icon } from './Icons';

export function ItemRow({ item, onOpen }: { item: Item; onOpen: (it: Item) => void }) {
  const s = useStore();
  const done = item.status === 'done';
  const isExpense = item.kind === 'expense';
  const isIncome = item.kind === 'income';
  const isWorkout = item.kind === 'workout';
  const isDream = item.kind === 'dream';
  const isResearch = item.kind === 'research';
  const overdue = !isExpense && !isIncome && !isWorkout && !isDream && !isResearch && isOverdue(item);
  const due = item.due_at ? fmtDue(item.due_at) : '';
  const sp = isWorkout ? SPORTS[sportOf(item)] : null;
  const hasEx = isWorkout && !!item.exercises && item.exercises.length > 0;

  return (
    <div
      className={`row ${done ? 'row-done' : ''} ${isDream ? 'row-dream-item' : ''} ${isResearch ? 'row-research-item' : ''}`}
      onClick={() => onOpen(item)}
    >
      {isExpense ? (
        <span className="row-wallet" aria-hidden="true">
          ¥
        </span>
      ) : isIncome ? (
        <span className="row-income" aria-hidden="true">
          <Icon name="wallet" size={13} />
        </span>
      ) : isWorkout && sp ? (
        <span className="row-activity" style={{ background: sp.color }} aria-hidden="true">
          <Icon name={sp.icon} size={13} />
        </span>
      ) : isDream ? (
        <span className="row-dream" aria-hidden="true">
          <Icon name="dream" size={13} />
        </span>
      ) : isResearch ? (
        <span className="row-research" aria-hidden="true">
          <Icon name="research" size={13} />
        </span>
      ) : (
        <button
          className={`check ${done ? 'checked' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            s.toggle(item);
          }}
          aria-label={done ? '标记为未完成' : item.kind === 'shop' ? '标记为已买' : '完成'}
        >
          <svg viewBox="0 0 24 24">
            <path d="m6.3 12.4 3.6 3.6 7.8-8.2" />
          </svg>
        </button>
      )}
      <div className="row-main">
        <div className="row-title">{item.title}</div>
        {(due || item.tags.length > 0 || item.note || item.link || (item.kind === 'shop' && item.amount)) && (
          <div className="row-meta">
            {due && (
              <span className={`due ${overdue ? 'overdue' : ''}`}>
                <Icon name="clock" size={11} />
                {overdue ? '已逾期 ' : ''}
                {due}
              </span>
            )}
            {isWorkout && hasEx && (
              <span className="dur-chip" style={{ color: sp!.color }}>
                <Icon name="activity" size={11} />
                {item.exercises!.length} 个动作
              </span>
            )}
            {isWorkout && item.distance != null && item.distance > 0 && !hasEx && (
              <span className="dur-chip" style={{ color: sp!.color }}>
                <Icon name={sp!.icon} size={11} />
                {fmtDistance(item.distance)}
              </span>
            )}
            {isWorkout && item.duration != null && (
              <span className="dur-chip" style={{ color: sp!.color }}>
                <Icon name="clock" size={11} />
                {item.duration} 分钟
              </span>
            )}
            {item.kind === 'shop' && item.amount != null && (
              <span className="price">¥{fmtMoney(item.amount)}</span>
            )}
            {item.tags.map((t) => (
              <span className="tag" key={t}>
                #{t}
              </span>
            ))}
            {item.link && (
              <a
                className="link-chip"
                href={item.link}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                <Icon name="link" size={11} />
                链接
              </a>
            )}
            {item.note && !isResearch && (
              <span className="note-mark">
                <Icon name="note" size={11} />
                备注
              </span>
            )}
          </div>
        )}
      </div>
      {item.photo && <img className="row-thumb" src={item.photo} alt="" loading="lazy" />}
      {isExpense && item.amount != null && <span className="row-amount">¥{fmtMoney(item.amount)}</span>}
      {isIncome && item.amount != null && (
        <span className="row-amount income">+¥{fmtMoney(item.amount)}</span>
      )}
      {item.kind === 'memo' && <span className="kind-chip">备忘</span>}
      {isDream && <span className="kind-chip">梦</span>}
    </div>
  );
}
