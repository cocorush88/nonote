import dayjs, { type Dayjs } from 'dayjs';
import type { Exercise, Kind } from '../types';

export interface Draft {
  kind: Kind;
  title: string;
  note: string | null;
  due_at: string | null;
  remind_at: string | null;
  tags: string[];
  priority: number;
  amount: number | null;
  duration: number | null;
  distance: number | null;
  exercises: Exercise[] | null;
  link: string | null;
}

const WEEK: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 0,
};

const ACTION =
  /开[^，。,\s]{0,4}会|组会|例会|会议|答辩|评审|开题|开会|提交|交表|交稿|交作业|缴费|递交|交|发送|发我|发一下|发给|写|完成|联系|回复|回电|买|采购|约|预订|订|准备|整理|检查|确认|安排|提醒|取|寄|还钱|还款|付款|付钱|做|搞|处理|跟进|打电话|沟通|汇报|上传|下载|打印|报名|预约|体检|洗|修|看医生|去医院|面试|出差|搬家|报销|签|领取|填|核对|反馈|申请/;

const DREAM_RE =
  /梦见|梦到|做了?.{0,6}?梦(?!境)|做梦|噩梦|美梦|梦[里中]|梦记(?:下|录|住|一下)|记(?:录)?(?:一下|下|个|住)?(?:我的|这个|昨晚的|今天的)?的?梦(?=[\s，。,:：!！?？]|$|昨|今|我|梦)|^[\s，。:：,、]*(?:昨晚|今天|刚才|刚刚|凌晨|夜里|半夜|睡醒|醒来)?的?梦[\s:：,，。！!]/;

const DREAM_CMD_RE =
  /^(?:帮我|请|麻烦)?(?:把(?:这个|我的|今天的|昨晚的|刚才的)?梦(?:记一下|记录一下|记下来|记下|记录|记)|记一下|记录一下|记下|记录|记个梦|记个|记|备忘|提醒我)[:：,，\s]*(?:(?:我的|这个|今天的|昨晚的)?梦[:：,，\s]*)?/;

const DREAM_VERB_RE =
  /^(?:做了?[^，。,.!！?？]{0,6}?的?梦(?!境)|梦到|梦见|梦(?=[\s:：,，。])|做梦)[:：,，\s]*/;

export function isDreamText(s: string): boolean {
  return DREAM_RE.test(s.trim());
}

function parseDream(raw: string): Draft {
  const trimmed = raw.trim();
  const tags: string[] = [];
  const body = trimmed
    .replace(/#([^\s#，。；;、]+)/g, (_m, t: string) => {
      tags.push(t.toLowerCase());
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  const noteBody = body.replace(DREAM_CMD_RE, '').trim() || body;
  let core = noteBody;
  for (let i = 0; i < 2; i++) {
    const next = core
      .replace(/^(?:昨晚|今天|今早|今天早上|早上|刚才|刚刚|凌晨|夜里|半夜|睡醒后?|醒来后?|午睡时?|我)+(?:的)?\s*/, '')
      .replace(DREAM_VERB_RE, '')
      .trim();
    if (next === core) break;
    core = next;
  }
  const firstSentence = (core.split(/[。！？!?；;\r\n]/)[0] || core).trim();
  let title = firstSentence.replace(/^[，。、；;：:,\s]+|[，。、；;：:,\s]+$/g, '');
  if (!title) title = noteBody;
  if (title.length > 26) title = title.slice(0, 25).trimEnd() + '…';
  return {
    kind: 'dream',
    title,
    note: noteBody.slice(0, 1000),
    due_at: null,
    remind_at: null,
    tags: [...new Set(tags)].slice(0, 5),
    priority: 0,
    amount: null,
    duration: null,
    distance: null,
    exercises: null,
    link: null,
  };
}

const RESEARCH_PREFIX_RE =
  /^(?:科研|科研进展|科研记录|科研动态|研究进展|研究记录|课题进展|实验记录|实验进展|实验|进展|论文笔记|论文阅读|论文|文献笔记|文献|学习记录|学习笔记)\s*[:：]/;

const RESEARCH_NOUN_RE =
  /(仿真|实验|论文|文献|算法|模型|数据集|代码|脚本|程序|数据|建模|推导|证明|综述|调研|测试)/i;

const RESEARCH_FUTURE_RE = /(明天|后天|大后天|下周|下个月|月底前|月底|截止|ddl|提醒我|记得|别忘了|要交|准备)/i;

export function isResearchText(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (RESEARCH_PREFIX_RE.test(t)) return true;
  if (RESEARCH_FUTURE_RE.test(t) || /^(想法|灵感|备忘|注意|资料|参考)/.test(t)) return false;
  if (/(想买|要买|种草|加购|购物清单|安利|推荐|入手|蹲一个)/.test(t)) return false;
  if (/(买了|花了|付了|消费|结账|充值|付款|发了?红包)/.test(t)) return false;
  const past = /(今天|今日|昨天|昨晚|刚才|刚刚|上午|下午|晚上|早上|这周|本周|之前|最近)/.test(t);
  const learned = /(学了|学到了|学会了|学习)/.test(t);
  const workPhrase = /(做(?:的)?工作(?:是|：|:)|今天的工作|主要工作)/.test(t);
  const techVerb = /(仿真|调试|做实验|做了实验|跑仿真|跑了仿真|测试了|测了|建模|编程|编码|复现了|实现了|推导了|证明了)/.test(t);
  const genericWork = /(做了|干了|调了|搭了|画了|写了|跑了|读了|看了|接了|验证了|分析了|处理了|整理了|研究了|试了|搞了|弄了)/.test(t);
  const noun = RESEARCH_NOUN_RE.test(t);
  const hasLe = /了/.test(t);
  if (workPhrase && (noun || techVerb || past)) return true;
  if (learned && (past || /(学了|学到了|学会了)/.test(t))) return true;
  if (noun && (techVerb || genericWork) && (past || hasLe)) return true;
  if (techVerb && past && /(仿真|调试|做实验|跑仿真|建模|复现了|实现了|推导了|证明了)/.test(t)) return true;
  return false;
}

const RESEARCH_CMD_RE =
  /^(?:帮我|请|麻烦)?(?:科研(?:进展|记录|动态|日志)?|研究(?:进展|记录|动态|日志)?|课题(?:进展|记录)?|实验(?:记录|进展|日志)?|今日进展|进展|论文(?:笔记|阅读记录?)?|文献(?:笔记|阅读记录?)?|学习(?:记录|笔记|日志)?|记一下|记下|记录一下|记录)[:：,，\s]+/;

function researchTagHints(text: string): string[] {
  const map: [RegExp, string][] = [
    [/实验|测试|测量|测了|仪器|指标/i, '实验'],
    [/设计|实现|开发|搭建|系统|原型/i, '实现'],
    [/仿真|建模|模型|算法|代码|脚本|程序|数据集|python|matlab/i, '仿真'],
    [/分析|推导|证明|理论|验证/i, '分析'],
    [/论文|文献|综述|阅读|汇报/i, '论文'],
  ];
  const out: string[] = [];
  for (const [re, tag] of map) if (re.test(text) && !out.includes(tag)) out.push(tag);
  return out;
}

function parseResearch(raw: string): Draft {
  const trimmed = raw.trim();
  const tags: string[] = [];
  const body = trimmed
    .replace(/#([^\s#，。；;、]+)/g, (_m, t: string) => {
      tags.push(t.toLowerCase());
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  const noteBody = body.replace(RESEARCH_CMD_RE, '').trim() || body;
  let core = noteBody;
  for (let i = 0; i < 3; i++) {
    const next = core
      .replace(/^(?:今天|今日|昨天|昨晚|刚才|刚刚|上午|下午|晚上|早上|这周|本周|之前|最近|我)\s*/, '')
      .replace(/^做(?:的)?工作(?:是|：|:)?\s*/, '')
      .replace(/^主要工作(?:是|：|:)?\s*/, '')
      .trim();
    if (next === core) break;
    core = next;
  }
  const firstClause = (core.split(/[。！？!?；;\r\n，,]/)[0] || core).trim();
  let title = firstClause.replace(/^[，。、；;：:,\s]+|[，。、；;：:,\s]+$/g, '');
  if (!title) title = noteBody;
  if (title.length > 30) title = title.slice(0, 29).trimEnd() + '…';
  const merged = [...new Set([...tags, ...researchTagHints(trimmed)])];
  return {
    kind: 'research',
    title,
    note: noteBody.slice(0, 1000),
    due_at: null,
    remind_at: null,
    tags: merged.slice(0, 5),
    priority: 0,
    amount: null,
    duration: null,
    distance: null,
    exercises: null,
    link: null,
  };
}

const INCOME_STRONG_RE =
  /(工资|薪水|薪资|生活费|奖学金|助学金|补贴|津贴|奖金|稿费|兼职|外快|分红|利息|收益|压岁钱|退款|报销|进账|入账|到账|收入|赚了|挣了|存款|积蓄|余额|攒了|存了)/;
const INCOME_WEAK_RE = /(收到|收了|转账|给我转|打钱|红包|礼金|卖了|闲鱼)/;

export function isIncomeText(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (/(明天|后天|大后天|下周|下个月|月底前|月底|截止|ddl|提醒我|记得|别忘了)/i.test(t)) return false;
  if (/^(想法|灵感|备忘|注意|资料|参考)/.test(t)) return false;
  if (/(买了|花了|付了|消费|结账|充值|付款|发了?红包)/.test(t)) return false;
  if (/(想买|要买|种草|加购|购物清单|安利|推荐|入手|蹲一个)/.test(t)) return false;
  if (/(发了?红包|给.{0,4}红包|包红包)/.test(t)) return false;
  if (/^(?:给|借给|转给|还)/.test(t)) return false;
  return INCOME_STRONG_RE.test(t) || (INCOME_WEAK_RE.test(t) && /\d/.test(t));
}

function incomeCategory(s: string): string {
  if (/(存款|积蓄|余额|存了|攒了|存下)/.test(s)) return '存款';
  if (/(工资|薪水|薪资)/.test(s)) return '工资';
  if (/生活费/.test(s)) return '生活费';
  if (/(奖学金|助学金|补贴|津贴|奖金)/.test(s)) return '奖学金';
  if (/(兼职|稿费|外快)/.test(s)) return '兼职';
  if (/(理财|利息|分红|收益|基金|股票)/.test(s)) return '理财';
  if (/(报销|退款)/.test(s)) return '报销';
  if (/(红包|压岁钱|礼金)/.test(s)) return '红包';
  return '其他';
}

function pickIncomeAmount(s: string): { value: number | null; raw: string } {
  const re = /(?:[¥￥]\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(万|w|千|k)?\s*(?:元|块钱|块)?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const after = s.slice(m.index + m[0].length);
    if (/^\s*(?:月|日|号|年|点|分钟|小时|分|个|次|天|周|折|%|％)/.test(after)) continue;
    const n = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(n) || n <= 0) continue;
    const unit = (m[2] || '').toLowerCase();
    const mult = unit === '万' || unit === 'w' ? 10000 : unit === '千' || unit === 'k' ? 1000 : 1;
    const val = Math.round(n * mult * 100) / 100;
    if (val > 0 && val < 1e9) return { value: val, raw: m[0] };
  }
  return { value: null, raw: '' };
}

function parseIncome(raw: string, now: Dayjs): Draft {
  const trimmed = raw.trim();
  const tags: string[] = [];
  let text = trimmed
    .replace(/#([^\s#，。；;、]+)/g, (_m, t: string) => {
      tags.push(t.toLowerCase());
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  const am = pickIncomeAmount(text);
  if (am.raw) text = text.replace(am.raw, ' ').replace(/\s+/g, ' ').trim();

  const dm = trimmed.match(/昨天|前天|今天|今日/);
  const md = trimmed.match(/(\d{1,2})月(\d{1,2})[日号]?/);
  const tm =
    trimmed.match(/(上午|下午|晚上|中午|早上)?\s*(\d{1,2})[:：](\d{2})/) ||
    trimmed.match(/(上午|下午|晚上|中午|早上)?\s*(\d{1,2})\s*点(半)?/);
  let when: Dayjs | null = null;
  if (md) {
    let d = now.startOf('day').month(Number(md[1]) - 1).date(Number(md[2]));
    if (d.isAfter(now.endOf('day'))) d = d.subtract(1, 'year');
    when = d;
  } else if (dm) {
    const off = dm[0] === '昨天' ? -1 : dm[0] === '前天' ? -2 : 0;
    when = now.startOf('day').add(off, 'day');
  }
  let hh: number | null = null;
  let mm = 0;
  if (tm) {
    const h = Number(tm[2]);
    if (Number.isFinite(h) && h >= 0 && h <= 23) {
      hh = h;
      const rawMin = tm[3];
      mm = rawMin === '半' ? 30 : rawMin ? Number(rawMin) : 0;
      const pref = tm[1] || '';
      if ((pref === '下午' || pref === '晚上') && hh < 12) hh += 12;
      if (pref === '中午' && hh < 11) hh += 12;
      if (hh > 23 || !(mm >= 0 && mm <= 59)) {
        hh = null;
        mm = 0;
      }
    }
  }
  if (when) {
    when = when.hour(hh ?? now.hour()).minute(hh !== null ? mm : now.minute()).second(0);
  } else if (hh !== null) {
    when = now.startOf('day').hour(hh).minute(mm).second(0);
  }
  if (when) {
    text = text
      .replace(/(?:昨天|前天|今天|今日|上午|下午|晚上|中午|早上)?\s*\d{1,2}[:：]\d{2}/g, ' ')
      .replace(/(?:昨天|前天|今天|今日|上午|下午|晚上|中午|早上)?\s*\d{1,2}\s*点(?:半|\d{1,2}分?)?/g, ' ')
      .replace(/(?:昨天|前天|今天|今日)/g, ' ')
      .replace(/\d{1,2}月\d{1,2}[日号]?/g, ' ');
  }

  let core = text.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) {
    const before = core;
    core = core
      .replace(/^(?:记一下|记下|记录一下|记录|提醒我)[:：,，\s]*/, '')
      .replace(/^(?:我)?(?:目前|现在|现有|当前)?(?:的)?/, '')
      .replace(/^(?:收到|收了|赚了|挣了|存了|攒了|进账|入账|到账|收入|发了?工资|工资|发薪水|发奖金|发补贴|发生活费)[:：,，了\s]*/, '')
      .replace(/^(?:存款|积蓄|余额)[:：,，\s]*/, '')
      .replace(/^(?:有|到账|入账)[:：,，\s]*/, '')
      .trim();
    if (core === before) break;
  }
  core = core
    .replace(/(?:收入|进账|入账|到账|赚|挣|了)+$/g, '')
    .replace(/^[，。、；;：:,\s]+|[，。、；;：:,\s]+$/g, '')
    .trim();
  const cat = incomeCategory(trimmed);
  const coreTitle = /^(?:兼职|工资|生活费|奖学金|存款|理财|报销|红包|其他)$/.test(core) ? cat : core;
  const title = (coreTitle.slice(0, 26) || cat).slice(0, 26);
  if (!tags.length) tags.push(cat);

  return {
    kind: 'income',
    title,
    note: null,
    due_at: (when ?? now).toISOString(),
    remind_at: null,
    tags: [...new Set(tags)].slice(0, 5),
    priority: 0,
    amount: am.value,
    duration: null,
    distance: null,
    exercises: null,
    link: null,
  };
}

export function parseDrafts(text: string, now: Dayjs = dayjs()): Draft[] {
  return text
    .split(/\r?\n|；|;/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => parseOne(s, now));
}

function cnNum(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const D: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (s === '十') return 10;
  if (s.startsWith('十')) return 10 + (D[s[1]] ?? 0);
  if (s.length === 2 && s[1] === '十') return (D[s[0]] ?? NaN) * 10;
  if (s.length === 3 && s[1] === '十') return (D[s[0]] ?? NaN) * 10 + (D[s[2]] ?? 0);
  return D[s] ?? NaN;
}

function parseOne(raw: string, now: Dayjs): Draft {
  if (isDreamText(raw)) return parseDream(raw);
  const trimmedLine = raw.trim();
  const memoPrefix = /^(想法|灵感|备忘|注意|资料|参考)/.test(trimmedLine);
  const expenseRaw = /(买了|花了|付了|消费|结账|充值|付款|发了?红包)/.test(trimmedLine);
  const wishRaw = /(想买|要买|种草|加购|购物清单|安利|推荐|入手|蹲一个)/.test(trimmedLine);
  if (!memoPrefix && !expenseRaw && !wishRaw) {
    if (
      isResearchText(trimmedLine) &&
      !/(\d+(?:\.\d+)?\s*(?:分钟|min|小时|公里|千米|km|米|kg|公斤|千克)|\d+\s*组|半小时)/i.test(trimmedLine)
    ) {
      return parseResearch(raw);
    }
    if (isIncomeText(trimmedLine)) return parseIncome(raw, now);
  }
  let text = ` ${raw} `;
  const tags: string[] = [];
  text = text.replace(/#([^\s#，。；;、]+)/g, (_m, t: string) => {
    tags.push(t.toLowerCase());
    return ' ';
  });

  let link: string | null = null;
  const lm = text.match(/https?:\/\/[^\s，。；、）)】"']+/);
  if (lm) {
    link = lm[0];
    text = text.replace(lm[0], ' ');
  }

  let amount: number | null = null;
  const am =
    text.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)/) ||
    text.match(/(\d+(?:\.\d{1,2})?)\s*(?:元|块钱|块)(?![分发])/) ||
    text.match(/(?:买了|花了|付了|消费了?|充值了?|发了?红包)[^0-9]{0,10}(\d+(?:\.\d{1,2})?)(?![0-9.]*\s*(?:点|月|日|号|分钟|小时|个|杯|份|次|人))/);
  if (am) {
    const n = Number(am[1]);
    if (Number.isFinite(n) && n > 0) amount = Math.round(n * 100) / 100;
    const idx = am[0].lastIndexOf(am[1]);
    const keep = (am[0].slice(0, idx) + ' ' + am[0].slice(idx + am[1].length))
      .replace(/[¥￥]/g, ' ')
      .replace(/块钱|块|元/g, ' ');
    text = text.replace(am[0], () => keep);
  }

  const workoutLike =
    /(跑步|跑了|慢跑|晨跑|夜跑|健身|撸铁|游泳|蛙泳|自由泳|仰泳|蝶泳|骑行|骑车|打球|篮球|羽毛球|网球|足球|瑜伽|普拉提|跳绳|爬山|徒步|散步|走了|运动|锻炼)/.test(raw);
  let duration: number | null = null;
  let distance: number | null = null;
  if (workoutLike) {
    const nHalf = text.match(/([一二两])\s*个\s*半\s*小时/);
    const halfH = nHalf ? null : text.match(/半\s*个?\s*小时/);
    const comp = nHalf || halfH
      ? null
      : text.match(/((?:\d+(?:\.\d+)?)|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*小时\s*(?:零)?\s*((?:\d+)|[一二两三四五六七八九十]{1,3})\s*(?:分钟|分)/);
    const durM = nHalf || halfH || comp
      ? null
      : text.match(/((?:\d+(?:\.\d+)?)|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(分钟|min|小时|h)(?![a-z])/i);
    if (nHalf) {
      const d = cnNum(nHalf[1]) * 60 + 30;
      if (Number.isFinite(d) && d <= 1440) duration = d;
      text = text.replace(nHalf[0], ' ');
    } else if (halfH) {
      duration = 30;
      text = text.replace(halfH[0], ' ');
    } else if (comp) {
      const h = /^\d/.test(comp[1]) ? Number(comp[1]) : cnNum(comp[1]);
      const m = /^\d/.test(comp[2]) ? Number(comp[2]) : cnNum(comp[2]);
      const d = Math.round(h * 60 + m);
      if (Number.isFinite(d) && d > 0 && d <= 1440) duration = d;
      text = text.replace(comp[0], ' ');
    } else if (durM) {
      const n = /^\d/.test(durM[1]) ? Number(durM[1]) : cnNum(durM[1]);
      const isHour = /小时|^h$/i.test(durM[2]);
      const d = Math.round(isHour ? n * 60 : n);
      if (Number.isFinite(d) && d > 0 && d <= 1440) duration = d;
      text = text.replace(durM[0], ' ');
    }
    const km = text.match(/(\d+(?:\.\d{1,2})?)\s*(?:公里|千米|km)(?![a-z])/i);
    const mt = km ? null : text.match(/(\d+(?:\.\d{1,2})?)\s*米/);
    const d = km ? Math.round(Number(km[1]) * 1000) : mt ? Math.round(Number(mt[1])) : NaN;
    if (Number.isFinite(d) && d > 0 && d <= 2000000) distance = d;
  }

  const gymRe =
    /(健身|撸铁|卧推|深蹲|硬拉|划船|下拉|推举|弯举|飞鸟|引体|提踵|卷腹|平板支撑|俯卧撑|臂屈伸|侧平举)/;
  const gymLike = gymRe.test(raw) || /\d+(?:\.\d{1,2})?\s*(?:kg|公斤|千克)/i.test(raw);
  const exercises: Exercise[] = [];
  if (gymLike) {
    const segs = raw
      .split(/[，,、+＋]/)
      .map((s) => s.trim())
      .filter(Boolean);
    let pendingW: number | null = null;
    let pendingS: number | null = null;
    let pendingR: number | null = null;
    let cur: Exercise | null = null;
    for (const seg of segs) {
      const known = gymRe.test(seg);
      const wm = seg.match(/(\d+(?:\.\d{1,2})?)\s*(?:kg|公斤|千克)/i);
      const xm = seg.match(/(\d+)\s*[x×]\s*(\d+)/i);
      const sm = seg.match(/(\d+|[一二两三四五六七八九十]{1,3})\s*组/);
      const rm = seg.match(/每?组\s*(\d+|[一二两三四五六七八九十]{1,3})\s*(?:个|次)/);
      const range = seg.match(/(\d+)\s*[-~～至到]\s*(\d+)\s*(?:个|次)/);
      const rr = range ? null : seg.match(/(?<!第)(\d+|[一二两三四五六七八九十]{1,3})\s*(?:个|次)(?![a-z])/);
      let weight = wm && Number.isFinite(Number(wm[1])) ? Math.round(Number(wm[1]) * 10) / 10 : null;
      let sets: number | null = sm ? cnNum(sm[1]) : null;
      let reps: number | null = null;
      if (xm) {
        sets = Number(xm[1]);
        reps = Number(xm[2]);
      }
      if (rm) reps = cnNum(rm[1]);
      if (range) reps = Number(range[2]);
      else if (reps === null && rr) reps = cnNum(rr[1]);
      if (sets !== null && !(Number.isFinite(sets) && sets > 0 && sets <= 100)) sets = null;
      if (reps !== null && !(Number.isFinite(reps) && reps > 0 && reps <= 500)) reps = null;
      const hasVals = weight !== null || sets !== null || reps !== null;
      if (!known) {
        if (!hasVals) continue;
        if (cur) {
          if (cur.weight == null) cur.weight = weight;
          if (cur.sets == null) cur.sets = sets;
          if (cur.reps == null) cur.reps = reps;
        } else {
          pendingW = pendingW ?? weight;
          pendingS = pendingS ?? sets;
          pendingR = pendingR ?? reps;
        }
        continue;
      }
      const name = seg
        .replace(/#[^\s#，。；;、]+/g, ' ')
        .replace(/第[一二两三四五六七八九十\d]+\s*个?\s*动作/g, ' ')
        .replace(/(?:单只|每只|单边|每边)\s*(?=[\d一二两三四五六七八九十])/g, ' ')
        .replace(/(\d+(?:\.\d{1,2})?)\s*(?:kg|公斤|千克)/gi, ' ')
        .replace(/半\s*个?\s*小时/g, ' ')
        .replace(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(?:分钟|min|小时|h)(?![a-z])/gi, ' ')
        .replace(/(\d+(?:\.\d{1,2})?)\s*(?:公里|千米|km|米)(?![a-z])/gi, ' ')
        .replace(/(\d+)\s*[x×]\s*(\d+)/gi, ' ')
        .replace(/(\d+)\s*[-~～至到]\s*(\d+)\s*(?:个|次)/g, ' ')
        .replace(/(?<!第)(\d+|[一二两三四五六七八九十]{1,3})\s*组/g, ' ')
        .replace(/每?组\s*(\d+|[一二两三四五六七八九十]{1,3})\s*(?:个|次)/g, ' ')
        .replace(/(?<!第)(\d+|[一二两三四五六七八九十]{1,3})\s*(?:个|次)(?![a-z])/g, ' ')
        .replace(/今天|昨天|刚才/g, ' ')
        .replace(/^(健身|撸铁|练了)\s*[:：,，]?/g, ' ')
        .replace(/[，。,.:：;；、\s]+/g, ' ')
        .trim()
        .replace(/^(健身|撸铁|练了)\s+/, '')
        .trim();
      const framing = !name || ['健身', '撸铁', '练了'].includes(name) || /动作$/.test(name);
      if (framing) {
        if (cur && hasVals) {
          if (cur.weight == null) cur.weight = weight;
          if (cur.sets == null) cur.sets = sets;
          if (cur.reps == null) cur.reps = reps;
        }
        continue;
      }
      const ex: Exercise = {
        name: name.slice(0, 60),
        weight: weight ?? pendingW,
        sets: sets ?? pendingS,
        reps: reps ?? pendingR,
      };
      pendingW = pendingS = pendingR = null;
      exercises.push(ex);
      cur = ex;
    }
  }

  let due: Dayjs | null = null;
  const dayStart = now.startOf('day');

  const rel = text.match(/大后天|后天|明天|今天/);
  if (rel) {
    const off = { 今天: 0, 明天: 1, 后天: 2, 大后天: 3 }[rel[0]]!;
    due = dayStart.add(off, 'day');
    text = text.replace(rel[0], ' ');
  } else {
    const md = text.match(/(\d{1,2})月(\d{1,2})[日号]?/);
    if (md) {
      let d = dayStart.month(Number(md[1]) - 1).date(Number(md[2]));
      if (d.isBefore(dayStart)) d = d.add(1, 'year');
      due = d;
      text = text.replace(md[0], ' ');
    } else {
      const wk = text.match(/(下周|这周|本周|周|星期|礼拜)([一二三四五六日天1-7])/);
      if (wk) {
        let delta = (WEEK[wk[2]] - now.day() + 7) % 7;
        if (wk[1] === '下周' && delta === 0) delta = 7;
        due = dayStart.add(delta, 'day');
        text = text.replace(wk[0], ' ');
      }
    }
  }

  let hh: number | null = null;
  let mm = 0;
  const colon = text.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2})[:：](\d{2})/);
  const dian = colon
    ? null
    : text.match(
        /(凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*点(半|\d{1,2}分?)?/
      );
  const tm = colon || dian;
  if (tm) {
    hh = colon ? Number(tm[2]) : cnNum(tm[2]);
    if (Number.isNaN(hh)) hh = null;
    mm = colon
      ? Number(tm[3])
      : dian && tm[3] === '半'
        ? 30
        : dian && tm[3]
          ? Number(tm[3].replace('分', ''))
          : 0;
    const pref = tm[1] || '';
    if (hh !== null) {
      if ((pref === '下午' || pref === '傍晚' || pref === '晚上') && hh < 12) hh += 12;
      if (pref === '中午' && hh < 11) hh += 12;
      if (hh > 23) hh = null;
    }
    text = text.replace(tm[0], ' ');
    text = text.replace(/^\s*(之前|以前|前)/, ' ');
  }

  if (hh !== null) {
    if (due) {
      due = due.hour(hh).minute(mm).second(0);
    } else {
      let d = dayStart.hour(hh).minute(mm).second(0);
      if (d.isBefore(now)) d = d.add(1, 'day');
      due = d;
    }
  } else if (due) {
    due = due.hour(23).minute(59).second(0);
  }

  let title = text.replace(/\s+/g, ' ').trim();
  title = title.replace(/^(记一下|记下|提醒我|提醒一下|别忘了|记得|备忘|想法|灵感)[:：,，]?\s*/, '');
  title = title.replace(/^[，。、；;：:,\s]+|[，。、；;：:,\s]+$/g, '');
  if (!title) title = raw.trim();

  const trimmedRaw = raw.trim();
  const memoLike = /^(想法|灵感|备忘|记录|注意|资料|参考)/.test(trimmedRaw);
  const wishLike = /(想买|要买|种草|加购|购物清单|安利|推荐|入手|蹲一个)/.test(trimmedRaw);
  const expenseLike =
    /(买了|花了|付了|消费|结账|充值|付款|发了?红包)/.test(trimmedRaw) ||
    (amount !== null && !wishLike && /(买|吃|喝|打车|外卖)/.test(trimmedRaw));
  const shopLike = wishLike && !expenseLike;

  let kind: Kind;
  if (memoLike) kind = 'memo';
  else if (expenseLike) kind = 'expense';
  else if (shopLike) kind = 'shop';
  else if ((workoutLike || gymLike) && (duration !== null || exercises.length > 0 || distance !== null))
    kind = 'workout';
  else if (ACTION.test(title) || due !== null) kind = 'task';
  else if (amount !== null && !wishLike) kind = 'expense';
  else kind = 'memo';

  if (kind === 'expense') {
    title = title
      .replace(/^(买了|买|付了|花了|消费了?|发了(?=红包))/, '')
      .replace(/^(个|一个)(?=\S{2,})/, '')
      .trim() || title;
    if (!tags.length) tags.push('其他');
  }

  let note: string | null = null;
  const SPORTS: { re: RegExp; tag: string; name: string | null }[] = [
    { re: /跑步|慢跑|晨跑|夜跑|跑了|长跑|越野跑/, tag: '跑步', name: '跑步' },
    { re: /游泳|蛙泳|自由泳|仰泳|蝶泳/, tag: '游泳', name: '游泳' },
    { re: /骑行|骑车|单车|自行车/, tag: '骑行', name: '骑行' },
    { re: /健身|撸铁|力量/, tag: '健身', name: '健身' },
    { re: /瑜伽|普拉提/, tag: '瑜伽', name: null },
    { re: /篮球|羽毛球|网球|足球|排球|乒乓球|桌球|打球/, tag: '球类', name: null },
    { re: /爬山|登山|徒步|远足/, tag: '户外', name: null },
    { re: /散步|走路|步行|走了/, tag: '走路', name: '散步' },
  ];
  if (kind === 'workout') {
    if (exercises.length) {
      title = '健身';
      if (!tags.includes('健身')) tags.unshift('健身');
    } else {
      const rest = title
        .replace(
          /^(?:(?:今天|昨天|前天|刚才|刚刚|今早|今晨|昨晚|早上|晚上|下午|上午|中午)|我|是|去|了|的|在|运动了?|锻炼了?|练了|[:：,，\s])+/,
          ''
        )
        .trim();
      const hit = SPORTS.find((d) => d.re.test(trimmedRaw)) || SPORTS.find((d) => d.re.test(rest));
      let sportTitle = '';
      if (hit) {
        if (hit.name) sportTitle = hit.name;
        else {
          const m = trimmedRaw.match(hit.re) || rest.match(hit.re);
          sportTitle = m ? m[0] : hit.tag;
        }
      }
      let detail = rest;
      if (sportTitle && rest.startsWith(sportTitle)) {
        detail = rest.slice(sportTitle.length).replace(/^[:：,，、\s]+/, '');
      } else if (hit) {
        detail = detail.replace(hit.re, ' ').replace(/^[:：,，、\s]+/, '').trim();
      }
      detail = detail.replace(/[，,、；;]+$/g, '').trim();
      title =
        sportTitle ||
        rest
          .replace(/(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:个|下|次|组|趟|圈)/g, ' ')
          .replace(/[，,、\s]+/g, ' ')
          .trim() ||
        '运动';
      const pureDistance = /^[\d.\s]+(?:公里|千米|km|米)$/i.test(detail);
      if (detail && !pureDistance && detail !== title) note = detail.slice(0, 500);
      if (hit) {
        if (!tags.includes(hit.tag)) tags.unshift(hit.tag);
      } else if (!tags.length) {
        tags.push('运动');
      }
    }
  }

  let finalDue: Dayjs | null = null;
  if (kind === 'workout') finalDue = due ?? now;
  else if (kind === 'task' || kind === 'shop') finalDue = due;
  const iso = finalDue ? finalDue.toISOString() : null;

  return {
    kind,
    title,
    note,
    due_at: iso,
    remind_at: kind === 'task' ? iso : null,
    tags: [...new Set(tags)].slice(0, 5),
    priority: 0,
    amount,
    duration,
    distance: kind === 'workout' ? distance : null,
    exercises: kind === 'workout' && exercises.length ? exercises : null,
    link,
  };
}
