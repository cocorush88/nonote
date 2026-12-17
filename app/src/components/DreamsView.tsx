import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../data/store';
import type { Item } from '../types';
import { dayjs, dayKey, fmtDayTitle } from '../lib/date';
import { Icon } from './Icons';

const SUMMARY_KEY = 'jot.dream.summary';

function readSummary(): { sig: string; text: string } | null {
  try {
    const raw = localStorage.getItem(SUMMARY_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw) as { sig?: string; text?: string };
    return j && typeof j.sig === 'string' && typeof j.text === 'string' && j.text
      ? { sig: j.sig, text: j.text }
      : null;
  } catch {
    return null;
  }
}

function writeSummary(v: { sig: string; text: string } | null) {
  try {
    if (v) localStorage.setItem(SUMMARY_KEY, JSON.stringify(v));
    else localStorage.removeItem(SUMMARY_KEY);
  } catch {
    /* ignore */
  }
}

export function DreamsView({ items, onOpen }: { items: Item[]; onOpen: (it: Item) => void }) {
  const s = useStore();
  const dreamSummary = s.dreamSummary;
  const toast = s.toast;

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

  const initial = useMemo(() => {
    const c = readSummary();
    return c && c.sig === sig ? c.text : '';
  }, [sig]);
  const [summary, setSummary] = useState(initial);
  const [busy, setBusy] = useState(false);
  const seqRef = useRef(0);

  useEffect(() => {
    setSummary(initial);
  }, [initial]);

  const generate = useCallback(
    async (forSig: string, manual: boolean) => {
      const seq = ++seqRef.current;
      setBusy(true);
      try {
        const text = await dreamSummary();
        if (seq !== seqRef.current) return;
        if (text) {
          setSummary(text);
          writeSummary({ sig: forSig, text });
        } else if (manual) {
          toast('小结还没生成出来，晚点再试');
        }
      } catch (e) {
        if (seq === seqRef.current && manual) toast((e as Error)?.message || '小结生成失败');
      } finally {
        if (seq === seqRef.current) setBusy(false);
      }
    },
    [dreamSummary, toast]
  );

  useEffect(() => {
    if (!sig || initial) return;
    generate(sig, false);
  }, [sig, initial, generate]);

  const regen = () => {
    if (busy) return;
    generate(sig, true);
  };

  const groups = new Map<string, Item[]>();
  for (const it of sorted) {
    const k = dayKey(it.due_at || it.created_at);
    const arr = groups.get(k);
    if (arr) arr.push(it);
    else groups.set(k, [it]);
  }

  return (
    <div className="groups">
      <div className="card dream-summary">
        <div className="dream-summary-head">
          <span className="dream-summary-title">
            <Icon name="sparkles" size={14} />
            梦境小结
          </span>
          <button className="dream-summary-btn" onClick={regen} disabled={busy}>
            {busy ? <span className="spinner dark" /> : summary ? '重新生成' : '生成小结'}
          </button>
        </div>
        {summary ? (
          <p className="dream-summary-text">{summary}</p>
        ) : (
          <p className="dream-summary-hint">
            {busy ? '正在把最近的梦串起来…' : '记下几个梦后，这里会自动帮你总结反复出现的场景和情绪'}
          </p>
        )}
      </div>

      {[...groups.entries()].map(([k, its]) => (
        <section className="group" key={k}>
          <div className="section-title">
            {fmtDayTitle(k)}
            <span>{its.length} 个梦</span>
          </div>
          <div className="card dream-list">
            {its.map((it) => {
              const otherTags = it.tags.filter((t) => t !== '梦');
              return (
                <div
                  key={it.id}
                  className="dream-card"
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
                  <div className="dream-card-head">
                    <span className="dream-badge" aria-hidden="true">
                      <Icon name="dream" size={12} />
                    </span>
                    <span className="dream-title">{it.title}</span>
                    <span className="dream-time">
                      {dayjs(it.due_at || it.created_at).format('HH:mm')}
                    </span>
                  </div>
                  {it.note && it.note !== it.title && <p className="dream-note">{it.note}</p>}
                  {otherTags.length > 0 && (
                    <div className="dream-tags">
                      {otherTags.map((t) => (
                        <span className="tag" key={t}>
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
