import { useRef, useState } from 'react';
import type { Exercise, Item, Kind } from '../types';
import { dayjs } from '../lib/date';
import { fmtMoney, parseAmount } from '../lib/money';
import { useStore } from '../data/store';
import { Icon } from './Icons';

function toLocalInput(iso: string | null): string {
  return iso ? dayjs(iso).format('YYYY-MM-DDTHH:mm') : '';
}

function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function decOrNull(s: string): number | null {
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
}

function intOrNull(s: string): number | null {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const KINDS: [Kind, string][] = [
  ['task', '任务'],
  ['memo', '备忘'],
  ['expense', '记账'],
  ['income', '收入'],
  ['shop', '购物'],
  ['workout', '运动'],
  ['research', '科研'],
  ['dream', '梦'],
];

interface ExRow {
  name: string;
  weight: string;
  sets: string;
  reps: string;
}

function toExRows(exs: Exercise[] | null): ExRow[] {
  return (exs || []).map((e) => ({
    name: e.name,
    weight: e.weight != null ? String(e.weight) : '',
    sets: e.sets != null ? String(e.sets) : '',
    reps: e.reps != null ? String(e.reps) : '',
  }));
}

export function DetailSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const s = useStore();
  const [kind, setKind] = useState<Kind>(item.kind);
  const [title, setTitle] = useState(item.title);
  const [note, setNote] = useState(item.note || '');
  const [due, setDue] = useState(toLocalInput(item.due_at));
  const [remind, setRemind] = useState(toLocalInput(item.remind_at));
  const [tags, setTags] = useState(item.tags.join(' '));
  const [amount, setAmount] = useState(item.amount != null ? fmtMoney(item.amount) : '');
  const [duration, setDuration] = useState(item.duration != null ? String(item.duration) : '');
  const [distance, setDistance] = useState(item.distance != null ? String(item.distance) : '');
  const [exRows, setExRows] = useState<ExRow[]>(toExRows(item.exercises));
  const [link, setLink] = useState(item.link || '');
  const [saving, setSaving] = useState(false);
  const [reparsing, setReparsing] = useState(false);
  const initialRemindLocal = useRef(toLocalInput(item.remind_at)).current;
  const [more, setMore] = useState(
    !!item.link && item.kind !== 'shop' && item.kind !== 'income' && item.kind !== 'research'
  );

  const applyItem = (it: Item) => {
    setKind(it.kind);
    setTitle(it.title);
    setNote(it.note || '');
    setDue(toLocalInput(it.due_at));
    setRemind(toLocalInput(it.remind_at));
    setTags(it.tags.join(' '));
    setAmount(it.amount != null ? fmtMoney(it.amount) : '');
    setDuration(it.duration != null ? String(it.duration) : '');
    setDistance(it.distance != null ? String(it.distance) : '');
    setExRows(toExRows(it.exercises));
    setLink(it.link || '');
  };

  const snooze = async (preset: 'min10' | 'hour1' | 'morning') => {
    let d = dayjs();
    if (preset === 'min10') d = d.add(10, 'minute');
    else if (preset === 'hour1') d = d.add(1, 'hour');
    else d = dayjs().add(1, 'day').hour(9).minute(0).second(0).millisecond(0);
    const iso = d.toISOString();
    setRemind(toLocalInput(iso));
    try {
      await s.updateItem(item.id, { remind_at: iso, notified: false });
      s.toast(`好，${d.format('M月D日 HH:mm')} 提醒你`);
    } catch {
      /* toast shown by store */
    }
  };

  const reparse = async () => {
    if (reparsing) return;
    setReparsing(true);
    try {
      const saved = await s.reparseItem(item.id);
      if (saved) applyItem(saved);
    } catch {
      /* toast shown by store */
    } finally {
      setReparsing(false);
    }
  };

  const setEx = (i: number, patch: Partial<ExRow>) =>
    setExRows((rows) => rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const addEx = () => setExRows((rows) => [...rows, { name: '', weight: '', sets: '', reps: '' }]);
  const delEx = (i: number) => setExRows((rows) => rows.filter((_, idx) => idx !== i));

  const save = async () => {
    setSaving(true);
    const mins = Number(duration);
    const dist = Number(distance);
    const exs =
      kind === 'workout'
        ? exRows
            .filter((r) => r.name.trim())
            .slice(0, 40)
            .map<Exercise>((r) => ({
              name: r.name.trim().slice(0, 60),
              weight: decOrNull(r.weight),
              sets: intOrNull(r.sets),
              reps: intOrNull(r.reps),
            }))
        : [];
    try {
      await s.updateItem(item.id, {
        kind,
        title: title.trim() || item.title,
        note: note.trim() || null,
        due_at: kind === 'dream' || kind === 'research' ? null : fromLocalInput(due),
        remind_at: kind === 'task' ? fromLocalInput(remind) : null,
        ...(kind === 'task' && remind !== initialRemindLocal ? { notified: false } : {}),
        amount: kind === 'expense' || kind === 'income' || kind === 'shop' ? parseAmount(amount) : null,
        duration:
          kind === 'workout' && Number.isFinite(mins) && mins > 0
            ? Math.min(Math.round(mins), 1440)
            : null,
        distance:
          kind === 'workout' && Number.isFinite(dist) && dist > 0
            ? Math.min(Math.round(dist), 2000000)
            : null,
        exercises: exs.length ? exs : null,
        link:
          kind === 'dream' || kind === 'income' || kind === 'research'
            ? null
            : link.trim().startsWith('http')
              ? link.trim()
              : null,
        tags: tags
          .split(/[,，\s]+/)
          .map((t) => t.replace(/^#/, '').toLowerCase())
          .filter(Boolean)
          .slice(0, 8),
      });
      onClose();
    } catch {
      /* toast shown */
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await s.removeItem(item.id);
      onClose();
    } catch {
      /* toast shown */
    }
  };

  const showTagsRow = kind === 'expense' || kind === 'income' || kind === 'shop';
  const moreHasTags = !showTagsRow;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <div className="sheet-title">{item.status === 'done' ? '已完成' : '编辑'}</div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {item.photo && <img className="photo-preview" src={item.photo} alt="附件" />}

          <input
            className="sheet-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="要记什么？"
            autoFocus
          />

          <div className="seg mini">
            {KINDS.map(([v, label]) => (
              <button key={v} className={kind === v ? 'on' : ''} onClick={() => setKind(v)}>
                {label}
              </button>
            ))}
          </div>

          {kind !== 'memo' && kind !== 'dream' && kind !== 'research' && (
            <div className="dgroup">
              {kind === 'task' && (
              <>
                <div className="drow">
                  <span>截止</span>
                  <input
                    className="dval"
                    type="datetime-local"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                  />
                </div>
                <div className="drow">
                  <span>提醒</span>
                  <input
                    className="dval"
                    type="datetime-local"
                    value={remind}
                    onChange={(e) => setRemind(e.target.value)}
                  />
                </div>
                <div className="quick-block">
                  <div className="quick-line">
                    <span className="quick-label">提前</span>
                    <button
                      type="button"
                      className="chip-btn"
                      disabled={!due}
                      onClick={() => {
                        const base = dayjs(due);
                        if (base.isValid()) setRemind(base.subtract(10, 'minute').format('YYYY-MM-DDTHH:mm'));
                      }}
                    >
                      10 分钟
                    </button>
                    <button
                      type="button"
                      className="chip-btn"
                      disabled={!due}
                      onClick={() => {
                        const base = dayjs(due);
                        if (base.isValid()) setRemind(base.subtract(1, 'hour').format('YYYY-MM-DDTHH:mm'));
                      }}
                    >
                      1 小时
                    </button>
                    <button
                      type="button"
                      className="chip-btn"
                      disabled={!due}
                      onClick={() => {
                        const base = dayjs(due);
                        if (base.isValid()) setRemind(base.subtract(1, 'day').format('YYYY-MM-DDTHH:mm'));
                      }}
                    >
                      1 天
                    </button>
                    {!due && <span className="quick-tip">先填截止时间</span>}
                  </div>
                  <div className="quick-line">
                    <span className="quick-label">稍后提醒</span>
                    <button type="button" className="chip-btn accent" onClick={() => snooze('min10')}>
                      10 分钟后
                    </button>
                    <button type="button" className="chip-btn accent" onClick={() => snooze('hour1')}>
                      1 小时后
                    </button>
                    <button type="button" className="chip-btn accent" onClick={() => snooze('morning')}>
                      明早 9 点
                    </button>
                  </div>
                </div>
              </>
            )}

            {(kind === 'expense' || kind === 'income' || kind === 'shop') && (
              <div className="drow">
                <span>金额</span>
                <div className="dval-money">
                  ¥
                  <input
                    inputMode="decimal"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
              </div>
            )}

            {showTagsRow && (
              <div className="drow">
                <span>{kind === 'income' ? '收入类型' : '分类'}</span>
                <input
                  className="dval"
                  placeholder={kind === 'income' ? '如：工资 存款' : '如：餐饮 数码'}
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                />
              </div>
            )}

            {(kind === 'expense' || kind === 'income') && (
              <div className="drow">
                <span>时间</span>
                <input
                  className="dval"
                  type="datetime-local"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                />
              </div>
            )}

            {kind === 'shop' && (
              <div className="drow">
                <span>链接</span>
                <input
                  className="dval"
                  placeholder="https://…"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </div>
            )}

            {kind === 'workout' && (
              <div className="drow">
                <span>时长</span>
                <div className="dval-money">
                  <input
                    inputMode="numeric"
                    placeholder="30"
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                  />
                  分钟
                </div>
              </div>
            )}

            {kind === 'workout' && exRows.length === 0 && (
              <div className="drow">
                <span>距离</span>
                <div className="dval-money">
                  <input
                    inputMode="decimal"
                    placeholder="—"
                    value={distance}
                    onChange={(e) => setDistance(e.target.value)}
                  />
                  米
                </div>
              </div>
            )}

            {kind === 'workout' && (
              <div className="ex-editor">
                <div className="ex-head">
                  <span>动作明细</span>
                  <button type="button" className="ex-add" onClick={addEx}>
                    ＋ 动作
                  </button>
                </div>
                {exRows.length === 0 && (
                  <div className="ex-empty">跑步、游泳这类不用加动作，填时长就行；健身可以把每个动作记在这里。</div>
                )}
                {exRows.map((r, i) => (
                  <div className="ex-row" key={i}>
                    <div className="ex-top">
                      <input
                        className="ex-name"
                        placeholder="动作名"
                        value={r.name}
                        onChange={(e) => setEx(i, { name: e.target.value })}
                      />
                      <button className="ex-del" onClick={() => delEx(i)} aria-label="删除动作">
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                    <div className="ex-nums">
                      <label className="ex-cell">
                        <input
                          inputMode="decimal"
                          placeholder="重量"
                          value={r.weight}
                          onChange={(e) => setEx(i, { weight: e.target.value })}
                        />
                        <span>kg</span>
                      </label>
                      <label className="ex-cell">
                        <input
                          inputMode="numeric"
                          placeholder="组数"
                          value={r.sets}
                          onChange={(e) => setEx(i, { sets: e.target.value })}
                        />
                        <span>组</span>
                      </label>
                      <label className="ex-cell">
                        <input
                          inputMode="numeric"
                          placeholder="次数"
                          value={r.reps}
                          onChange={(e) => setEx(i, { reps: e.target.value })}
                        />
                        <span>次</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          <div
            className={`dgroup ${
              kind === 'dream' ? 'dream-note-group' : kind === 'research' ? 'research-note-group' : ''
            }`}
          >
            <label className="dnote">
              <span>
                {kind === 'dream' ? '梦境原文' : kind === 'research' ? '进展原文' : '备注'}
              </span>
              <textarea
                rows={kind === 'dream' ? 7 : kind === 'research' ? 5 : 2}
                placeholder={
                  kind === 'dream'
                    ? '把梦里的画面、人物和感觉都写下来…'
                    : kind === 'research'
                      ? '今天做了什么、用了什么设备或方法、测了什么指标…'
                      : '补充点细节…'
                }
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>

          <div className="dgroup">
            <button
              type="button"
              className={`more-toggle ${more ? 'open' : ''}`}
              onClick={() => setMore((v) => !v)}
            >
              <span>更多选项</span>
              <Icon name="chevronRight" size={15} />
            </button>
            {more && (
              <>
                {moreHasTags && (
                  <div className="drow">
                    <span>标签</span>
                    <input
                      className="dval"
                      placeholder="用空格分隔"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                    />
                  </div>
                )}
                {kind !== 'shop' &&
                  kind !== 'dream' &&
                  kind !== 'income' &&
                  kind !== 'research' && (
                  <div className="drow">
                    <span>链接</span>
                    <input
                      className="dval"
                      placeholder="https://…"
                      value={link}
                      onChange={(e) => setLink(e.target.value)}
                      autoCapitalize="off"
                      spellCheck={false}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {item.raw_input && item.raw_input.trim() && item.raw_input.trim() !== item.title.trim() && (
            <div className="dgroup raw-group">
              <div className="raw-head">
                <span>原始输入</span>
                <button type="button" className="raw-reparse" onClick={reparse} disabled={reparsing}>
                  {reparsing ? '解析中…' : '按原文重新解析'}
                </button>
              </div>
              <p className="raw-text">{item.raw_input}</p>
            </div>
          )}

          {item.photo && (
            <a className="photo-open" href={item.photo} target="_blank" rel="noreferrer">
              <Icon name="image" size={14} />
              查看原图
            </a>
          )}
        </div>

        <div className="sheet-foot">
          <button className="btn ghost danger" onClick={remove}>
            删除
          </button>
          <button className="btn primary" onClick={save} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  );
}
