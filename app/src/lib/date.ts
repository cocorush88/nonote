import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';

dayjs.locale('zh-cn');

export { dayjs };

export function fmtDue(iso: string | null, now = dayjs()): string {
  if (!iso) return '';
  const d = dayjs(iso);
  const diff = d.startOf('day').diff(now.startOf('day'), 'day');
  const hm = d.format('HH:mm');
  const isEndOfDay = hm === '23:59';

  let day: string;
  if (diff === 0) day = '今天';
  else if (diff === 1) day = '明天';
  else if (diff === 2) day = '后天';
  else if (diff === -1) day = '昨天';
  else if (diff > 2 && diff < 7) day = d.format('ddd');
  else day = d.year() === now.year() ? d.format('M月D日') : d.format('YYYY年M月D日');

  return isEndOfDay ? day : `${day} ${hm}`;
}

export function fmtDayTitle(key: string, now = dayjs()): string {
  const d = dayjs(key);
  const diff = d.startOf('day').diff(now.startOf('day'), 'day');
  const rel = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '后天' : diff === -1 ? '昨天' : '';
  return `${rel ? rel + ' · ' : ''}${d.format('M月D日')} ${d.format('ddd')}`;
}

export function isOverdue(it: { due_at: string | null; status: string }, now = dayjs()): boolean {
  return it.status === 'open' && !!it.due_at && dayjs(it.due_at).isBefore(now);
}

export function dayKey(iso: string): string {
  return dayjs(iso).format('YYYY-MM-DD');
}
