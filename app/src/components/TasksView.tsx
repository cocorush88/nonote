import { useState } from 'react';
import { useStore } from '../data/store';
import type { Item } from '../types';
import { dayjs, dayKey, fmtDayTitle, isOverdue } from '../lib/date';
import { ItemRow } from './ItemRow';
import { Empty } from './Empty';
import type { IconName } from './Icons';

type Tab = 'today' | 'upcoming' | 'all' | 'done';

const TABS: { v: Tab; label: string }[] = [
  { v: 'today', label: '今天' },
  { v: 'upcoming', label: '近期' },
  { v: 'all', label: '全部' },
  { v: 'done', label: '已完成' },
];

const EMPTY: Record<Tab, { icon: IconName; title: string; hint: string }> = {
  today: { icon: 'today', title: '今天没有任务', hint: '享受一下，或者随手记点什么' },
  upcoming: { icon: 'upcoming', title: '近期很空', hint: '以后的事，说一句就记住了' },
  all: { icon: 'all', title: '还没有待办任务', hint: '说一句「明天下午 3 点前把报告发给老王 #工作」试试' },
  done: { icon: 'done', title: '还没有完成的事', hint: '完成的事会收在这里' },
};

export function TasksView({ onOpen }: { onOpen: (it: Item) => void }) {
  const s = useStore();
  const [tab, setTab] = useState<Tab>('today');
  const q = s.search.trim().toLowerCase();
  const match = (i: Item) =>
    !q ||
    i.title.toLowerCase().includes(q) ||
    (i.note || '').toLowerCase().includes(q) ||
    i.tags.some((t) => t.toLowerCase().includes(q));

  const now = dayjs();
  const endToday = now.endOf('day');
  const byDue = (a: Item, b: Item) => (a.due_at || '').localeCompare(b.due_at || '');
  const byCreated = (a: Item, b: Item) => b.created_at.localeCompare(a.created_at);

  const pool = s.items.filter((i) => i.kind === 'task');
  const active = pool.filter((i) => i.status === 'open');
  const todayCount = active.filter((i) => i.due_at && !dayjs(i.due_at).isAfter(endToday)).length;
  const upcomingCount = active.filter((i) => i.due_at && dayjs(i.due_at).isAfter(endToday)).length;
  const doneCount = pool.filter((i) => i.status === 'done').length;

  let groups: { title: string; tone?: 'danger'; items: Item[] }[] = [];

  if (tab === 'today') {
    const due = active
      .filter((i) => i.due_at && !dayjs(i.due_at).isAfter(endToday) && match(i))
      .sort(byDue);
    const unscheduled = active.filter((i) => !i.due_at && match(i)).sort(byCreated);
    groups = [
      { title: '已逾期', tone: 'danger', items: due.filter((i) => isOverdue(i, now)) },
      {
        title: fmtDayTitle(now.format('YYYY-MM-DD')),
        items: due.filter((i) => !isOverdue(i, now)),
      },
      { title: '未安排时间', items: unscheduled },
    ];
    if (due.length === 0 && unscheduled.length === 0) {
      groups = [];
    }
  } else if (tab === 'upcoming') {
    const list = active
      .filter((i) => i.due_at && dayjs(i.due_at).isAfter(endToday) && match(i))
      .sort(byDue);
    const map = new Map<string, Item[]>();
    for (const it of list) {
      const k = dayKey(it.due_at!);
      const arr = map.get(k);
      if (arr) arr.push(it);
      else map.set(k, [it]);
    }
    groups = [...map.entries()].map(([k, items]) => ({ title: fmtDayTitle(k), items }));
  } else if (tab === 'all') {
    const list = active.filter(match);
    groups = [
      {
        title: '已逾期',
        tone: 'danger',
        items: list.filter((i) => i.due_at && isOverdue(i, now)).sort(byDue),
      },
      {
        title: '今天',
        items: list
          .filter((i) => i.due_at && !isOverdue(i, now) && !dayjs(i.due_at).isAfter(endToday))
          .sort(byDue),
      },
      {
        title: '以后',
        items: list.filter((i) => i.due_at && dayjs(i.due_at).isAfter(endToday)).sort(byDue),
      },
      { title: '未安排时间', items: list.filter((i) => !i.due_at).sort(byCreated) },
    ];
  } else {
    const list = pool
      .filter((i) => i.status === 'done' && match(i))
      .sort((a, b) =>
        (b.completed_at || b.updated_at || b.created_at).localeCompare(
          a.completed_at || a.updated_at || a.created_at
        )
      );
    const map = new Map<string, Item[]>();
    for (const it of list) {
      const k = dayKey(it.completed_at || it.updated_at || it.created_at);
      const arr = map.get(k);
      if (arr) arr.push(it);
      else map.set(k, [it]);
    }
    groups = [...map.entries()].map(([k, items]) => ({ title: fmtDayTitle(k), items }));
  }

  const visible = groups.filter((g) => g.items.length > 0);
  const countFor = (v: Tab) =>
    v === 'today' ? todayCount : v === 'upcoming' ? upcomingCount : v === 'done' ? doneCount : active.length;

  return (
    <div className="groups">
      <div className="seg mini task-tabs">
        {TABS.map((t) => {
          const n = countFor(t.v);
          return (
            <button key={t.v} className={tab === t.v ? 'on' : ''} onClick={() => setTab(t.v)}>
              {t.label}
              {n > 0 && <em>{n}</em>}
            </button>
          );
        })}
      </div>

      {!visible.length ? (
        <Empty
          icon={q ? 'search' : EMPTY[tab].icon}
          title={q ? '没有匹配的记录' : EMPTY[tab].title}
          hint={q ? '换个关键词试试' : EMPTY[tab].hint}
        />
      ) : (
        visible.map((g) => (
          <section className="group" key={g.title}>
            <div className={`section-title ${g.tone === 'danger' ? 'danger' : ''}`}>
              {g.title}
              <span>{g.items.length}</span>
            </div>
            <div className="card rows">
              {g.items.map((it) => (
                <ItemRow key={it.id} item={it} onOpen={onOpen} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
