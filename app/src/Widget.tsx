import { useEffect, useState } from 'react';
import { useStore } from './data/store';
import type { Item } from './types';
import { dayjs, isOverdue } from './lib/date';
import { Icon } from './components/Icons';
import { CaptureBox } from './components/CaptureBox';
import { ItemRow } from './components/ItemRow';
import { DetailSheet } from './components/DetailSheet';
import { SettingsSheet } from './components/SettingsSheet';

export default function Widget() {
  const s = useStore();
  const [editing, setEditing] = useState<Item | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editing) {
        setEditing(null);
        return;
      }
      if (showSettings) {
        setShowSettings(false);
        return;
      }
      window.jot?.hideWidget();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, showSettings]);

  const now = dayjs();
  const list = s.items
    .filter(
      (i) =>
        i.status === 'open' &&
        i.kind !== 'expense' &&
        i.kind !== 'income' &&
        i.kind !== 'shop' &&
        i.kind !== 'workout' &&
        i.kind !== 'research' &&
        i.kind !== 'dream' &&
        i.due_at &&
        !dayjs(i.due_at).isAfter(now.endOf('day'))
    )
    .sort((a, b) => (a.due_at || '').localeCompare(b.due_at || ''));
  const overdueCount = list.filter((i) => isOverdue(i, now)).length;

  const editingItem = editing ? s.items.find((i) => i.id === editing.id) || editing : null;

  return (
    <div className="widget-stage">
      <div className="widget-card">
        <header className="w-head drag">
          <div>
            <div className="w-date">{now.format('M月D日 dddd')}</div>
            <div className="w-sub">
              {overdueCount
                ? `${overdueCount} 项逾期，先处理它们`
                : list.length
                  ? `今天 ${list.length} 项`
                  : '今天很干净'}
            </div>
          </div>
          <div className="w-tools no-drag">
            <button
              className="icon-btn"
              onClick={() => window.jot?.openMain()}
              aria-label="打开主界面"
            >
              <Icon name="expand" size={14} />
            </button>
            <button className="icon-btn" onClick={() => setShowSettings(true)} aria-label="设置">
              <Icon name="gear" size={14} />
            </button>
          </div>
        </header>

        <CaptureBox compact />

        <div className="w-list">
          {list.length ? (
            list.map((it) => <ItemRow key={it.id} item={it} onOpen={setEditing} />)
          ) : (
            <div className="w-empty">没有到期的任务，安心摸鱼</div>
          )}
        </div>

        <footer className="w-foot">
          <span className={`mode-dot ${s.mode === 'remote' ? 'ok' : 'demo'}`} />
          {s.mode === 'remote' ? '已同步' : '演示模式'}
          <span className="w-hint">Ctrl+Alt+Space 呼出 / 收起</span>
        </footer>
      </div>

      {editingItem && <DetailSheet item={editingItem} onClose={() => setEditing(null)} />}
      {showSettings && <SettingsSheet onClose={() => setShowSettings(false)} />}
    </div>
  );
}
