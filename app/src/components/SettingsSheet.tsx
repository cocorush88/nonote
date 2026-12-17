import { useState } from 'react';
import type { Theme } from '../types';
import type { BriefingWeather, ResearchDigest } from '../data/adapter';
import { useStore } from '../data/store';
import { BRIEFING_CITIES } from '../lib/cities';
import { exportAllJson, exportMoneyCsv, exportResearchMd } from '../lib/export';
import { Icon, type IconName } from './Icons';
import { WeatherWidget } from './WeatherWidget';

type TabId = 'general' | 'sync' | 'push' | 'briefing' | 'data';

const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: 'general', label: '通用', icon: 'gear' },
  { id: 'sync', label: '同步', icon: 'refresh' },
  { id: 'push', label: '推送', icon: 'bell' },
  { id: 'briefing', label: '晨报', icon: 'today' },
  { id: 'data', label: '数据', icon: 'chart' },
];

const THEMES: { v: Theme; label: string }[] = [
  { v: 'auto', label: '跟随系统' },
  { v: 'light', label: '浅色' },
  { v: 'dark', label: '深色' },
];

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [tab, setTab] = useState<TabId>('general');
  const [url, setUrl] = useState(s.config.url);
  const [token, setToken] = useState(s.config.token);
  const [bark, setBark] = useState(s.config.barkUrl);
  const [wecom, setWecom] = useState(s.config.wecomUrl || '');
  const [nudge, setNudge] = useState(s.config.nudgeTime || '21:30');
  const [briefing, setBriefing] = useState(s.config.briefingTime || '07:30');
  const [briefingOn, setBriefingOn] = useState(s.config.briefingOn !== false);
  const [city, setCity] = useState(
    BRIEFING_CITIES.includes(s.config.briefingCity) ? s.config.briefingCity : '北京'
  );
  const [wOn, setWOn] = useState(s.config.briefingWeatherOn !== false);
  const [nOn, setNOn] = useState(s.config.briefingNewsOn !== false);
  const [pOn, setPOn] = useState(s.config.briefingPlanOn !== false);
  const [rOn, setROn] = useState(s.config.briefingResearchOn !== false);
  const [field, setField] = useState(s.config.researchField || '');
  const [briefingPreview, setBriefingPreview] = useState<{
    title: string;
    body: string;
    rest?: string;
    weather?: BriefingWeather | null;
    research?: ResearchDigest | null;
  } | null>(null);
  const [name, setName] = useState(s.config.name || '朋友');
  const [testing, setTesting] = useState(false);
  const [savingNotify, setSavingNotify] = useState(false);
  const [savingBriefing, setSavingBriefing] = useState(false);
  const [sendingBriefing, setSendingBriefing] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  const theme: Theme = s.config.theme;

  const hasResearch = s.items.some((i) => i.kind === 'research');
  const hasMoney = s.items.some((i) => i.kind === 'expense' || i.kind === 'income');

  const syncHost = (() => {
    try {
      return s.config.url ? new URL(s.config.url).host : '';
    } catch {
      return '';
    }
  })();

  const setTheme = (t: Theme) => {
    s.saveConfig({ ...s.config, theme: t });
  };

  const saveName = () => {
    const v = name.trim() || '朋友';
    setName(v);
    if (v !== s.config.name) s.saveConfig({ ...s.config, name: v });
  };

  const briefingConfig = () => ({
    ...s.config,
    briefingTime: briefing,
    briefingOn,
    briefingCity: city,
    briefingWeatherOn: wOn,
    briefingNewsOn: nOn,
    briefingPlanOn: pOn,
    briefingResearchOn: rOn,
    researchField: field.replace(/\s+/g, ' ').trim().slice(0, 80),
  });

  const saveConnection = () => {
    let u = url.trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    if (u) {
      let host = '';
      try {
        host = new URL(u).hostname;
      } catch {
        s.toast('项目地址格式不对，应形如 https://xxxx.supabase.co');
        return;
      }
      if (/(^|\.)(workers\.dev|pages\.dev|vercel\.app|netlify\.app)$/.test(host)) {
        s.toast('这是网页地址，不是后端地址：应填 https://xxxx.supabase.co');
        return;
      }
      setUrl(u);
    }
    s.saveConfig({ ...s.config, url: u, token: token.trim() });
    s.toast(u && token.trim() ? '已切换为云端模式，正在同步…' : '已切回演示模式（本地存储）');
  };

  const saveBark = async () => {
    const v = bark.trim();
    setBark(v);
    await s.saveConfig({ ...s.config, barkUrl: v });
    try {
      await s.saveBark(v);
    } catch {
      /* toast already shown */
    }
  };

  const testPush = async () => {
    setTesting(true);
    await s.saveConfig({ ...s.config, barkUrl: bark.trim() });
    await s.applyPush(bark);
    setTesting(false);
  };

  const saveBriefing = async () => {
    setSavingBriefing(true);
    try {
      await s.saveConfig(briefingConfig());
      await s.setBriefing(briefing, briefingOn);
    } catch {
      /* toast already shown */
    } finally {
      setSavingBriefing(false);
    }
  };

  const previewBriefingNow = async () => {
    if (previewing) return;
    setPreviewing(true);
    try {
      await s.saveConfig(briefingConfig());
      const r = await s.briefingPreview();
      if (r) {
        setBriefingPreview({
          title: r.title,
          body: r.body,
          rest: r.rest,
          weather: r.weather ?? null,
          research: r.research ?? null,
        });
      }
    } finally {
      setPreviewing(false);
    }
  };

  const sendBriefingNow = async () => {
    setSendingBriefing(true);
    try {
      await s.saveConfig({ ...briefingConfig(), barkUrl: bark.trim() });
      if (bark.trim()) await s.saveBark(bark).catch(() => {});
      const r = await s.sendBriefing();
      if (r)
        setBriefingPreview({
          title: r.title,
          body: r.body,
          rest: r.rest,
          weather: r.weather ?? null,
          research: r.research ?? null,
        });
    } finally {
      setSendingBriefing(false);
    }
  };

  const saveNotify = async () => {
    setSavingNotify(true);
    try {
      await s.saveConfig({ ...s.config, wecomUrl: wecom.trim(), nudgeTime: nudge });
      await s.setNotify(wecom, nudge);
    } catch {
      /* toast already shown */
    } finally {
      setSavingNotify(false);
    }
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet settings" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <div className="sheet-title">设置</div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-rail" role="tablist" aria-label="设置分类">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`settings-tab ${tab === t.id ? 'on' : ''}`}
                onClick={() => setTab(t.id)}
              >
                <Icon name={t.icon} size={16} />
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="sheet-body settings-pane" role="tabpanel">
            {tab === 'general' && (
              <>
                <div className="set-card set-profile">
                  <span className="set-avatar">{(name.trim() || '朋友').slice(0, 1).toUpperCase()}</span>
                  <label className="set-profile-main">
                    <span className="set-mini">怎么称呼你</span>
                    <input
                      className="set-name-input"
                      placeholder="比如：小夏"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onBlur={saveName}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      maxLength={24}
                    />
                  </label>
                </div>
                <p className="hint">首页和每天早晨的简报都会用这个称呼和你打招呼。</p>

                <div className="set-section-title">外观</div>
                <div className="theme-cards" role="radiogroup" aria-label="外观">
                  {THEMES.map(({ v, label }) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={theme === v}
                      aria-label={label}
                      className={`theme-card ${theme === v ? 'on' : ''}`}
                      onClick={() => setTheme(v)}
                    >
                      <span className={`theme-prev ${v}`} aria-hidden="true">
                        <i className="tp-dot" />
                        <i className="tp-line" />
                        <i className="tp-line tp-short" />
                      </span>
                      <span className="theme-label">{label}</span>
                    </button>
                  ))}
                </div>

                <div className="set-section-title">隐私与数据</div>
                <div className="set-card set-privacy">
                  <p>默认不注册账号、不上传任何内容：所有记录只存在本机浏览器（localStorage）。</p>
                  <p>
                    只有当你主动在「同步」里填写自己的 Supabase 地址与令牌后，数据才会同步到你自己的
                    Supabase 项目；推送、识图、语音转文字需自备相应服务密钥。
                  </p>
                  <p>导出的 JSON 不包含任何密钥；演示模式下的示例数据均为虚构。</p>
                  <p className="hint">反馈与问题请提开源仓库 Issues。</p>
                </div>
              </>
            )}

            {tab === 'sync' && (
              <>
                <div className={`set-status ${s.mode === 'remote' ? 'ok' : 'demo'}`}>
                  <div className="set-status-main">
                    <strong>{s.mode === 'remote' ? '云端同步已连接' : '演示模式 · 只存在本机'}</strong>
                    <span>
                      {s.mode === 'remote'
                        ? syncHost
                          ? `已连到 ${syncHost}，多台设备共享同一份数据`
                          : '多台设备共享同一份数据'
                        : '填好下面的项目地址和访问令牌，就能多端同步'}
                    </span>
                  </div>
                  <span className={`status-pill ${s.mode === 'remote' ? 'ok' : 'demo'}`}>
                    {s.mode === 'remote' ? '已连接' : '演示模式'}
                  </span>
                </div>
                <div className="set-card set-form">
                  <label className="set-field">
                    <span>项目地址</span>
                    <input
                      className="input"
                      placeholder="https://xxxx.supabase.co"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                    />
                  </label>
                  <label className="set-field">
                    <span>访问令牌</span>
                    <input
                      className="input"
                      type="password"
                      placeholder="部署 Edge Function 时设置的 API_TOKEN"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                    />
                  </label>
                  <button className="btn primary set-submit" onClick={saveConnection}>
                    保存连接
                  </button>
                </div>
                <p className="hint">
                  项目地址是 Supabase 后端的（形如 https://xxxx.supabase.co），不是你打开这个网页的地址。没连接时数据只存在本机；连接后多台电脑和手机会共享同一份数据。
                </p>
              </>
            )}

            {tab === 'push' && (
              <>
                <div className="set-section-title">Bark · 手机推送</div>
                <div className="set-card set-form">
                  <label className="set-field">
                    <span>Bark 推送地址</span>
                    <input
                      className="input"
                      placeholder="https://api.day.app/你的Key"
                      value={bark}
                      onChange={(e) => setBark(e.target.value)}
                      autoCapitalize="off"
                      spellCheck={false}
                    />
                  </label>
                  <div className="set-actions">
                    <button className="btn line" onClick={saveBark}>
                      保存
                    </button>
                    <button className="btn primary" onClick={testPush} disabled={testing || !bark.trim()}>
                      {testing ? '发送中…' : '发一条测试推送'}
                    </button>
                  </div>
                </div>
                <p className="hint">
                  手机装 Bark（免费），复制它给你的地址填这里并点「保存」（带 /title/body 的长链接也行，会自动识别 Key）。点「保存」才会同步到后端，之后的提醒、周报和晨报都推到这里。
                </p>

                <div className="set-section-title">每日提醒</div>
                <div className="set-card set-form">
                  <label className="set-field">
                    <span>每天提醒我记账 / 记运动</span>
                    <input
                      className="input"
                      type="time"
                      value={nudge}
                      onChange={(e) => setNudge(e.target.value)}
                    />
                  </label>
                  <label className="set-field">
                    <span>企业微信群机器人（可选）</span>
                    <input
                      className="input"
                      placeholder="粘贴群机器人 Webhook 地址"
                      value={wecom}
                      onChange={(e) => setWecom(e.target.value)}
                      autoCapitalize="off"
                      spellCheck={false}
                    />
                  </label>
                  <button className="btn primary set-submit" onClick={saveNotify} disabled={savingNotify}>
                    {savingNotify ? '保存中…' : '保存每日提醒'}
                  </button>
                </div>
                <p className="hint">
                  每天到这个点，如果还没记账或没记运动，会通过 Bark（以及填了的企业微信群机器人）催你一下；今天都记了就不打扰。个人微信收不到机器人消息，最省事的做法是建一个只有自己的企业微信群，把群机器人地址填进来。
                </p>
              </>
            )}

            {tab === 'briefing' && (
              <>
                <div className="set-card set-switch-row">
                  <div className="set-switch-text">
                    <strong>每日简报</strong>
                    <span>每天到点推一份晨报到手机</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={briefingOn}
                    aria-label="每日简报"
                    className={`switch ${briefingOn ? 'on' : ''}`}
                    onClick={() => setBriefingOn((v) => !v)}
                  >
                    <span />
                  </button>
                </div>

                <div className="set-card set-form">
                  <div className="set-pair">
                    <label className="set-field">
                      <span>每天早晨推送时间</span>
                      <input
                        className="input"
                        type="time"
                        value={briefing}
                        onChange={(e) => setBriefing(e.target.value)}
                      />
                    </label>
                    <label className="set-field">
                      <span>天气城市</span>
                      <select className="input" value={city} onChange={(e) => setCity(e.target.value)}>
                        {BRIEFING_CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="set-field">
                    <span>晨报里包含</span>
                    <div className="toggle-chips">
                      <button
                        type="button"
                        className={`chip-toggle ${wOn ? 'on' : ''}`}
                        onClick={() => setWOn((v) => !v)}
                      >
                        天气
                      </button>
                      <button
                        type="button"
                        className={`chip-toggle ${nOn ? 'on' : ''}`}
                        onClick={() => setNOn((v) => !v)}
                      >
                        今日关注
                      </button>
                      <button
                        type="button"
                        className={`chip-toggle ${pOn ? 'on' : ''}`}
                        onClick={() => setPOn((v) => !v)}
                      >
                        今日安排
                      </button>
                      <button
                        type="button"
                        className={`chip-toggle ${rOn ? 'on' : ''}`}
                        onClick={() => setROn((v) => !v)}
                      >
                        科研速报
                      </button>
                    </div>
                  </div>

                  <label className="set-field">
                    <span>科研方向（可选，速报用）</span>
                    <input
                      className="input"
                      placeholder="留空则按你的科研记录自动判断；如：机器学习、计算机视觉"
                      value={field}
                      onChange={(e) => setField(e.target.value)}
                      maxLength={80}
                    />
                  </label>

                  <div className="field-trio">
                    <button className="btn primary" onClick={saveBriefing} disabled={savingBriefing}>
                      {savingBriefing ? '保存中…' : '保存简报设置'}
                    </button>
                    <button className="btn line" onClick={previewBriefingNow} disabled={previewing}>
                      {previewing ? '生成中…' : '仅预览'}
                    </button>
                    <button className="btn line" onClick={sendBriefingNow} disabled={sendingBriefing}>
                      {sendingBriefing ? '推送中…' : '立即推送'}
                    </button>
                  </div>
                </div>

                <p className="hint">
                  「仅预览」只生成不推送，不会占用今天的推送；「立即推送」会真的发到 Bark。
                </p>
                {briefingPreview && (
                  <div className="briefing-preview">
                    <b>{briefingPreview.title}</b>
                    {briefingPreview.weather && <WeatherWidget w={briefingPreview.weather} />}
                    {(() => {
                      const txt = briefingPreview.weather
                        ? briefingPreview.rest || ''
                        : briefingPreview.body;
                      return txt ? <div className="briefing-rest">{txt}</div> : null;
                    })()}
                  </div>
                )}
                <p className="hint">
                  每天到点推一份晨报，开头用你的称呼打招呼：所选城市的逐时天气（像桌面小组件一样一眼看懂）+ 今日关注（AI / 科研 / 社会）+ 今日科研速报（按你的研究方向从 arXiv 和期刊里挑的最近论文）+ 当天到期的安排。城市、模块和科研方向改完点「保存简报设置」生效；科研速报的图文版在「科研」页顶部，首页也会显示这里的天气。
                </p>
              </>
            )}

            {tab === 'data' && (
              <>
                <div className="set-section-title">导出</div>
                <div className="set-card set-list">
                  <button
                    className="set-export"
                    onClick={() => {
                      exportAllJson(s.items, s.config);
                      s.toast(`已导出 ${s.items.length} 条记录（JSON 备份）`);
                    }}
                  >
                    <span className="set-export-icon">
                      <Icon name="note" size={16} />
                    </span>
                    <span className="set-export-text">
                      <strong>全部数据</strong>
                      <em>JSON 备份，不含地址、令牌等密钥</em>
                    </span>
                    <Icon name="chevronRight" size={15} />
                  </button>
                  <button
                    className="set-export"
                    disabled={!hasResearch}
                    onClick={() => {
                      exportResearchMd(s.items);
                      s.toast('已导出科研进展（Markdown）');
                    }}
                  >
                    <span className="set-export-icon">
                      <Icon name="research" size={16} />
                    </span>
                    <span className="set-export-text">
                      <strong>科研进展</strong>
                      <em>Markdown，按天整理好的原文</em>
                    </span>
                    <Icon name="chevronRight" size={15} />
                  </button>
                  <button
                    className="set-export"
                    disabled={!hasMoney}
                    onClick={() => {
                      exportMoneyCsv(s.items);
                      s.toast('已导出账单（CSV）');
                    }}
                  >
                    <span className="set-export-icon">
                      <Icon name="wallet" size={16} />
                    </span>
                    <span className="set-export-text">
                      <strong>账单</strong>
                      <em>CSV，Excel 直接打开</em>
                    </span>
                    <Icon name="chevronRight" size={15} />
                  </button>
                </div>
                <p className="hint">
                  全部数据导出为 JSON 备份，不包含 Supabase 地址、访问令牌、Bark 地址等密钥；科研进展导出为 Markdown；账单导出为可直接用 Excel 打开的 CSV。
                </p>

                <div className="set-section-title">AI 识图</div>
                <div className="set-card set-info">
                  <span className="set-export-icon">
                    <Icon name="camera" size={16} />
                  </span>
                  <p>
                    发照片或截图时，会用 DeepSeek 的视觉模型把图片和文字合在一起理解，自动识别商品、价格和小票并归档。不需要额外配置；如果在 Supabase 密钥里另配了 VISION_API_KEY，会作为备用通道。
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
