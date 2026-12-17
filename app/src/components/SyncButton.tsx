import { useStore } from '../data/store';
import { dayjs } from '../lib/date';
import { Icon } from './Icons';

export function SyncButton() {
  const s = useStore();
  if (s.mode !== 'remote') return null;
  const pending = s.pendingCount;
  let label = '已同步';
  let tone = 'ok';
  if (s.syncing) {
    label = '同步中…';
    tone = 'busy';
  } else if (!s.online) {
    label = pending ? `离线 · 待补 ${pending}` : '离线 · 点此重试';
    tone = 'off';
  } else if (pending) {
    label = `待补 ${pending} 条`;
    tone = 'busy';
  } else if (s.lastSyncedAt) {
    label = `已同步 ${dayjs(s.lastSyncedAt).format('HH:mm')}`;
  }
  return (
    <button
      className={`sync-btn ${tone}`}
      onClick={() => {
        s.refresh();
      }}
      title="点击立即同步"
      aria-label="同步状态，点击刷新"
    >
      {s.syncing ? <span className="spinner dark sync-spin" /> : <Icon name="refresh" size={12} />}
      <span>{label}</span>
    </button>
  );
}
