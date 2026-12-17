import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../data/store';
import type { ResearchDigest, ResearchDigestItem } from '../data/adapter';
import type { Item } from '../types';
import { dayjs, dayKey, fmtDayTitle } from '../lib/date';
import { buildDemoResearchDigest } from '../lib/demo';
import { exportResearchMd, exportResumeMd } from '../lib/export';
import { Icon } from './Icons';

interface Cached {
  sig: string;
  summary: string;
  resume: string[];
  checked?: boolean[];
}

const SUMMARY_KEY = 'jot.research.summary';
const GROUP_KEY = 'jot.research.group';
const DIGEST_KEY = 'jot.research.digest';

function normChecked(checked: unknown, len: number): boolean[] {
  const arr = Array.isArray(checked) ? checked : [];
  return Array.from({ length: len }, (_, i) => arr[i] !== false);
}

function readCache(): Cached | null {
  try {
    const raw = localStorage.getItem(SUMMARY_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as { sig?: string; summary?: string; resume?: unknown; checked?: unknown };
    if (!j || typeof j.sig !== 'string' || typeof j.summary !== 'string' || !j.summary) return null;
    const resume = Array.isArray(j.resume)
      ? j.resume.filter((x): x is string => typeof x === 'string' && !!x.trim())
      : [];
    return { sig: j.sig, summary: j.summary, resume, checked: normChecked(j.checked, resume.length) };
  } catch {
    return null;
  }
}

function writeCache(v: Cached | null) {
  try {
    if (v) localStorage.setItem(SUMMARY_KEY, JSON.stringify(v));
    else localStorage.removeItem(SUMMARY_KEY);
  } catch {
    /* ignore */
  }
}

function readGroup(): 'day' | 'month' {
  try {
    return localStorage.getItem(GROUP_KEY) === 'month' ? 'month' : 'day';
  } catch {
    return 'day';
  }
}

function readDigestCache(): ResearchDigest | null {
  try {
    const raw = localStorage.getItem(DIGEST_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as Partial<ResearchDigest>;
    if (!j || typeof j.date !== 'string' || !Array.isArray(j.items)) return null;
    const items: ResearchDigestItem[] = [];
    for (const x of j.items) {
      if (!x || typeof x !== 'object' || typeof x.title !== 'string') continue;
      const tags = Array.isArray(x.tags) ? x.tags.filter((t): t is string => typeof t === 'string').slice(0, 4) : [];
      items.push({
        id: String(x.id || ''),
        source: String(x.source || ''),
        title: x.title,
        title_zh: typeof x.title_zh === 'string' && x.title_zh ? x.title_zh : x.title,
        summary: typeof x.summary === 'string' ? x.summary : '',
        why: typeof x.why === 'string' ? x.why : '',
        tags,
        authors: typeof x.authors === 'string' ? x.authors : '',
        venue: typeof x.venue === 'string' ? x.venue : '',
        date: typeof x.date === 'string' ? x.date : '',
        url: typeof x.url === 'string' ? x.url : '',
        figure: typeof x.figure === 'string' && x.figure ? x.figure : null,
      });
    }
    return {
      date: j.date,
      generated_at: typeof j.generated_at === 'string' ? j.generated_at : '',
      field: typeof j.field === 'string' ? j.field : '',
      keywords: Array.isArray(j.keywords) ? j.keywords.filter((k): k is string => typeof k === 'string') : [],
      intro: typeof j.intro === 'string' ? j.intro : '',
      items,
    };
  } catch {
    return null;
  }
}

function writeDigestCache(d: ResearchDigest | null) {
  try {
    if (d) localStorage.setItem(DIGEST_KEY, JSON.stringify(d));
    else localStorage.removeItem(DIGEST_KEY);
  } catch {
    /* ignore */
  }
}

function digestDateLabel(date: string): string {
  const d = dayjs(date);
  return d.isValid() ? d.format('M月D日') : date;
}

function venueShort(venue: string): string {
  const first = venue.split(/[·|/]/)[0].trim() || 'Paper';
  const words = first.split(/\s+/).filter(Boolean);
  if (!words.length) return 'Paper';
  if (first.length <= 16) return first;
  return words.slice(0, 2).join(' ');
}

function titleHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}

function PaperArt({ it }: { it: ResearchDigestItem }) {
  const h1 = titleHue(it.title || it.id || 'paper');
  const h2 = (h1 + 44) % 360;
  return (
    <div className="paper-art" style={{ '--h1': h1, '--h2': h2 } as CSSProperties} aria-hidden="true">
      <svg className="paper-art-deco" viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice">
        <circle cx="94" cy="18" r="30" />
        <circle cx="94" cy="18" r="17" />
        <path d="M-4 68 C 22 48, 44 82, 70 60 S 106 52, 126 64 L126 94 L-4 94 Z" />
      </svg>
      <span className="paper-art-venue">
        {it.source === 'arxiv' ? 'arXiv' : it.source === 'demo' ? '示例' : venueShort(it.venue)}
      </span>
    </div>
  );
}

function PaperCard({ it }: { it: ResearchDigestItem }) {
  const [failed, setFailed] = useState(false);
  const fig = it.figure && !failed ? it.figure : null;
  const srcLabel = it.source === 'arxiv' ? 'arXiv' : it.source === 'demo' ? '示例' : '期刊';
  return (
    <article className="paper-card">
      <a className="paper-fig" href={it.url || undefined} target="_blank" rel="noreferrer" aria-label={it.title}>
        {fig ? (
          <img src={fig} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        ) : (
          <PaperArt it={it} />
        )}
        <span className="paper-src">{srcLabel}</span>
      </a>
      <div className="paper-body">
        <div className="paper-meta">
          <span className="paper-venue">
            {it.venue || (it.source === 'arxiv' ? 'arXiv' : it.source === 'demo' ? '示例' : '期刊')}
          </span>
          {it.date && <span className="paper-dot">·</span>}
          {it.date && <span>{digestDateLabel(it.date)}</span>}
        </div>
        <a className="paper-title" href={it.url || undefined} target="_blank" rel="noreferrer">
          {it.title_zh || it.title}
        </a>
        {it.title_zh && it.title_zh !== it.title && <div className="paper-title-orig">{it.title}</div>}
        {it.summary && <p className="paper-summary">{it.summary}</p>}
        {it.why && (
          <p className="paper-why">
            <Icon name="sparkles" size={12} />
            <span>{it.why}</span>
          </p>
        )}
        {(it.tags.length > 0 || it.authors) && (
          <div className="paper-foot">
            <div className="paper-tags">
              {it.tags.slice(0, 4).map((t) => (
                <span className="paper-tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
            {it.authors && <span className="paper-authors">{it.authors}</span>}
          </div>
        )}
      </div>
    </article>
  );
}

function DigestSkeleton() {
  return (
    <div className="digest-skel" aria-hidden="true">
      {[0, 1].map((i) => (
        <div className="paper-card skel" key={i}>
          <div className="skel-fig" />
          <div className="skel-body">
            <div className="skel-line w30" />
            <div className="skel-line w85 tall" />
            <div className="skel-line w70" />
            <div className="skel-line w55" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ResearchView({
  items,
  q = '',
  onOpen,
}: {
  items: Item[];
  q?: string;
  onOpen: (it: Item) => void;
}) {
  const s = useStore();
  const researchSummary = s.researchSummary;
  const fetchDigest = s.researchDigest;
  const sendResearchDigest = s.sendResearchDigest;
  const toast = s.toast;
  const isRemote = s.mode === 'remote';
  const researchField = s.config.researchField || '';

  const sorted = useMemo(
    () =>
      [...items].sort((a, b) =>
        (b.due_at || b.created_at).localeCompare(a.due_at || a.created_at)
      ),
    [items]
  );
  const sig = useMemo(
    () =>
      sorted
        .map((i) => `${i.id}:${i.updated_at || i.created_at}:${i.title.length}:${(i.note || '').length}`)
        .join('|'),
    [sorted]
  );

  const cached = useMemo(() => {
    const c = readCache();
    return c && c.sig === sig ? c : null;
  }, [sig]);
  const [summary, setSummary] = useState(cached?.summary || '');
  const [resume, setResume] = useState<string[]>(cached?.resume || []);
  const [checked, setChecked] = useState<boolean[]>(() =>
    cached ? normChecked(cached.checked, cached.resume.length) : []
  );
  const [busy, setBusy] = useState(false);
  const [groupBy, setGroupBy] = useState<'day' | 'month'>(readGroup);
  const seqRef = useRef(0);

  const [digest, setDigest] = useState<ResearchDigest | null>(() =>
    isRemote ? readDigestCache() : buildDemoResearchDigest()
  );
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestErr, setDigestErr] = useState('');
  const [pushingDigest, setPushingDigest] = useState(false);
  const digestSeq = useRef(0);
  const digestInflight = useRef(false);

  const loadDigest = useCallback(
    async (force: boolean) => {
      if (!isRemote) return;
      if (!force && digestInflight.current) return;
      const seq = ++digestSeq.current;
      digestInflight.current = true;
      setDigestBusy(true);
      setDigestErr('');
      try {
        const d = await fetchDigest(force);
        if (seq !== digestSeq.current) return;
        if (d && Array.isArray(d.items)) {
          setDigest(d);
          writeDigestCache(d);
          if (force) toast('速报已更新');
        }
      } catch (e) {
        if (seq !== digestSeq.current) return;
        const msg = (e as Error)?.message || '速报暂时没取到，稍后再试';
        setDigestErr(msg);
        if (force) toast(msg);
      } finally {
        if (seq === digestSeq.current) {
          digestInflight.current = false;
          setDigestBusy(false);
        }
      }
    },
    [isRemote, fetchDigest, toast]
  );

  useEffect(() => {
    if (isRemote) return;
    setDigest((prev) =>
      prev && prev.items.some((x) => x.source === 'demo') ? prev : buildDemoResearchDigest()
    );
  }, [isRemote]);

  useEffect(() => {
    if (!isRemote) return;
    loadDigest(false);
  }, [isRemote, researchField, loadDigest]);

  const regenDigest = () => {
    if (digestBusy) return;
    loadDigest(true);
  };

  const pushDigest = async () => {
    if (pushingDigest) return;
    setPushingDigest(true);
    try {
      await sendResearchDigest();
    } finally {
      setPushingDigest(false);
    }
  };

  useEffect(() => {
    setSummary(cached?.summary || '');
    setResume(cached?.resume || []);
    setChecked(cached ? normChecked(cached.checked, cached.resume.length) : []);
  }, [cached]);

  const generate = useCallback(
    async (forSig: string, manual: boolean, force = false) => {
      const seq = ++seqRef.current;
      setBusy(true);
      try {
        const r = await researchSummary(force);
        if (seq !== seqRef.current) return;
        if (r.summary || r.resume.length) {
          const nextResume = r.resume;
          const nextChecked = nextResume.map(() => true);
          setSummary(r.summary);
          setResume(nextResume);
          setChecked(nextChecked);
          writeCache({ sig: forSig, summary: r.summary, resume: nextResume, checked: nextChecked });
          if (manual && force) toast('小结已重新生成');
        } else if (manual) {
          toast('小结还没生成出来，晚点再试');
        }
      } catch (e) {
        if (seq === seqRef.current && manual) toast((e as Error)?.message || '小结生成失败');
      } finally {
        if (seq === seqRef.current) setBusy(false);
      }
    },
    [researchSummary, toast]
  );

  useEffect(() => {
    if (!sig || cached) return;
    generate(sig, false, false);
  }, [sig, cached, generate]);

  const regen = () => {
    if (busy) return;
    generate(sig, true, true);
  };

  const persist = (rs: string[], ck: boolean[], sm = summary) => {
    if (!sig) return;
    writeCache({ sig, summary: sm, resume: rs, checked: ck });
  };

  const editResume = (i: number, val: string) => {
    const next = resume.map((r, idx) => (idx === i ? val : r));
    setResume(next);
    persist(next, checked);
  };

  const toggleChecked = (i: number) => {
    const cur = checked[i] !== false;
    const next = resume.map((_, idx) => (idx === i ? !cur : checked[idx] !== false));
    setChecked(next);
    persist(resume, next);
  };

  const picked = resume
    .map((r, i) => ({ r: r.trim(), on: checked[i] !== false }))
    .filter((x) => x.on && x.r)
    .map((x) => x.r);

  const copyResume = async () => {
    if (!picked.length) {
      toast('先勾选要复制的要点');
      return;
    }
    const text = picked.map((r) => `- ${r}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast(`已复制 ${picked.length} 条，可直接贴到简历里`);
    } catch {
      toast('复制失败，长按手动复制吧');
    }
  };

  const exportResume = () => {
    if (!picked.length) {
      toast('先勾选要导出的要点');
      return;
    }
    exportResumeMd(picked);
    toast(`已导出 ${picked.length} 条简历素材（Markdown）`);
  };

  const exportMd = () => {
    exportResearchMd(items);
    toast('已导出科研进展（Markdown）');
  };

  const setGroup = (g: 'day' | 'month') => {
    setGroupBy(g);
    try {
      localStorage.setItem(GROUP_KEY, g);
    } catch {
      /* ignore */
    }
  };

  const ql = q.trim().toLowerCase();
  const filtered = ql
    ? sorted.filter(
        (i) =>
          i.title.toLowerCase().includes(ql) ||
          (i.note || '').toLowerCase().includes(ql) ||
          i.tags.some((t) => t.toLowerCase().includes(ql))
      )
    : sorted;

  const groups = new Map<string, Item[]>();
  for (const it of filtered) {
    const d = dayjs(it.due_at || it.created_at);
    const k = groupBy === 'month' ? d.format('YYYY-MM') : dayKey(it.due_at || it.created_at);
    const arr = groups.get(k);
    if (arr) arr.push(it);
    else groups.set(k, [it]);
  }

  const todayKey = dayjs().format('YYYY-MM-DD');
  const digestStale = !!digest && digest.date !== todayKey;

  return (
    <div className="groups">
      <div className="card digest-card">
        <div className="digest-head">
          <div className="digest-heading">
            <span className="digest-title">
              <Icon name="sparkles" size={14} />
              每日科研速报
            </span>
            {digest?.date && (
              <span className="digest-date">
                {isRemote ? digestDateLabel(digest.date) : `示例 · ${digestDateLabel(digest.date)}`}
              </span>
            )}
            {isRemote && digestBusy && <span className="digest-updating">更新中…</span>}
          </div>
          {isRemote && (
            <span className="digest-acts">
              <button
                className="research-summary-btn ghost"
                onClick={regenDigest}
                disabled={digestBusy}
                title="换一批论文，重新生成今天的速报"
              >
                {digestBusy ? '整理中…' : '换一批'}
              </button>
              <button
                className="research-summary-btn"
                onClick={pushDigest}
                disabled={pushingDigest || digestBusy || !digest?.items.length}
                title="把今天的速报推送到手机（Bark / 企业微信）"
              >
                {pushingDigest ? '推送中…' : '发到手机'}
              </button>
            </span>
          )}
        </div>
        {!isRemote && (
          <p className="digest-hint">
            下面是演示模式的示例速报；连接 Supabase 后，每天早上会根据你的研究方向，从 arXiv
            和期刊里挑出最近的新论文，写成中文速报推送到手机。
          </p>
        )}
        {digest && (digest.field || digest.keywords.length > 0) && (
          <div className="digest-meta">
            {digest.field && (
              <span className="digest-field">
                <Icon name="research" size={12} />
                {digest.field}
              </span>
            )}
            {digest.keywords.slice(0, 6).map((k) => (
              <span className="digest-kw" key={k} title={`检索词：${k}`}>
                {k}
              </span>
            ))}
          </div>
        )}
        {digest?.intro && <p className="digest-intro">{digest.intro}</p>}
        {isRemote && !digest && digestBusy && (
          <p className="digest-hint">正在翻今天的 arXiv 和期刊，AI 正在写速报…第一次整理大约要十几秒。</p>
        )}
        {isRemote && digestErr && (
          <div className="digest-error">
            <span>{digestErr}</span>
            <button
              className="research-summary-btn ghost"
              onClick={() => loadDigest(false)}
              disabled={digestBusy}
            >
              重试
            </button>
          </div>
        )}
        {isRemote && digestStale && !digestErr && (
          <p className="digest-stale">
            {digestBusy
              ? `正在整理今天的速报，先显示 ${digestDateLabel(digest.date)} 的。`
              : `今天的新速报还没取到，下面是 ${digestDateLabel(digest.date)} 的。`}
          </p>
        )}
      </div>

      {isRemote && !digest && digestBusy && <DigestSkeleton />}
      {digest && digest.items.length > 0 && (
        <div className="paper-list">
          {digest.items.map((it) => (
            <PaperCard key={it.id || it.url || it.title} it={it} />
          ))}
        </div>
      )}

      {sorted.length > 0 && (
        <div className="card research-summary">
          <div className="research-summary-head">
            <span className="research-summary-title">
              <Icon name="sparkles" size={14} />
              科研小结
            </span>
            <span className="research-summary-acts">
              <button
                className="research-summary-btn ghost"
                onClick={exportMd}
                title="把全部科研进展导出成 Markdown"
              >
                导出 MD
              </button>
              <button className="research-summary-btn" onClick={regen} disabled={busy}>
                {busy ? <span className="spinner dark" /> : summary ? '重新生成' : '生成小结'}
              </button>
            </span>
          </div>
          {summary ? (
            <p className="research-summary-text">{summary}</p>
          ) : (
            <p className="research-summary-hint">
              {busy ? '正在整理你的科研进展…' : '记下几条科研进展后，这里会自动帮你总结做了什么、掌握了什么'}
            </p>
          )}
          <div className="research-resume">
            <div className="research-resume-head">
              <span>
                <Icon name="note" size={13} />
                简历素材
                {resume.length > 0 && (
                  <em className="research-resume-count">
                    已选 {picked.length}/{resume.length}
                  </em>
                )}
              </span>
              {resume.length > 0 && (
                <span className="research-resume-acts">
                  <button className="research-copy ghost" onClick={exportResume}>
                    导出
                  </button>
                  <button className="research-copy" onClick={copyResume}>
                    复制已选
                  </button>
                </span>
              )}
            </div>
            {resume.length > 0 ? (
              <>
                <ul className="resume-edit-list">
                  {resume.map((r, i) => {
                    const on = checked[i] !== false;
                    return (
                      <li key={i} className={on ? '' : 'off'}>
                        <input
                          type="checkbox"
                          className="resume-check"
                          checked={on}
                          onChange={() => toggleChecked(i)}
                          aria-label="选用这条要点"
                        />
                        <input
                          className="resume-input"
                          value={r}
                          onChange={(e) => editResume(i, e.target.value)}
                          placeholder="写一条简历要点…"
                          aria-label={`简历要点 ${i + 1}`}
                        />
                      </li>
                    );
                  })}
                </ul>
                <p className="research-resume-tip">可以直接改字；取消勾选的不会复制或导出</p>
              </>
            ) : (
              <p className="research-summary-hint">
                {busy ? '正在提炼可以写进简历的要点…' : '记录多了，这里会提炼出能直接写进简历的技术经历要点'}
              </p>
            )}
          </div>
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="empty small research-empty">
          <p>还没有科研记录，在上面的输入框说一句「科研：…」或「实验记录：…」，会自动收在这里</p>
        </div>
      ) : (
        <>
          <div className="research-toolbar">
            <span className="research-toolbar-count">
              {ql ? `找到 ${filtered.length} / ${sorted.length} 条` : `共 ${sorted.length} 条进展`}
            </span>
            <div className="seg mini research-group-toggle">
              <button className={groupBy === 'day' ? 'on' : ''} onClick={() => setGroup('day')}>
                按天
              </button>
              <button className={groupBy === 'month' ? 'on' : ''} onClick={() => setGroup('month')}>
                按月
              </button>
            </div>
          </div>

          {ql && !filtered.length && (
            <div className="empty small">
              <p>没有匹配的记录，换个关键词试试</p>
            </div>
          )}

          {[...groups.entries()].map(([k, its]) => (
            <section className="group" key={k}>
              <div className="section-title">
                {groupBy === 'month'
                  ? `${dayjs(k + '-01').year()}年${dayjs(k + '-01').month() + 1}月`
                  : fmtDayTitle(k)}
                <span>{its.length} 条进展</span>
              </div>
              <div className="card research-list">
                {its.map((it) => (
                  <div
                    key={it.id}
                    className="research-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpen(it)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpen(it);
                      }
                    }}
                  >
                    <div className="research-card-head">
                      <span className="research-badge" aria-hidden="true">
                        <Icon name="research" size={12} />
                      </span>
                      <span className="research-title">{it.title}</span>
                      <span className="research-time">
                        {dayjs(it.due_at || it.created_at).format(groupBy === 'month' ? 'M月D日 HH:mm' : 'HH:mm')}
                      </span>
                    </div>
                    {it.note && it.note !== it.title && <p className="research-note">{it.note}</p>}
                    {it.tags.length > 0 && (
                      <div className="research-tags">
                        {it.tags.map((t) => (
                          <span className="tag" key={t}>
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
