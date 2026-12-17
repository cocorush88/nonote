import type { CaptureResult, Config, Exercise, Item } from '../types';
import { parseDrafts } from '../lib/parse';
import { fmtMoney } from '../lib/money';
import { fmtDue } from '../lib/date';
import { uid } from '../lib/uid';

const LS_KEY = 'jot.local.items';

function nowIso() {
  return new Date().toISOString();
}

export interface BriefingHour {
  time: string;
  temp: number;
  icon: string;
  pop: number;
  wet: boolean;
}

export interface BriefingWeather {
  city: string;
  summary: string;
  icon: string;
  temp: number | null;
  feels: number | null;
  lo: number;
  hi: number;
  hours: BriefingHour[];
  tip: string;
  wind: string;
  air: string;
  tomorrow: string;
}

export interface ResearchDigestItem {
  id: string;
  source: string;
  title: string;
  title_zh: string;
  summary: string;
  why: string;
  tags: string[];
  authors: string;
  venue: string;
  date: string;
  url: string;
  figure: string | null;
}

export interface ResearchDigest {
  date: string;
  generated_at: string;
  field: string;
  keywords: string[];
  intro: string;
  items: ResearchDigestItem[];
}

export interface BriefingResult {
  ok: boolean;
  title: string;
  body: string;
  rest?: string;
  weather?: BriefingWeather | null;
  research?: ResearchDigest | null;
}

export interface ResearchSummary {
  summary: string;
  resume: string[];
}

export interface WeatherResult {
  city: string;
  weather: BriefingWeather;
}

export interface Adapter {
  mode: 'local' | 'remote';
  list(): Promise<Item[]>;
  create(partial: Partial<Item>): Promise<Item>;
  update(id: string, patch: Partial<Item>): Promise<Item | null>;
  remove(id: string): Promise<void>;
  capture(text: string, images?: string[]): Promise<CaptureResult>;
  transcribe(audio: string): Promise<string>;
  reparse(id: string): Promise<Item | null>;
  setBark(url: string): Promise<void>;
  getSettings(): Promise<Record<string, string>>;
  setSettings(patch: Record<string, string>): Promise<void>;
  testPush(): Promise<boolean>;
  weeklyReport(): Promise<string>;
  dreamSummary(): Promise<string>;
  researchSummary(force?: boolean): Promise<ResearchSummary>;
  researchDigest(force?: boolean): Promise<ResearchDigest | null>;
  pushResearchDigest(): Promise<{ ok: boolean; digest?: ResearchDigest } | null>;
  sendBriefing(): Promise<BriefingResult | null>;
  briefingPreview(): Promise<BriefingResult | null>;
  weather(fresh?: boolean): Promise<WeatherResult | null>;
}

const KINDS = new Set(['task', 'memo', 'expense', 'income', 'shop', 'workout', 'dream', 'research']);

function fmtEx(e: Exercise): string {
  let s = e.name;
  if (e.weight != null) s += ` ${e.weight}kg`;
  if (e.sets != null) s += ` ${e.sets} 组`;
  if (e.reps != null) s += e.sets != null ? ` × ${e.reps} 次` : ` ${e.reps} 个`;
  return s;
}

function normalize(partial: Partial<Item>): Item {
  return {
    id: partial.id || uid(),
    kind: KINDS.has(partial.kind || '') ? (partial.kind as Item['kind']) : 'task',
    title: (partial.title || '').trim() || '未命名',
    note: partial.note ?? null,
    due_at: partial.due_at ?? null,
    remind_at: partial.remind_at ?? null,
    status: partial.status === 'done' ? 'done' : 'open',
    tags: Array.isArray(partial.tags) ? partial.tags.filter(Boolean).slice(0, 8) : [],
    priority: partial.priority ?? 0,
    amount: typeof partial.amount === 'number' && partial.amount > 0 ? partial.amount : null,
    duration:
      typeof partial.duration === 'number' && partial.duration > 0 && partial.duration <= 1440
        ? Math.round(partial.duration)
        : null,
    distance:
      typeof partial.distance === 'number' && partial.distance > 0 && partial.distance <= 2000000
        ? Math.round(partial.distance)
        : null,
    exercises: Array.isArray(partial.exercises) && partial.exercises.length
      ? partial.exercises
          .slice(0, 40)
          .filter((e) => e && typeof e.name === 'string' && e.name.trim())
          .map((e) => ({
            name: e.name.trim().slice(0, 60),
            weight:
              typeof e.weight === 'number' && e.weight > 0 && e.weight < 2000
                ? Math.round(e.weight * 10) / 10
                : null,
            sets:
              typeof e.sets === 'number' && Number.isInteger(e.sets) && e.sets > 0 && e.sets <= 100
                ? e.sets
                : null,
            reps:
              typeof e.reps === 'number' && Number.isInteger(e.reps) && e.reps > 0 && e.reps <= 500
                ? e.reps
                : null,
          }))
      : null,
    link: partial.link ?? null,
    photo: partial.photo ?? null,
    raw_input: partial.raw_input ?? null,
    source: partial.source ?? null,
    notified: partial.notified ?? false,
    created_at: partial.created_at || nowIso(),
    updated_at: partial.updated_at ?? nowIso(),
    completed_at: partial.completed_at ?? null,
  };
}

export class LocalAdapter implements Adapter {
  mode = 'local' as const;

  private read(): Item[] {
    try {
      const raw = localStorage.getItem(LS_KEY);
      return raw ? (JSON.parse(raw) as Item[]) : [];
    } catch {
      return [];
    }
  }

  private write(items: Item[]) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(items));
    } catch {
      /* storage full */
    }
  }

  async list(): Promise<Item[]> {
    return this.read().sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async create(partial: Partial<Item>): Promise<Item> {
    const item = normalize({ ...partial, id: uid(), created_at: nowIso(), source: partial.source || 'local' });
    const all = this.read();
    all.unshift(item);
    this.write(all);
    return item;
  }

  async update(id: string, patch: Partial<Item>): Promise<Item | null> {
    const all = this.read();
    const i = all.findIndex((x) => x.id === id);
    if (i < 0) return null;
    all[i] = { ...all[i], ...patch, updated_at: nowIso() };
    this.write(all);
    return all[i];
  }

  async remove(id: string): Promise<void> {
    this.write(this.read().filter((x) => x.id !== id));
  }

  async capture(text: string, images?: string[]): Promise<CaptureResult> {
    const imgs = (images || []).filter(Boolean).slice(0, 4);
    const drafts = parseDrafts(text || '');
    if (!drafts.length && !imgs.length) throw new Error('没有识别到内容');
    if (!drafts.length && imgs.length) {
      drafts.push({
        kind: 'memo',
        title: '随手拍',
        note: null,
        due_at: null,
        remind_at: null,
        tags: [],
        priority: 0,
        amount: null,
        duration: null,
        distance: null,
        exercises: null,
        link: null,
      });
    }
    const items: Item[] = [];
    const createdIds: string[] = [];
    const mergedNames: string[] = [];
    const newGymNames: string[] = [];
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      if (d.kind === 'workout' && d.exercises?.length) {
        const dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        const session = this.read()
          .filter(
            (x) =>
              x.kind === 'workout' &&
              x.exercises?.length &&
              new Date(x.due_at || x.created_at).getTime() >= dayStart.getTime()
          )
          .sort((a, b) => (b.due_at || b.created_at).localeCompare(a.due_at || a.created_at))[0];
        if (session) {
          const merged = await this.update(session.id, {
            exercises: [...(session.exercises || []), ...d.exercises],
          });
          if (merged) {
            items.push(merged);
            for (const e of d.exercises) mergedNames.push(fmtEx(e));
            continue;
          }
        }
      }
      const created = await this.create({
        ...d,
        raw_input: text,
        photo: i === 0 && imgs.length ? imgs[0] : null,
      });
      if (d.kind === 'workout' && d.exercises && d.exercises.length > 1) {
        newGymNames.push(...d.exercises.map(fmtEx));
      }
      createdIds.push(created.id);
      items.push(created);
    }
    const reply = mergedNames.length
      ? `已加进今天的健身：${mergedNames.join('、')}`
      : newGymNames.length
        ? `已记下今天的健身：${newGymNames.join('、')}`
        : items.length === 1
          ? (() => {
              const it = items[0];
              const label =
                it.kind === 'dream'
                  ? '梦'
                  : it.kind === 'research'
                    ? '科研进展'
                    : it.kind === 'income'
                      ? it.tags[0] === '存款'
                        ? '存款'
                        : '收入'
                      : it.kind === 'expense'
                        ? '支出'
                        : it.kind === 'task'
                          ? '任务'
                          : it.kind === 'shop'
                            ? '购物'
                            : it.kind === 'workout'
                              ? '运动'
                              : '备忘';
              const money =
                (it.kind === 'expense' || it.kind === 'income') && it.amount != null
                  ? ` ¥${fmtMoney(it.amount)}`
                  : '';
              const when = it.due_at ? ` · ${fmtDue(it.due_at)}` : '';
              return `已记为${label}：${it.title}${money}${when}`;
            })()
          : `已记下 ${items.length} 项：${items.slice(0, 3).map((i) => i.title).join('、')}${items.length > 3 ? ' 等' : ''}`;
    return { reply, items, created: createdIds };
  }

  async transcribe(): Promise<string> {
    throw new Error('演示模式不能语音识别，先连接 Supabase');
  }

  async reparse(id: string): Promise<Item | null> {
    const cur = this.read().find((x) => x.id === id);
    if (!cur) return null;
    const raw = String(cur.raw_input || cur.title || '').trim();
    const drafts = parseDrafts(raw);
    const d = drafts[0];
    if (!d) throw new Error('没能从原文里解析出内容');
    return this.update(id, { ...(d as Partial<Item>) });
  }

  async setBark(): Promise<void> {
    /* demo mode has no push */
  }

  async getSettings(): Promise<Record<string, string>> {
    return {};
  }

  async setSettings(): Promise<void> {
    /* demo mode has no settings */
  }

  async testPush(): Promise<boolean> {
    return false;
  }

  async sendBriefing(): Promise<BriefingResult | null> {
    return null;
  }

  async briefingPreview(): Promise<BriefingResult | null> {
    return null;
  }

  async weather(): Promise<WeatherResult | null> {
    return null;
  }

  async weeklyReport(): Promise<string> {
    const items = this.read();
    const since = Date.now() - 7 * 864e5;
    const recent = (i: Item) => new Date(i.due_at || i.created_at).getTime() >= since;
    const created = items.filter((i) => new Date(i.created_at).getTime() >= since).length;
    const done = items.filter(
      (i) => i.status === 'done' && i.completed_at && new Date(i.completed_at).getTime() >= since
    ).length;
    const spend = items
      .filter((i) => i.kind === 'expense' && recent(i))
      .reduce((s, i) => s + (i.amount || 0), 0);
    const workouts = items.filter((i) => i.kind === 'workout' && recent(i));
    const mins = workouts.reduce((s, i) => s + (i.duration || 0), 0);
    return `本周记下 ${created} 条，完成 ${done} 件事，花了 ¥${fmtMoney(spend) || 0}${
      workouts.length
        ? mins > 0
          ? `，运动 ${workouts.length} 次共 ${mins} 分钟`
          : `，运动 ${workouts.length} 次`
        : '，还没有运动记录'
    }。这是演示模式的简版周报，连上云端后由 AI 生成完整回顾。`;
  }

  async dreamSummary(): Promise<string> {
    const dreams = this.read()
      .filter((i) => i.kind === 'dream')
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (!dreams.length) return '';
    const latest = dreams[0];
    const dayOf = (iso: string) => {
      const d = new Date(iso);
      return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    };
    const days = new Set(dreams.map((d) => dayOf(d.created_at))).size;
    const tagCount = new Map<string, number>();
    for (const d of dreams) {
      for (const t of d.tags || []) tagCount.set(t, (tagCount.get(t) || 0) + 1);
    }
    const top = [...tagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
    return `最近记下了 ${dreams.length} 个梦，分布在 ${days} 天里。最新一个是「${latest.title}」。${
      top.length ? `常出现的主题：${top.join('、')}。` : ''
    }这是演示模式的简版小结，连上云端后由 AI 帮你把反复出现的场景、人物和情绪串起来。`;
  }
  async researchSummary(): Promise<ResearchSummary> {
    const logs = this.read()
      .filter((i) => i.kind === 'research')
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (!logs.length) return { summary: '', resume: [] };
    const dayOf = (iso: string) => {
      const d = new Date(iso);
      return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    };
    const days = new Set(logs.map((l) => dayOf(l.created_at))).size;
    const tagCount = new Map<string, number>();
    for (const l of logs) {
      for (const t of l.tags || []) tagCount.set(t, (tagCount.get(t) || 0) + 1);
    }
    const top = [...tagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
    const summary = `最近记下 ${logs.length} 条科研进展，分布在 ${days} 天里。最新一条是「${logs[0].title}」。${
      top.length ? `涉及方向：${top.join('、')}。` : ''
    }这是演示模式的简版小结，连上云端后由 AI 按主题总结并提炼简历素材。`;
    const seen = new Set<string>();
    const resume: string[] = [];
    for (const l of logs) {
      const t = l.title.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      resume.push(t.slice(0, 40));
      if (resume.length >= 6) break;
    }
    return { summary, resume };
  }

  async researchDigest(): Promise<ResearchDigest | null> {
    return null;
  }

  async pushResearchDigest(): Promise<{ ok: boolean; digest?: ResearchDigest } | null> {
    return null;
  }
}

export class RemoteAdapter implements Adapter {
  mode = 'remote' as const;

  constructor(private url: string, private token: string) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const base = this.url.replace(/\/+$/, '');
    let res: Response;
    try {
      res = await fetch(`${base}/functions/v1/api${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.token}`,
          ...(init.headers || {}),
        },
      });
    } catch {
      const err = new Error('连不上后端：请检查「项目地址」是否为 https://xxxx.supabase.co，以及网络') as Error & {
        network?: boolean;
      };
      err.network = true;
      throw err;
    }
    if (!res.ok) {
      let msg = `请求失败 (${res.status})`;
      try {
        const j = (await res.json()) as { error?: string };
        if (j?.error) msg = j.error;
      } catch {
        /* non json */
      }
      throw new Error(msg);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  list(): Promise<Item[]> {
    return this.req<Item[]>('/items');
  }

  create(partial: Partial<Item>): Promise<Item> {
    return this.req<Item>('/items', { method: 'POST', body: JSON.stringify(partial) });
  }

  update(id: string, patch: Partial<Item>): Promise<Item> {
    return this.req<Item>(`/items/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  }

  remove(id: string): Promise<void> {
    return this.req<void>(`/items/${id}`, { method: 'DELETE' });
  }

  capture(text: string, images?: string[]): Promise<CaptureResult> {
    const imgs = (images || []).filter(Boolean).slice(0, 4);
    return this.req<CaptureResult>('/capture', {
      method: 'POST',
      body: JSON.stringify(imgs.length ? { text, images: imgs } : { text }),
    });
  }

  async transcribe(audio: string): Promise<string> {
    const r = await this.req<{ text?: string }>('/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audio }),
    });
    return typeof r?.text === 'string' ? r.text : '';
  }

  reparse(id: string): Promise<Item | null> {
    return this.req<Item>(`/items/${encodeURIComponent(id)}/reparse`, { method: 'POST', body: JSON.stringify({}) });
  }

  async setBark(url: string): Promise<void> {
    await this.setSettings({ bark_url: url });
  }

  getSettings(): Promise<Record<string, string>> {
    return this.req<Record<string, string>>('/settings');
  }

  setSettings(patch: Record<string, string>): Promise<void> {
    return this.req<void>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
  }

  async testPush(): Promise<boolean> {
    const r = await this.req<{ ok: boolean }>('/test-push', { method: 'POST', body: JSON.stringify({}) });
    return !!r?.ok;
  }

  async weeklyReport(): Promise<string> {
    const r = await this.req<{ text?: string }>('/report');
    return r?.text || '';
  }

  async dreamSummary(): Promise<string> {
    const r = await this.req<{ text?: string }>('/dream-summary');
    return r?.text || '';
  }

  async researchSummary(force = false): Promise<ResearchSummary> {
    const r = await this.req<{ summary?: string; resume?: string[] }>(
      `/research-summary${force ? '?force=1' : ''}`
    );
    return {
      summary: typeof r?.summary === 'string' ? r.summary : '',
      resume: Array.isArray(r?.resume)
        ? r.resume.filter((x) => typeof x === 'string' && x.trim()).slice(0, 8)
        : [],
    };
  }

  async briefingPreview(): Promise<BriefingResult | null> {
    const r = await this.req<{
      title?: string;
      body?: string;
      rest?: string;
      weather?: BriefingWeather | null;
      research?: ResearchDigest | null;
    }>('/briefing');
    return {
      ok: true,
      title: r?.title || '',
      body: r?.body || '',
      rest: r?.rest || '',
      weather: r?.weather ?? null,
      research: r?.research ?? null,
    };
  }

  async weather(fresh = false): Promise<WeatherResult | null> {
    const r = await this.req<{ city?: string; weather?: BriefingWeather }>(
      `/weather${fresh ? '?fresh=1' : ''}`
    );
    if (!r?.weather) return null;
    return { city: r.city || r.weather.city || '', weather: r.weather };
  }

  researchDigest(force = false): Promise<ResearchDigest | null> {
    return this.req<ResearchDigest>(`/research-digest${force ? '?force=1' : ''}`);
  }

  pushResearchDigest(): Promise<{ ok: boolean; digest?: ResearchDigest } | null> {
    return this.req<{ ok: boolean; digest?: ResearchDigest }>('/research-digest/push', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async sendBriefing(): Promise<BriefingResult | null> {
    const r = await this.req<{
      ok?: boolean;
      title?: string;
      body?: string;
      rest?: string;
      weather?: BriefingWeather | null;
      research?: ResearchDigest | null;
    }>('/briefing', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return {
      ok: !!r?.ok,
      title: r?.title || '',
      body: r?.body || '',
      rest: r?.rest || '',
      weather: r?.weather ?? null,
      research: r?.research ?? null,
    };
  }
}

export function makeAdapter(cfg: Config): Adapter {
  return cfg.url && cfg.token ? new RemoteAdapter(cfg.url, cfg.token) : new LocalAdapter();
}
