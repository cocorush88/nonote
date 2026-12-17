import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  makeAdapter,
  type Adapter,
  type BriefingResult,
  type ResearchDigest,
  type ResearchSummary,
  type WeatherResult,
} from '../data/adapter';
import type { CaptureOutcome, Config, ExpenseTab, Item, View } from '../types';
import { emptyConfig } from '../types';
import { uid } from '../lib/uid';

const CFG_KEY = 'jot.config';
const CACHE_KEY = 'jot.cache.items';
const PENDING_KEY = 'jot.pending.captures';
const UNDO_MS = 5000;

export interface ToastAction {
  label: string;
  run: () => void;
}

interface PendingCapture {
  id: string;
  text: string;
  images?: string[];
  at: number;
}

function loadLocalConfig(): Config {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    return raw ? { ...emptyConfig, ...(JSON.parse(raw) as Partial<Config>) } : { ...emptyConfig };
  } catch {
    return { ...emptyConfig };
  }
}

function persistConfig(cfg: Config) {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore */
  }
}

function loadCachedItems(): Item[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? (arr as Item[]) : [];
  } catch {
    return [];
  }
}

function writeCachedItems(items: Item[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(items));
  } catch {
    /* quota exceeded: keep last cache */
  }
}

function loadPending(): PendingCapture[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? (arr as PendingCapture[]) : [];
  } catch {
    return [];
  }
}

function savePending(list: PendingCapture[]) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(list.map((p) => ({ ...p, images: undefined }))));
    } catch {
      /* ignore */
    }
  }
}

interface Store {
  ready: boolean;
  mode: 'local' | 'remote';
  items: Item[];
  config: Config;
  view: View;
  setView: (v: View) => void;
  expenseTab: ExpenseTab;
  setExpenseTab: (t: ExpenseTab) => void;
  openExpenses: (tab?: ExpenseTab) => void;
  search: string;
  setSearch: (s: string) => void;
  busy: boolean;
  syncing: boolean;
  online: boolean;
  lastSyncedAt: number | null;
  pendingCount: number;
  toastMsg: string | null;
  toastAction: ToastAction | null;
  toast: (msg: string, action?: ToastAction) => void;
  runToastAction: () => void;
  capture: (text: string, images?: string[]) => Promise<CaptureOutcome>;
  transcribe: (audio: string) => Promise<string | null>;
  undoCapture: (ids: string[]) => Promise<void>;
  toggle: (item: Item) => Promise<void>;
  updateItem: (id: string, patch: Partial<Item>) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  reparseItem: (id: string) => Promise<Item | null>;
  saveConfig: (next: Config) => Promise<void>;
  applyPush: (barkUrl: string) => Promise<boolean>;
  saveBark: (barkUrl: string) => Promise<void>;
  setNotify: (wecomUrl: string, nudgeTime: string) => Promise<void>;
  setBriefing: (briefingTime: string, briefingOn: boolean) => Promise<void>;
  sendBriefing: () => Promise<BriefingResult | null>;
  briefingPreview: () => Promise<BriefingResult | null>;
  weather: (fresh?: boolean) => Promise<WeatherResult | null>;
  weeklyReport: () => Promise<string>;
  dreamSummary: () => Promise<string>;
  researchSummary: (force?: boolean) => Promise<ResearchSummary>;
  researchDigest: (force?: boolean) => Promise<ResearchDigest | null>;
  sendResearchDigest: () => Promise<boolean>;
  refresh: () => Promise<void>;
}

const StoreCtx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(StoreCtx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<Config>(loadLocalConfig);
  const configRef = useRef<Config>(config);
  const [items, setItems] = useState<Item[]>(() => {
    const c = loadLocalConfig();
    return c.url && c.token ? loadCachedItems() : [];
  });
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setViewRaw] = useState<View>('home');
  const [expenseTab, setExpenseTab] = useState<ExpenseTab>('ledger');
  const setView = useCallback((v: View) => {
    if (v === 'expenses') setExpenseTab('ledger');
    setViewRaw(v);
  }, []);
  const openExpenses = useCallback((tab: ExpenseTab = 'ledger') => {
    setExpenseTab(tab);
    setViewRaw('expenses');
  }, []);
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [pendingCount, setPendingCount] = useState<number>(() => loadPending().length);
  const [toastState, setToastState] = useState<{ msg: string; action?: ToastAction } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const itemsRef = useRef<Item[]>([]);
  const pendingDeletesRef = useRef<Set<string>>(new Set());
  const removeTimersRef = useRef<Map<string, number>>(new Map());
  const flushingRef = useRef(false);
  const flushRef = useRef<(() => void) | null>(null);
  const pullRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const toast = useCallback((msg: string, action?: ToastAction) => {
    setToastState({ msg, action });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastState(null), action ? 6000 : 3800);
  }, []);

  const runToastAction = useCallback(() => {
    window.clearTimeout(toastTimer.current);
    setToastState((cur) => {
      const act = cur?.action;
      if (act) {
        window.setTimeout(() => {
          try {
            act.run();
          } catch {
            /* ignore */
          }
        }, 0);
      }
      return null;
    });
  }, []);

  const applyLocalConfig = useCallback((next: Config) => {
    configRef.current = next;
    setConfig(next);
    persistConfig(next);
  }, []);

  useEffect(() => {
    const bridge = window.jot;
    if (!bridge?.getConfig) return;

    const mergeRemote = (remote: {
      url?: string;
      token?: string;
      barkUrl?: string;
      wecomUrl?: string;
      nudgeTime?: string;
      briefingTime?: string;
      briefingOn?: boolean;
      theme?: 'auto' | 'light' | 'dark';
      name?: string;
    }) => {
      if (!remote) return;
      const prev = configRef.current;
      const next = { ...prev };
      for (const k of ['url', 'token', 'barkUrl', 'wecomUrl', 'nudgeTime', 'briefingTime'] as const) {
        const v = remote[k];
        if (typeof v === 'string' && v) next[k] = v;
      }
      if (typeof remote.briefingOn === 'boolean') next.briefingOn = remote.briefingOn;
      if (remote.theme === 'light' || remote.theme === 'dark' || remote.theme === 'auto') {
        next.theme = remote.theme;
      }
      if (typeof remote.name === 'string' && remote.name.trim()) next.name = remote.name.trim();
      applyLocalConfig(next);
    };

    bridge.getConfig().then(mergeRemote).catch(() => {});
    const off = bridge.onConfigChanged?.(mergeRemote);
    return () => off?.();
  }, [applyLocalConfig]);

  const adapter = useMemo<Adapter>(() => makeAdapter(config), [config.url, config.token]);
  const adapterRef = useRef(adapter);
  useEffect(() => {
    adapterRef.current = adapter;
  }, [adapter]);

  const mergeRemoteSettings = useCallback(
    (remote: Record<string, string>) => {
      if (!remote) return;
      const prev = configRef.current;
      const next = { ...prev };
      if (typeof remote.user_name === 'string' && remote.user_name.trim()) {
        next.name = remote.user_name.trim().slice(0, 20);
      }
      if (typeof remote.monthly_budget === 'string') {
        const b = Number(remote.monthly_budget);
        next.monthlyBudget =
          remote.monthly_budget.trim() && Number.isFinite(b) && b > 0 ? String(Math.round(b * 100) / 100) : '';
      }
      if (typeof remote.briefing_city === 'string' && remote.briefing_city.trim()) {
        next.briefingCity = remote.briefing_city.trim();
      }
      if (typeof remote.research_field === 'string') {
        next.researchField = remote.research_field.replace(/\s+/g, ' ').trim().slice(0, 80);
      }
      for (const [key, field] of [
        ['briefing_weather_on', 'briefingWeatherOn'],
        ['briefing_news_on', 'briefingNewsOn'],
        ['briefing_plan_on', 'briefingPlanOn'],
        ['briefing_research_on', 'briefingResearchOn'],
      ] as const) {
        const v = remote[key];
        if (v === '0') next[field] = false;
        else if (v === '1') next[field] = true;
      }
      if (typeof remote.daily_nudge_time === 'string' && /^\d{2}:\d{2}$/.test(remote.daily_nudge_time)) {
        next.nudgeTime = remote.daily_nudge_time;
      }
      if (typeof remote.daily_briefing_time === 'string' && /^\d{2}:\d{2}$/.test(remote.daily_briefing_time)) {
        next.briefingTime = remote.daily_briefing_time;
      }
      if (remote.daily_briefing_enabled === '0') next.briefingOn = false;
      else if (remote.daily_briefing_enabled === '1') next.briefingOn = true;
      if (JSON.stringify(next) !== JSON.stringify(prev)) applyLocalConfig(next);
    },
    [applyLocalConfig]
  );

  useEffect(() => {
    if (config.url && config.token) writeCachedItems(items);
  }, [items, config.url, config.token]);

  const mergeItems = useCallback((prev: Item[], add: Item[]) => {
    const byId = new Map(add.map((a) => [a.id, a]));
    const merged = prev.map((p) => byId.get(p.id) ?? p);
    const ids = new Set(prev.map((p) => p.id));
    return [...add.filter((a) => !ids.has(a.id)), ...merged];
  }, []);

  const pull = useCallback(
    async (opts: { manual?: boolean } = {}) => {
      const a = adapterRef.current;
      setSyncing(true);
      try {
        const list = await a.list();
        setItems(list.filter((x) => !pendingDeletesRef.current.has(x.id)));
        setLastSyncedAt(Date.now());
        setOnline(true);
        if (a.mode === 'remote') flushRef.current?.();
        if (opts.manual) toast('已同步');
      } catch (e) {
        const err = e as Error & { network?: boolean };
        if (err.network) setOnline(false);
        if (opts.manual) toast(err?.message || '刷新失败');
      } finally {
        setSyncing(false);
      }
    },
    [toast]
  );
  useEffect(() => {
    pullRef.current = pull;
  }, [pull]);

  const flushPending = useCallback(async () => {
    const a = adapterRef.current;
    if (a.mode !== 'remote' || flushingRef.current) return;
    const queue = loadPending();
    if (!queue.length) return;
    flushingRef.current = true;
    try {
      const added: Item[] = [];
      let handled = 0;
      for (let i = 0; i < queue.length; i++) {
        const p = queue[i];
        try {
          const r = await a.capture(p.text, p.images);
          added.push(...r.items);
          handled = i + 1;
        } catch (e) {
          const err = e as Error & { network?: boolean };
          if (err.network) break;
          handled = i + 1;
        }
        const rest = queue.slice(handled);
        savePending(rest);
        setPendingCount(rest.length);
      }
      if (handled > 0) {
        const rest = queue.slice(handled);
        savePending(rest);
        setPendingCount(rest.length);
      }
      if (added.length) {
        setItems((prev) => mergeItems(prev, added));
        toast(`已自动补记 ${added.length} 条离线记录`);
        pullRef.current?.();
      }
    } finally {
      flushingRef.current = false;
    }
  }, [mergeItems, toast]);
  useEffect(() => {
    flushRef.current = flushPending;
  }, [flushPending]);

  useEffect(() => {
    let alive = true;
    setReady(false);
    if (adapter.mode === 'remote') setSyncing(true);
    adapter
      .list()
      .then((list) => {
        if (!alive) return;
        setItems(list.filter((x) => !pendingDeletesRef.current.has(x.id)));
        setLastSyncedAt(Date.now());
        setOnline(true);
        if (adapter.mode === 'remote') flushRef.current?.();
      })
      .catch((err: Error & { network?: boolean }) => {
        if (!alive) return;
        if (err.network) setOnline(false);
        toast(err?.message || '连接失败');
      })
      .finally(() => {
        if (!alive) return;
        setReady(true);
        setSyncing(false);
      });
    if (adapter.mode === 'remote') {
      adapter
        .getSettings()
        .then((remote) => {
          if (alive) mergeRemoteSettings(remote);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [adapter, toast, mergeRemoteSettings]);

  useEffect(() => {
    if (adapter.mode !== 'remote') return;
    let alive = true;
    const timer = window.setInterval(() => {
      if (alive && document.visibilityState === 'visible') pullRef.current?.();
    }, 15000);
    const onVis = () => {
      if (document.visibilityState === 'visible') pullRef.current?.();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [adapter]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      flushRef.current?.();
      pullRef.current?.();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = config.theme === 'dark' || (config.theme === 'auto' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', dark ? '#1C1C1E' : '#F5F5F7');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [config.theme]);

  const refresh = useCallback(async () => {
    await pull({ manual: true });
  }, [pull]);

  const capture = useCallback(
    async (text: string, images?: string[]): Promise<CaptureOutcome> => {
      const t = text.trim();
      const imgs = (images || []).filter(Boolean).slice(0, 4);
      if (!t && !imgs.length) return { reply: '', items: [] };
      setBusy(true);
      try {
        const r = await adapterRef.current.capture(t, imgs);
        setItems((prev) => mergeItems(prev, r.items));
        setLastSyncedAt(Date.now());
        setOnline(true);
        if (adapterRef.current.mode === 'remote') pullRef.current?.();
        return { reply: r.reply || `已记下 ${r.items.length} 项`, items: r.items, created: r.created };
      } catch (e) {
        const err = e as Error & { network?: boolean };
        if (adapterRef.current.mode === 'remote' && err.network) {
          const localId = uid();
          const queue = loadPending();
          queue.push({ id: localId, text: t, images: imgs.length ? imgs : undefined, at: Date.now() });
          savePending(queue);
          setPendingCount(queue.length);
          setOnline(false);
          return {
            reply: '现在连不上云端，这条已存在本机，联网后会自动补记',
            items: [],
            queued: true,
            localId,
          };
        }
        toast(err?.message || '这条没记上，再试一次');
        throw e;
      } finally {
        setBusy(false);
      }
    },
    [mergeItems, toast]
  );

  const transcribe = useCallback(
    async (audio: string): Promise<string | null> => {
      const a = adapterRef.current;
      if (a.mode !== 'remote') {
        toast('语音输入要先连接 Supabase（设置里填项目地址和令牌）');
        return null;
      }
      try {
        const text = (await a.transcribe(audio)).trim();
        if (!text) {
          toast('没听清，再说一次试试');
          return null;
        }
        return text;
      } catch (e) {
        const err = e as Error & { network?: boolean };
        const msg = err?.message || '语音识别失败，再试一次';
        if (msg === 'not found' || msg === '请求失败 (404)') {
          toast('后端还没有语音接口：把最新的 api/index.ts 部署到 Supabase 后再试');
        } else if (err?.network) {
          toast('连不上后端，等联网后再试');
        } else {
          toast(msg);
        }
        return null;
      }
    },
    [toast]
  );

  const undoCapture = useCallback(
    async (ids: string[]) => {
      const targets = ids.filter(Boolean);
      if (!targets.length) return;
      const idSet = new Set(targets);
      const prev = itemsRef.current.filter((x) => idSet.has(x.id));
      setItems((list) => list.filter((x) => !idSet.has(x.id)));
      try {
        await Promise.all(targets.map((id) => adapterRef.current.remove(id)));
        toast('已撤销这次记录');
      } catch (e) {
        setItems((list) => [...prev.filter((p) => !list.some((x) => x.id === p.id)), ...list]);
        toast((e as Error)?.message || '撤销失败');
      }
    },
    [toast]
  );

  const toggle = useCallback(
    async (it: Item) => {
      const next = it.status === 'open' ? 'done' : 'open';
      const patch: Partial<Item> = {
        status: next,
        completed_at: next === 'done' ? new Date().toISOString() : null,
      };
      setItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, ...patch } : x)));
      try {
        const saved = await adapterRef.current.update(it.id, patch);
        if (saved) setItems((prev) => prev.map((x) => (x.id === it.id ? saved : x)));
      } catch (e) {
        setItems((prev) => prev.map((x) => (x.id === it.id ? it : x)));
        toast((e as Error)?.message || '操作失败');
      }
    },
    [toast]
  );

  const updateItem = useCallback(
    async (id: string, patch: Partial<Item>) => {
      const prev = itemsRef.current.find((x) => x.id === id);
      setItems((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
      try {
        const saved = await adapterRef.current.update(id, patch);
        if (saved) setItems((list) => list.map((x) => (x.id === id ? saved : x)));
      } catch (e) {
        if (prev) setItems((list) => list.map((x) => (x.id === id ? prev : x)));
        toast((e as Error)?.message || '保存失败');
        throw e;
      }
    },
    [toast]
  );

  const removeItem = useCallback(
    async (id: string) => {
      const prev = itemsRef.current.find((x) => x.id === id);
      if (!prev) return;
      pendingDeletesRef.current.add(id);
      setItems((list) => list.filter((x) => x.id !== id));
      const timer = window.setTimeout(() => {
        removeTimersRef.current.delete(id);
        adapterRef.current
          .remove(id)
          .catch((e) => {
            pendingDeletesRef.current.delete(id);
            setItems((list) => (list.some((x) => x.id === id) ? list : [prev, ...list]));
            toast((e as Error)?.message || '删除失败');
          })
          .finally(() => {
            pendingDeletesRef.current.delete(id);
          });
      }, UNDO_MS);
      removeTimersRef.current.set(id, timer);
      toast('已删除，5 秒内可撤销', {
        label: '撤销',
        run: () => {
          const tm = removeTimersRef.current.get(id);
          if (tm) {
            window.clearTimeout(tm);
            removeTimersRef.current.delete(id);
          }
          pendingDeletesRef.current.delete(id);
          setItems((list) => (list.some((x) => x.id === id) ? list : [prev, ...list]));
        },
      });
    },
    [toast]
  );

  const reparseItem = useCallback(
    async (id: string): Promise<Item | null> => {
      try {
        const saved = await adapterRef.current.reparse(id);
        if (saved) setItems((list) => list.map((x) => (x.id === id ? saved : x)));
        toast('已按原文重新解析');
        return saved;
      } catch (e) {
        toast((e as Error)?.message || '重新解析失败');
        throw e;
      }
    },
    [toast]
  );

  const saveConfig = useCallback(
    async (next: Config) => {
      const prev = configRef.current;
      applyLocalConfig(next);
      try {
        await window.jot?.setConfig?.(next);
      } catch {
        /* ignore */
      }
      const a = adapterRef.current;
      if (a.mode !== 'remote') return;
      const patch: Record<string, string> = {};
      if (next.name !== prev.name) patch.user_name = next.name.trim().slice(0, 20);
      if (next.monthlyBudget !== prev.monthlyBudget) patch.monthly_budget = next.monthlyBudget;
      if (next.briefingCity !== prev.briefingCity) patch.briefing_city = next.briefingCity;
      if (next.briefingWeatherOn !== prev.briefingWeatherOn) {
        patch.briefing_weather_on = next.briefingWeatherOn ? '1' : '0';
      }
      if (next.briefingNewsOn !== prev.briefingNewsOn) patch.briefing_news_on = next.briefingNewsOn ? '1' : '0';
      if (next.briefingPlanOn !== prev.briefingPlanOn) patch.briefing_plan_on = next.briefingPlanOn ? '1' : '0';
      if (next.briefingResearchOn !== prev.briefingResearchOn) {
        patch.briefing_research_on = next.briefingResearchOn ? '1' : '0';
      }
      if (next.researchField !== prev.researchField) {
        patch.research_field = next.researchField.replace(/\s+/g, ' ').trim().slice(0, 80);
      }
      if (!Object.keys(patch).length) return;
      try {
        await a.setSettings(patch);
      } catch (e) {
        toast(`设置已存在本机，但同步到云端失败：${(e as Error)?.message || '网络错误'}`);
      }
    },
    [applyLocalConfig, toast]
  );

  const applyPush = useCallback(
    async (barkUrl: string) => {
      const a = adapterRef.current;
      if (a.mode !== 'remote') {
        toast('演示模式不能推送，先连接 Supabase');
        return false;
      }
      try {
        await a.setBark(barkUrl.trim());
        const ok = await a.testPush();
        toast(ok ? '测试推送已发送，看看手机' : '推送没发出去，检查 Bark 链接 / 企业微信 webhook');
        return ok;
      } catch (e) {
        toast((e as Error)?.message || '推送失败');
        return false;
      }
    },
    [toast]
  );

  const saveBark = useCallback(
    async (barkUrl: string) => {
      const a = adapterRef.current;
      if (a.mode !== 'remote') {
        toast('演示模式不能推送，先连接 Supabase');
        return;
      }
      try {
        await a.setBark(barkUrl.trim());
        toast('Bark 已保存，到点会推到这里');
      } catch (e) {
        toast((e as Error)?.message || '保存失败');
        throw e;
      }
    },
    [toast]
  );

  const setNotify = useCallback(
    async (wecomUrl: string, nudgeTime: string) => {
      const a = adapterRef.current;
      if (a.mode !== 'remote') {
        toast('演示模式不能设置每日提醒，先连接 Supabase');
        return;
      }
      try {
        await a.setSettings({ wecom_url: wecomUrl.trim(), daily_nudge_time: nudgeTime });
        toast('每日提醒设置已保存');
      } catch (e) {
        toast((e as Error)?.message || '保存失败');
        throw e;
      }
    },
    [toast]
  );

  const setBriefing = useCallback(
    async (briefingTime: string, briefingOn: boolean) => {
      const a = adapterRef.current;
      if (a.mode !== 'remote') {
        toast('演示模式不能设置每日简报，先连接 Supabase');
        return;
      }
      try {
        await a.setSettings({
          daily_briefing_time: briefingTime,
          daily_briefing_enabled: briefingOn ? '1' : '0',
        });
        toast(briefingOn ? '每日简报已开启，明早见' : '每日简报已关闭');
      } catch (e) {
        toast((e as Error)?.message || '保存失败');
        throw e;
      }
    },
    [toast]
  );

  const sendBriefing = useCallback(async (): Promise<BriefingResult | null> => {
    const a = adapterRef.current;
    if (a.mode !== 'remote') {
      toast('演示模式不能推送，先连接 Supabase');
      return null;
    }
    try {
      const r = await a.sendBriefing();
      if (r?.ok) {
        toast('简报已发出，看看手机');
        return r;
      }
      toast('简报没发出去，检查 Bark 链接 / 企业微信 webhook');
      return null;
    } catch (e) {
      toast((e as Error)?.message || '简报生成失败');
      return null;
    }
  }, [toast]);

  const briefingPreview = useCallback(async (): Promise<BriefingResult | null> => {
    const a = adapterRef.current;
    if (a.mode !== 'remote') {
      toast('演示模式不能预览晨报，先连接 Supabase');
      return null;
    }
    try {
      return await a.briefingPreview();
    } catch (e) {
      toast((e as Error)?.message || '晨报预览生成失败');
      return null;
    }
  }, [toast]);

  const weather = useCallback(async (fresh = false): Promise<WeatherResult | null> => {
    try {
      return await adapterRef.current.weather(fresh);
    } catch {
      return null;
    }
  }, []);

  const weeklyReport = useCallback(async () => adapterRef.current.weeklyReport(), []);
  const dreamSummary = useCallback(async () => adapterRef.current.dreamSummary(), []);
  const researchSummary = useCallback(async (force = false) => adapterRef.current.researchSummary(force), []);
  const researchDigest = useCallback(
    async (force = false): Promise<ResearchDigest | null> => adapterRef.current.researchDigest(force),
    []
  );
  const sendResearchDigest = useCallback(async (): Promise<boolean> => {
    const a = adapterRef.current;
    if (a.mode !== 'remote') {
      toast('演示模式不能推送，先连接 Supabase');
      return false;
    }
    try {
      const r = await a.pushResearchDigest();
      if (r?.ok) {
        toast('科研速报已发到手机');
        return true;
      }
      toast('速报没发出去，检查 Bark 链接 / 企业微信 webhook');
      return false;
    } catch (e) {
      toast((e as Error)?.message || '科研速报推送失败');
      return false;
    }
  }, [toast]);

  const value = useMemo<Store>(
    () => ({
      ready,
      mode: adapter.mode,
      items,
      config,
      view,
      setView,
      expenseTab,
      setExpenseTab,
      openExpenses,
      search,
      setSearch,
      busy,
      syncing,
      online,
      lastSyncedAt,
      pendingCount,
      toastMsg: toastState?.msg ?? null,
      toastAction: toastState?.action ?? null,
      toast,
      runToastAction,
      capture,
      transcribe,
      undoCapture,
      toggle,
      updateItem,
      removeItem,
      reparseItem,
      saveConfig,
      applyPush,
      saveBark,
      setNotify,
      setBriefing,
      sendBriefing,
      briefingPreview,
      weather,
      weeklyReport,
      dreamSummary,
      researchSummary,
      researchDigest,
      sendResearchDigest,
      refresh,
    }),
    [ready, adapter.mode, items, config, view, setView, expenseTab, openExpenses, search, busy, syncing, online, lastSyncedAt, pendingCount, toastState, toast, runToastAction, capture, transcribe, undoCapture, toggle, updateItem, removeItem, reparseItem, saveConfig, applyPush, saveBark, setNotify, setBriefing, sendBriefing, briefingPreview, weather, weeklyReport, dreamSummary, researchSummary, researchDigest, sendResearchDigest, refresh]
  );

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
