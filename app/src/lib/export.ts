import type { Config, Item } from '../types';
import { dayjs, dayKey } from './date';
import { fmtMoney } from './money';

export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeConfigForExport(config: Config) {
  return {
    name: config.name,
    theme: config.theme,
    monthlyBudget: config.monthlyBudget,
    briefingCity: config.briefingCity,
    briefingTime: config.briefingTime,
    briefingOn: config.briefingOn,
    briefingWeatherOn: config.briefingWeatherOn,
    briefingNewsOn: config.briefingNewsOn,
    briefingPlanOn: config.briefingPlanOn,
    briefingResearchOn: config.briefingResearchOn,
    researchField: config.researchField,
    nudgeTime: config.nudgeTime,
  };
}

export function exportAllJson(items: Item[], config: Config) {
  const payload = {
    app: '记一下',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: safeConfigForExport(config),
    items,
  };
  downloadText(
    `jot-backup-${dayjs().format('YYYY-MM-DD')}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function moneyCsv(items: Item[]): string {
  const rows = items
    .filter((i) => (i.kind === 'expense' || i.kind === 'income') && i.amount != null)
    .sort((a, b) => (a.due_at || a.created_at).localeCompare(b.due_at || b.created_at));
  const lines = ['时间,类型,分类,金额,标题,备注'];
  for (const i of rows) {
    const isSavings = i.kind === 'income' && i.tags[0] === '存款';
    const type = i.kind === 'expense' ? '支出' : isSavings ? '收入（存款）' : '收入';
    const category = i.tags.join(' / ') || '其他';
    lines.push(
      [
        dayjs(i.due_at || i.created_at).format('YYYY-MM-DD HH:mm'),
        type,
        category,
        fmtMoney(i.amount || 0),
        i.title,
        (i.note || '').replace(/\s+/g, ' '),
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function exportMoneyCsv(items: Item[]) {
  downloadText(`jot-money-${dayjs().format('YYYY-MM')}.csv`, moneyCsv(items), 'text/csv;charset=utf-8');
}

export function researchMarkdown(items: Item[]): string {
  const list = items
    .filter((i) => i.kind === 'research')
    .sort((a, b) => (a.due_at || a.created_at).localeCompare(b.due_at || b.created_at));
  const now = dayjs();
  const lines: string[] = ['# 科研进展', '', `> 导出时间：${now.format('YYYY-MM-DD HH:mm')} · 共 ${list.length} 条`, ''];
  let lastDay = '';
  for (const it of list) {
    const d = dayjs(it.due_at || it.created_at);
    const k = dayKey(it.due_at || it.created_at);
    if (k !== lastDay) {
      lines.push(`## ${d.format('YYYY-MM-DD dddd')}`, '');
      lastDay = k;
    }
    lines.push(`### ${d.format('HH:mm')} ${it.title}`, '');
    if (it.tags.length) {
      lines.push(it.tags.map((t) => `#${t}`).join(' '), '');
    }
    const body = (it.note || '').trim();
    if (body && body !== it.title.trim()) {
      lines.push(body, '');
    }
  }
  return lines.join('\n').replace(/\n+$/, '\n');
}

export function exportResearchMd(items: Item[]) {
  downloadText(`jot-research-${dayjs().format('YYYY-MM-DD')}.md`, researchMarkdown(items), 'text/markdown;charset=utf-8');
}

export function exportResumeMd(bullets: string[]) {
  const now = dayjs();
  const lines: string[] = ['# 科研经历', '', `> 导出时间：${now.format('YYYY-MM-DD HH:mm')} · ${bullets.length} 条`, ''];
  for (const b of bullets) lines.push(`- ${b.trim()}`);
  lines.push('');
  downloadText(`jot-resume-${now.format('YYYY-MM-DD')}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
}
