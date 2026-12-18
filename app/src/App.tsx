import { useEffect, useRef, useState } from 'react';
import { StoreProvider, useStore } from './data/store';
import type { Item, Theme, View } from './types';
import { dayjs } from './lib/date';
import { Icon, type IconName } from './components/Icons';
import { CaptureBox } from './components/CaptureBox';
import { ItemRow } from './components/ItemRow';
import { DetailSheet } from './components/DetailSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { MonthCalendar } from './components/MonthCalendar';
import { HomeView } from './components/HomeView';
import { WorkoutView } from './components/WorkoutView';
import { DreamsView } from './components/DreamsView';
import { ResearchView } from './components/ResearchView';
import { TasksView } from './components/TasksView';
import { ExpensesView } from './components/ExpensesView';
import { Empty } from './components/Empty';
import { SyncButton } from './components/SyncButton';
import Widget from './Widget';

interface NavItem {
  v: View;
  label: string;
  icon: IconName;
}

function DemoNotice({ onPrivacy }: { onPrivacy: () => void }) {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem('jot.demoNotice') === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  return (
    <div className="demo-notice" role="note">
      <Icon name="sparkles" size={14} />
      <span className="demo-notice-text">
        演示模式：当前为虚构示例数据，仅保存在本机浏览器，不会上传。连接 Supabase 后才是你自己的私密数据。
      </span>
      <button type="button" className="demo-notice-link" onClick={onPrivacy}>
        隐私说明
      </button>
      <button
        type="button"
        className="demo-notice-x"
        aria-label="关闭提示"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem('jot.demoNotice', '1');
          } catch {
            /* ignore */
          }
        }}
      >
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: '总览',
    items: [
      { v: 'home', label: '首页', icon: 'home' },
      { v: 'tasks', label: '任务', icon: 'done' },
      { v: 'calendar', label: '日历', icon: 'calendar' },
    ],
  },
  {
    label: '记录',
    items: [
      { v: 'expenses', label: '记账', icon: 'wallet' },
      { v: 'workout', label: '运动', icon: 'activity' },
      { v: 'research', label: '科研', icon: 'research' },
      { v: 'dreams', label: '梦境', icon: 'dream' },
      { v: 'memos', label: '备忘', icon: 'note' },
    ],
  },
];

const ALL_TABS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

const MOBILE_ITEMS: NavItem[] = [
  { v: 'home', label: '首页', icon: 'home' },
  { v: 'calendar', label: '日历', icon: 'calendar' },
  { v: 'research', label: '科研', icon: 'research' },
  { v: 'expenses', label: '记账', icon: 'wallet' },
];

export default function App() {
  return (
    <StoreProvider>
      <Root />
    </StoreProvider>
  );
}

function Root() {
  const s = useStore();
  const isWidget = new URLSearchParams(location.search).get('mode') === 'widget';
  if (!s.ready) return <Splash />;
  return isWidget ? <Widget /> : <Main />;
}

function LogoMark({ big = false }: { big?: boolean }) {
  return (
    <span className={`logo-mark ${big ? 'big' : ''}`}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="#fff"
        strokeWidth={big ? 2.2 : 2.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6.3 12.4 3.6 3.6 7.8-8.2" />
      </svg>
    </span>
  );
}

function Splash() {
  return (
    <div className="splash">
      <div className="splash-inner">
        <LogoMark big />
        <div className="splash-name">记一下</div>
      </div>
    </div>
  );
}

function Main() {
  const s = useStore();
  const [editing, setEditing] = useState<Item | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [s.view]);

  const now = dayjs();
  const counts: Partial<Record<View, number>> = {};
  for (const it of s.items) {
    if (it.status !== 'open') continue;
    if (it.kind === 'memo') {
      counts.memos = (counts.memos || 0) + 1;
      continue;
    }
    if (it.kind === 'task' && it.due_at) {
      counts.tasks = (counts.tasks || 0) + 1;
    }
  }

  const isHome = s.view === 'home';
  const title = ALL_TABS.find((t) => t.v === s.view)?.label || '';

  const cycleTheme = () => {
    const order: Theme[] = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(s.config.theme) + 1) % order.length];
    s.saveConfig({ ...s.config, theme: next });
  };

  const editingItem = editing ? s.items.find((i) => i.id === editing.id) || editing : null;
  const mobileIdx = MOBILE_ITEMS.findIndex((t) => t.v === s.view);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark />
          <span>记一下</span>
        </div>
        <nav className="nav">
          {NAV_GROUPS.map((g) => (
            <div className="nav-group" key={g.label}>
              <div className="nav-group-label">{g.label}</div>
              {g.items.map((t) => (
                <button
                  key={t.v}
                  className={`nav-item ${s.view === t.v ? 'on' : ''}`}
                  onClick={() => s.setView(t.v)}
                >
                  <Icon name={t.icon} size={17} />
                  <span>{t.label}</span>
                  {counts[t.v] ? <em>{counts[t.v]}</em> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button className="mode-chip" onClick={() => setShowSettings(true)}>
            <span className={`mode-dot ${s.mode === 'remote' ? 'ok' : 'demo'}`} />
            {s.mode === 'remote' ? '云端同步' : '演示模式'}
          </button>
          <button className="icon-btn" onClick={() => setShowSettings(true)} aria-label="设置">
            <Icon name="gear" size={17} />
          </button>
        </div>
      </aside>

      <main className="main" ref={mainRef}>
        {s.mode !== 'remote' && <DemoNotice onPrivacy={() => setShowSettings(true)} />}
        {!isHome && (
          <header className="topbar">
            <div className="topbar-title">
              <h1>{title}</h1>
              <p>{now.format('M月D日 dddd')}</p>
            </div>
            <div className="topbar-tools">
              <div className="search">
                <Icon name="search" size={15} />
                <input
                  placeholder="搜索"
                  value={s.search}
                  onChange={(e) => s.setSearch(e.target.value)}
                />
              </div>
              <span className="topbar-sync">
                <SyncButton />
              </span>
              <button className="icon-btn hide-mobile" onClick={cycleTheme} aria-label="切换主题">
                <Icon name={s.config.theme === 'dark' ? 'sun' : 'moon'} size={17} />
              </button>
              <button
                className="icon-btn settings-mobile"
                onClick={() => setShowSettings(true)}
                aria-label="设置"
              >
                <Icon name="gear" size={17} />
              </button>
            </div>
          </header>
        )}

        {!isHome && <CaptureBox onOpen={setEditing} />}

        <div className="content">
          <ViewContent onOpen={setEditing} onSettings={() => setShowSettings(true)} />
        </div>
      </main>

      <nav className="mobile-nav">
        <span
          className="mobile-nav-pill"
          aria-hidden="true"
          style={{
            transform: `translateX(${Math.max(mobileIdx, 0) * 100}%)`,
            opacity: mobileIdx < 0 ? 0 : 1,
          }}
        />
        {MOBILE_ITEMS.map((t) => (
          <button
            key={t.v}
            className={`mobile-nav-item ${s.view === t.v ? 'on' : ''}`}
            onClick={() => s.setView(t.v)}
          >
            <span className="mobile-nav-icon">
              <Icon name={t.icon} size={20} />
              {counts[t.v] ? <em>{counts[t.v]}</em> : null}
            </span>
            {t.label}
          </button>
        ))}
      </nav>

      {editingItem && <DetailSheet item={editingItem} onClose={() => setEditing(null)} />}
      {showSettings && <SettingsSheet onClose={() => setShowSettings(false)} />}
      <Toast />
    </div>
  );
}

function ViewContent({
  onOpen,
  onSettings,
}: {
  onOpen: (it: Item) => void;
  onSettings: () => void;
}) {
  const s = useStore();
  const q = s.search.trim().toLowerCase();
  const match = (i: Item) =>
    !q ||
    i.title.toLowerCase().includes(q) ||
    (i.note || '').toLowerCase().includes(q) ||
    i.tags.some((t) => t.toLowerCase().includes(q));
  const byCreated = (a: Item, b: Item) => b.created_at.localeCompare(a.created_at);

  if (s.view === 'home') return <HomeView onOpen={onOpen} onSettings={onSettings} />;
  if (s.view === 'calendar') return <MonthCalendar items={s.items} onOpen={onOpen} />;
  if (s.view === 'tasks') return <TasksView onOpen={onOpen} />;
  if (s.view === 'expenses') return <ExpensesView onOpen={onOpen} />;

  if (s.view === 'workout') {
    const list = s.items.filter((i) => i.kind === 'workout' && match(i));
    if (!list.length) {
      return (
        <Empty
          icon="activity"
          title={q ? '没有匹配的记录' : '还没有运动记录'}
          hint={q ? '换个关键词试试' : '说一句「跑步 30 分钟」就记上了'}
        />
      );
    }
    return <WorkoutView items={list} onOpen={onOpen} />;
  }

  if (s.view === 'research') {
    const allResearch = s.items.filter((i) => i.kind === 'research');
    return <ResearchView items={allResearch} q={q} onOpen={onOpen} />;
  }

  if (s.view === 'dreams') {
    const list = s.items.filter((i) => i.kind === 'dream' && match(i));
    if (!list.length) {
      return (
        <Empty
          icon="dream"
          title={q ? '没有匹配的记录' : '还没有梦境记录'}
          hint={q ? '换个关键词试试' : '醒来半梦半醒时，直接说「记个梦，昨晚梦见…」'}
        />
      );
    }
    return <DreamsView items={list} onOpen={onOpen} />;
  }

  if (s.view === 'memos') {
    const list = s.items
      .filter((i) => i.kind === 'memo' && i.status === 'open' && match(i))
      .sort(byCreated);
    if (!list.length) {
      return (
        <Empty
          icon="note"
          title={q ? '没有匹配的记录' : '还没有备忘'}
          hint={q ? '换个关键词试试' : '想到什么直接说，开头加「想法：」就是一条备忘'}
        />
      );
    }
    return (
      <div className="groups">
        <section className="group">
          <div className="section-title">
            备忘
            <span>{list.length}</span>
          </div>
          <div className="card rows">
            {list.map((it) => (
              <ItemRow key={it.id} item={it} onOpen={onOpen} />
            ))}
          </div>
        </section>
      </div>
    );
  }

  return null;
}

function Toast() {
  const s = useStore();
  if (!s.toastMsg) return null;
  return (
    <div className={`toast ${s.toastAction ? 'has-act' : ''}`} role="status">
      <span className="toast-msg">{s.toastMsg}</span>
      {s.toastAction && (
        <button className="toast-act" onClick={s.runToastAction}>
          {s.toastAction.label}
        </button>
      )}
    </div>
  );
}
