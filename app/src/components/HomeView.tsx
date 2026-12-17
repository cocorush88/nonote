import { useEffect, useState, type CSSProperties } from 'react';
import { useStore } from '../data/store';
import type { BriefingWeather } from '../data/adapter';
import type { Item } from '../types';
import { dayjs } from '../lib/date';
import { CaptureBox } from './CaptureBox';
import { ItemRow } from './ItemRow';
import { Icon } from './Icons';
import { WeatherWidget } from './WeatherWidget';
import { SyncButton } from './SyncButton';

const REPORT_KEY = 'jot.weekly';
const WEATHER_KEY = 'jot.weather';
const WEATHER_TTL = 30 * 60 * 1000;

interface WeatherCache {
  at: number;
  city: string;
  weather: BriefingWeather;
}

function writeCache(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

function readWeatherCache(): WeatherCache | null {
  try {
    const raw = localStorage.getItem(WEATHER_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as WeatherCache;
    if (!j || typeof j.at !== 'number' || typeof j.city !== 'string' || !j.weather) return null;
    if (!Array.isArray(j.weather.hours)) return null;
    return j;
  } catch {
    return null;
  }
}

function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 11) return '早上好';
  if (hour >= 11 && hour < 13) return '中午好';
  if (hour >= 13 && hour < 18) return '下午好';
  if (hour >= 18 && hour < 23) return '晚上好';
  return '夜深了';
}

function mondayOf(d = dayjs()): string {
  return d.subtract((d.day() + 6) % 7, 'day').format('YYYY-MM-DD');
}

function readReport(week: string): string {
  try {
    const raw = localStorage.getItem(REPORT_KEY);
    if (!raw) return '';
    const j = JSON.parse(raw) as { week?: string; text?: string };
    return j.week === week && j.text ? j.text : '';
  } catch {
    return '';
  }
}

export function HomeView({
  onOpen,
  onSettings,
}: {
  onOpen: (it: Item) => void;
  onSettings: () => void;
}) {
  const s = useStore();
  const now = dayjs();
  const week = mondayOf(now);

  const [report, setReport] = useState<string>(() => readReport(week));
  const [reportBusy, setReportBusy] = useState(false);

  const weatherCity = s.config.briefingCity || '北京';
  const showWeather = s.mode === 'remote' && s.config.briefingWeatherOn !== false;
  const [wx, setWx] = useState<BriefingWeather | null>(() => {
    const c = readWeatherCache();
    return c && c.city === weatherCity && Date.now() - c.at < WEATHER_TTL ? c.weather : null;
  });
  const [wxBusy, setWxBusy] = useState(false);

  useEffect(() => {
    if (!showWeather) return;
    const cached = readWeatherCache();
    if (cached && cached.city === weatherCity && Date.now() - cached.at < WEATHER_TTL) {
      setWx(cached.weather);
      return;
    }
    let alive = true;
    setWxBusy(true);
    s.weather()
      .then((r) => {
        if (!alive || !r?.weather) return;
        setWx(r.weather);
        writeCache(WEATHER_KEY, { at: Date.now(), city: weatherCity, weather: r.weather });
      })
      .finally(() => {
        if (alive) setWxBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [showWeather, weatherCity, s.weather]);

  const refreshWeather = async () => {
    if (wxBusy) return;
    setWxBusy(true);
    try {
      const r = await s.weather(true);
      if (r?.weather) {
        setWx(r.weather);
        writeCache(WEATHER_KEY, { at: Date.now(), city: weatherCity, weather: r.weather });
      } else {
        s.toast('天气暂时没取到，稍后再试');
      }
    } finally {
      setWxBusy(false);
    }
  };

  const makeReport = async () => {
    if (reportBusy) return;
    setReportBusy(true);
    try {
      const text = await s.weeklyReport();
      if (text) {
        setReport(text);
        writeCache(REPORT_KEY, { week, text });
      } else {
        s.toast('周报还没生成出来，晚点再试');
      }
    } catch (e) {
      s.toast((e as Error)?.message || '周报生成失败');
    } finally {
      setReportBusy(false);
    }
  };

  const name = s.config.name?.trim() || '朋友';
  const greet = greetingFor(now.hour());

  const endToday = now.endOf('day');
  const todayList = s.items
    .filter(
      (i) => i.status === 'open' && i.kind === 'task' && i.due_at && !dayjs(i.due_at).isAfter(endToday)
    )
    .sort((a, b) => (a.due_at || '').localeCompare(b.due_at || ''));

  const weekWorkouts = s.items.filter(
    (i) => i.kind === 'workout' && dayjs(i.due_at || i.created_at).format('YYYY-MM-DD') >= week
  );
  const weekMinutes = weekWorkouts.reduce((sum, i) => sum + (i.duration || 0), 0);
  const weekWorkoutCount = weekWorkouts.length;

  const openTasks = s.items.filter((i) => i.status === 'open' && i.kind === 'task');
  const dreamItems = s.items.filter((i) => i.kind === 'dream');
  const latestDream = dreamItems.reduce<string | null>((acc, it) => {
    const d = it.due_at || it.created_at;
    return !acc || d > acc ? d : acc;
  }, null);
  const memoCount = s.items.filter((i) => i.kind === 'memo' && i.status === 'open').length;

  return (
    <div className="home">
      <div className="home-brandrow">
        <span className="home-date">
          {now.format('M月D日')}
          <em>{now.format('dddd')}</em>
        </span>
        <span className="home-brand-tools">
          <SyncButton />
          <button className="icon-btn" onClick={onSettings} aria-label="设置">
            <Icon name="gear" size={16} />
          </button>
        </span>
      </div>

      <div className="home-center">
        <h1 className="home-greet">
          {greet}，<span>{name}</span>
        </h1>

        <div className="home-capture">
          <CaptureBox hero onOpen={onOpen} />
        </div>

        <div className="home-mods">
          <button
            className="home-mod"
            style={{ '--mod': '#0A84FF' } as CSSProperties}
            onClick={() => s.setView('tasks')}
          >
            <span className="home-mod-top">
              <span className="home-mod-icon">
                <Icon name="done" size={16} />
              </span>
              <Icon name="chevronRight" size={14} />
            </span>
            <span className="home-mod-name">任务</span>
            <span className="home-mod-meta">
              {openTasks.length
                ? `待办 ${openTasks.length} 件${todayList.length ? ` · 今天 ${todayList.length} 件` : ''}`
                : '没有待办'}
            </span>
          </button>
          <button
            className="home-mod"
            style={{ '--mod': '#FF9500' } as CSSProperties}
            onClick={() => s.setView('workout')}
          >
            <span className="home-mod-top">
              <span className="home-mod-icon">
                <Icon name="run" size={16} />
              </span>
              <Icon name="chevronRight" size={14} />
            </span>
            <span className="home-mod-name">运动</span>
            <span className="home-mod-meta">
              {weekWorkoutCount
                ? `本周 ${weekWorkoutCount} 次${weekMinutes ? ` · ${weekMinutes} 分钟` : ''}`
                : '这周还没动'}
            </span>
          </button>
          <button
            className="home-mod"
            style={{ '--mod': '#BF5AF2' } as CSSProperties}
            onClick={() => s.setView('dreams')}
          >
            <span className="home-mod-top">
              <span className="home-mod-icon">
                <Icon name="dream" size={16} />
              </span>
              <Icon name="chevronRight" size={14} />
            </span>
            <span className="home-mod-name">梦境</span>
            <span className="home-mod-meta">
              {dreamItems.length
                ? `已记 ${dreamItems.length} 条${latestDream ? ` · 最近 ${dayjs(latestDream).format('M月D日')}` : ''}`
                : '醒来记一句'}
            </span>
          </button>
          <button
            className="home-mod"
            style={{ '--mod': '#30B0C7' } as CSSProperties}
            onClick={() => s.setView('memos')}
          >
            <span className="home-mod-top">
              <span className="home-mod-icon">
                <Icon name="note" size={16} />
              </span>
              <Icon name="chevronRight" size={14} />
            </span>
            <span className="home-mod-name">备忘</span>
            <span className="home-mod-meta">{memoCount ? `${memoCount} 条想法收在这里` : '想到什么记一句'}</span>
          </button>
        </div>

        {showWeather && (
          <section className="home-weather">
            <div className="home-weather-head">
              <span className="home-weather-title">今日天气</span>
              <button
                className="home-weather-refresh"
                onClick={refreshWeather}
                disabled={wxBusy}
                aria-label="刷新天气"
              >
                {wxBusy ? <span className="spinner dark" /> : <Icon name="refresh" size={13} />}
              </button>
            </div>
            {wx ? (
              <WeatherWidget w={wx} />
            ) : (
              <div className="home-weather-skeleton">
                <span className="home-weather-city">📍 {weatherCity}</span>
                <span>{wxBusy ? '正在看窗外的天气…' : '天气暂时没取到，点右上角刷新试试'}</span>
              </div>
            )}
          </section>
        )}

        <div className="home-report">
          <div className="home-report-head">
            <span className="home-report-title">
              <Icon name="sparkles" size={14} />
              本周回顾
            </span>
            <button className="home-report-btn" onClick={makeReport} disabled={reportBusy}>
              {reportBusy ? <span className="spinner dark" /> : report ? '重新生成' : '生成周报'}
            </button>
          </div>
          {report ? (
            <p className="home-report-text">{report}</p>
          ) : (
            <p className="home-report-hint">这周记了什么、花了多少、动了几次，让 AI 说给你听</p>
          )}
        </div>
      </div>

      {todayList.length > 0 && (
        <section className="home-today">
          <div className="section-title">
            今天的安排
            <span>{todayList.length}</span>
          </div>
          <div className="card rows">
            {todayList.slice(0, 4).map((it) => (
              <ItemRow key={it.id} item={it} onOpen={onOpen} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
