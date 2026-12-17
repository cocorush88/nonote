// 记一下 · 后端（Supabase Edge Function）
// 路由（挂在 /functions/v1/api 下）：
//   GET    /items         列出条目
//   POST   /items         新建条目
//   PATCH  /items/:id     更新条目
//   DELETE /items/:id     删除条目
//   POST   /capture       { text, image? } 自然语言（可带图片）解析并入库
//   POST   /transcribe    { audio: "data:audio/...;base64,..." } 语音转文字（返回 { text }）
//   POST   /tick          每分钟扫一次：到期提醒 + 每日晨报 + 每日记账/运动提醒 + 周日周报
//   GET    /settings      读取设置
//   PUT    /settings      { bark_url?, wecom_url?, daily_nudge_time?, daily_briefing_time?, daily_briefing_enabled? } 保存设置
//   GET    /report        最近一周的 AI 周报
//   GET    /dream-summary 最近的梦境 AI 小结
//   GET    /research-summary 最近的科研进展 AI 小结 + 简历素材
//   GET    /research-digest  每日科研速报（?force=1 换一批重新生成）
//   POST   /research-digest/push 把今天的科研速报推到 Bark / 企业微信
//   GET    /briefing      预览今天的晨报（只生成不推送）
//   POST   /briefing      生成晨报并推送到 Bark / 企业微信
//   POST   /test-push     发一条测试推送

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const API_TOKEN = Deno.env.get('API_TOKEN') ?? '';
const DS_KEY = Deno.env.get('DEEPSEEK_API_KEY') ?? '';
const DS_BASE = (Deno.env.get('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com').replace(/\/+$/, '');
const DS_MODEL = Deno.env.get('DEEPSEEK_MODEL') ?? 'deepseek-chat';
const DS_VISION_MODEL = Deno.env.get('DEEPSEEK_VISION_MODEL') ?? 'deepseek-flash';
const VISION_KEY = Deno.env.get('VISION_API_KEY') ?? '';
const VISION_BASE = (Deno.env.get('VISION_BASE_URL') ?? 'https://api.siliconflow.cn/v1').replace(/\/+$/, '');
const VISION_MODEL = Deno.env.get('VISION_MODEL') ?? 'Qwen/Qwen2.5-VL-72B-Instruct';
// 语音转文字（OpenAI 兼容 /audio/transcriptions）。默认复用 VISION_*（推荐硅基流动，SenseVoiceSmall 免费）
const ASR_KEY = Deno.env.get('ASR_API_KEY') || VISION_KEY;
const ASR_BASE = (Deno.env.get('ASR_BASE_URL') || VISION_BASE).replace(/\/+$/, '');
const ASR_MODEL = Deno.env.get('ASR_MODEL') || 'FunAudioLLM/SenseVoiceSmall';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

async function sb(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`db ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const FIELDS = [
  'kind',
  'title',
  'note',
  'due_at',
  'remind_at',
  'status',
  'tags',
  'priority',
  'amount',
  'duration',
  'distance',
  'exercises',
  'link',
  'photo',
  'raw_input',
  'source',
  'notified',
  'completed_at',
] as const;

const KINDS = new Set(['task', 'memo', 'expense', 'income', 'shop', 'workout', 'dream', 'research']);

function pickDuration(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 1440) return null;
  return Math.round(n);
}

function pickDistance(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 2000000) return null;
  return Math.round(n);
}

interface Exercise {
  name: string;
  weight: number | null;
  sets: number | null;
  reps: number | null;
}

function pickExercises(v: unknown): Exercise[] | null {
  if (!Array.isArray(v)) return null;
  const out: Exercise[] = [];
  for (const e of v.slice(0, 40)) {
    if (!e || typeof e !== 'object') continue;
    const name = String((e as Record<string, unknown>).name ?? '').trim().slice(0, 60);
    if (!name) continue;
    const w = Number((e as Record<string, unknown>).weight);
    const s = Number((e as Record<string, unknown>).sets);
    const r = Number((e as Record<string, unknown>).reps);
    out.push({
      name,
      weight: Number.isFinite(w) && w > 0 && w < 2000 ? Math.round(w * 10) / 10 : null,
      sets: Number.isInteger(s) && s > 0 && s <= 100 ? s : null,
      reps: Number.isInteger(r) && r > 0 && r <= 500 ? r : null,
    });
  }
  return out.length ? out : null;
}

function pickItem(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) if (body[f] !== undefined) out[f] = body[f];
  if (typeof out.title === 'string') out.title = out.title.trim().slice(0, 500);
  if (Array.isArray(out.tags)) out.tags = out.tags.map(String).slice(0, 8);
  if (typeof out.kind !== 'string' || !KINDS.has(out.kind)) delete out.kind;
  if (out.status !== 'open' && out.status !== 'done') delete out.status;
  if (out.amount !== undefined && out.amount !== null) {
    const n = Number(out.amount);
    if (!Number.isFinite(n) || n <= 0 || n >= 1e9) delete out.amount;
    else out.amount = Math.round(n * 100) / 100;
  }
  if (out.duration !== undefined) {
    if (out.duration === null) {
      out.duration = null;
    } else {
      const d = pickDuration(out.duration);
      if (d === null) delete out.duration;
      else out.duration = d;
    }
  }
  if (out.distance !== undefined) {
    if (out.distance === null) {
      out.distance = null;
    } else {
      const d = pickDistance(out.distance);
      if (d === null) delete out.distance;
      else out.distance = d;
    }
  }
  if ('exercises' in out) out.exercises = pickExercises(out.exercises);
  if (typeof out.link === 'string') {
    out.link = out.link.trim().slice(0, 2000);
    if (!/^https?:\/\//.test(out.link)) delete out.link;
  } else if (out.link !== undefined && out.link !== null) {
    delete out.link;
  }
  if (typeof out.photo === 'string') {
    out.photo = out.photo.trim().slice(0, 1500);
    if (!/^https?:\/\//.test(out.photo) && !out.photo.startsWith('data:image/')) delete out.photo;
  } else if (out.photo !== undefined && out.photo !== null) {
    delete out.photo;
  }
  return out;
}

function iso(v: unknown): string | null {
  if (!v || typeof v !== 'string') return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function cleanDraft(raw: any): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || '').trim().slice(0, 200);
  if (!title) return null;
  const amountRaw = Number(raw.amount);
  const dur = pickDuration(raw.duration);
  const dist = pickDistance(raw.distance);
  const exs = pickExercises(
    raw.exercise && typeof raw.exercise === 'object' ? [raw.exercise] : raw.exercises
  );
  const kind = KINDS.has(String(raw.kind)) ? String(raw.kind) : 'task';
  const noDue = kind === 'dream' || kind === 'research';
  const plain = noDue || kind === 'income';
  const money = kind === 'expense' || kind === 'income' || kind === 'shop';
  return {
    kind,
    title,
    note: raw.note ? String(raw.note).slice(0, 4000) : null,
    due_at: noDue ? null : iso(raw.due_at),
    remind_at: noDue ? null : iso(raw.remind_at),
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((t: unknown) => String(t).replace(/^#/, '').toLowerCase()).filter(Boolean).slice(0, 5)
      : [],
    priority: raw.priority === 1 ? 1 : 0,
    amount: money && Number.isFinite(amountRaw) && amountRaw > 0 && amountRaw < 1e9 ? Math.round(amountRaw * 100) / 100 : null,
    duration: plain ? null : dur,
    distance: plain ? null : dist,
    exercises: plain ? null : exs,
    link: !plain && typeof raw.link === 'string' && /^https?:\/\//.test(raw.link.trim()) ? raw.link.trim().slice(0, 2000) : null,
  };
}

function shanghaiNow() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return {
    date: d.toISOString().slice(0, 10),
    hhmm: d.toISOString().slice(11, 16),
    weekdayIndex: d.getUTCDay(),
    display: `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`,
    weekday: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getUTCDay()],
  };
}

function dayRangeShanghai(): { start: string; end: string } {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 8 * 3600 * 1000;
  return { start: new Date(start).toISOString(), end: new Date(start + 86400 * 1000).toISOString() };
}

function fmtShanghai(isoStr: string): string {
  const s = new Date(new Date(isoStr).getTime() + 8 * 3600 * 1000);
  const hh = String(s.getUTCHours()).padStart(2, '0');
  const mm = String(s.getUTCMinutes()).padStart(2, '0');
  return `${s.getUTCMonth() + 1}月${s.getUTCDate()}日 ${hh}:${mm}`;
}

const SYS_PROMPT = `你是「记一下」的任务整理引擎。用户会用自然语言随手丢来任务、ddl、想法、记账、收入与存款、想买的东西、运动记录、科研进展和学习记录，或者睡醒半梦半醒时用语音口述的梦，也可能直接附上一张图片。有图片时请把图片内容和文字合在一起理解（图片可能是商品截图、购物小票、付款截图、实验照片或推荐帖）。你要把这一切整理成结构化 JSON。

只输出 JSON，不要 Markdown 代码块。格式：
{"reply":"一句话中文回执","items":[{"kind":"task|memo|expense|income|shop|workout|dream|research","title":"简洁标题","note":"补充说明或 null","due_at":"ISO8601 带 +08:00 或 null","remind_at":"ISO8601 带 +08:00 或 null","tags":["标签"],"priority":0,"amount":数字或null,"duration":数字或null,"distance":米数或null,"exercise":{"name":"高位下拉","weight":31.5,"sets":4,"reps":null}或null,"link":"https://... 或 null"}]}

规则：
1. kind：
   - task：有明确行动或交付的事；
   - memo：想法、资料、备忘，无需行动；
   - expense：已经花了钱（买了、花了、付了、结账、充值）。amount 必填，纯数字（单位元，不带符号）；title 写买了什么；
   - income：收入或存款（收到钱、到账、进账、发工资、生活费、奖学金、兼职、理财收益、退款、收到的红包，以及「现有存款 / 目前存款 5 万 / 存了 3000」这类记录存款的话；发红包、给别人发红包算 expense）。amount 提取数字（「5 万」写成 50000），title 写收入名（如「工资」「生活费」「存款」）；现有存款/积蓄/余额用标题「存款」、tags 第一个为「存款」；
   - shop：想买、种草、购物清单、别人推荐的东西。价格可见才填 amount；链接可见才填 link，绝不编造；
   - workout：已经发生的运动（跑步、健身、游泳、骑行、瑜伽、球类、爬山、散步、跳绳等）。duration 是分钟数（整数），一定要尽量填：半小时=30，1 小时=60，1 小时 20 分=80，两个半小时=150；即使时长夹在细节里也要提取（如「蛙泳600米，自由泳练习10分钟」→ duration=10，「跑步5公里30分钟」→ duration=30）；只有真的完全没提时长时才置 null。distance 是距离（换算成米，整数）：游泳、跑步、骑行、爬山、散步等有距离的都要填（600米→600，5公里→5000），没提就置 null；
   - dream：梦境记录（用户说「梦见 / 梦到 / 做了个梦 / 记个梦 / 做梦」，通常是睡醒后半梦半醒间的语音口述），见规则 11；
   - research：科研进展 / 学习记录（用户汇报自己已经做了什么、学了什么、用了什么方法，如「今天做了三组仿真并对比了结果，学了一种新的建模方法」「之前用新方法测了一轮数据」「科研：…」），见规则 12。
2. expense / shop 的 tags 用作分类，第一个标签必须是分类名，从这些里选最贴切的：餐饮、交通、购物、数码、服饰、家居、美妆、食品、娱乐、健康、学习、其他。expense 没有更合适的就用「其他」；shop 至少给一个分类。income 的 tags 第一个也是分类名，从 工资、生活费、奖学金、兼职、理财、报销、红包、存款、其他 里选最贴切的；「现有存款 / 目前存款 / 积蓄 / 存了」都归「存款」。
3. expense 的 due_at 用消费发生时间（没说就用当前时间），remind_at 为 null。income 的 due_at 用收到钱 / 存款记录发生时间（没说就用当前时间），remind_at 为 null。shop 一般没有时间，除非用户明说。workout 的 due_at 用运动发生时间（没说就用当前时间），remind_at 为 null；tags 第一个是运动类型，从 跑步、健身、游泳、骑行、瑜伽、球类、户外、走路、其他 里选最贴切的。
4. 时间（用户消息里会给出当前上海时间）：
   - 相对日期（明天、下周三、下月3号）必须换算成具体日期；
   - 只说了日期没说时间 → due_at 为当天 23:59；
   - 给了具体时间 → remind_at 默认等于 due_at；
   - 用户说“提前 X 分钟/小时提醒” → remind_at = due_at 减去 X；
   - 信息不足不要编造，置 null。
5. 一句话里有多个独立事项时，拆成多条 items。
6. title 不超过 30 字，保留人名、数字、地点、交付物等关键信息，去掉“记一下、提醒我、别忘了”之类口头词；补充细节放 note。workout 的 title 只写运动项目（如「跑步」「游泳」「健身」「骑行」），不要带时长和距离；具体细节放 note，例如「今天是游泳，蛙泳600米，自由泳练习10分钟」→ title「游泳」、note「蛙泳600米，自由泳练习10分钟」、duration 10、distance 600。
7. #标签 放进 tags（去掉 #，小写，最多 3 个）；紧急或重要的事项 priority 置 1，其他 0。只有 workout 使用 duration、distance、exercise(s)，其他类型一律 null。
8. link 只从用户消息或图片里出现过的网址提取；图片里如果能看到商品名但没有链接，link 留 null。
9. reply 只写一行简短中文，如“记下了：明天 15:00 前发报告”或“记账 ¥32：咖啡”或“收入记下了：生活费 ¥2000”或“存款记下了：¥50000”或“运动记下了：游泳 10 分钟 600 米”或“梦记下了：在找不到的教室里考试”或“科研进展记下了：完成了三组仿真对比”。
10. 健身房动作（高位下拉、卧推、深蹲、硬拉、坐姿划船、推举、弯举、飞鸟、引体向上、俯卧撑等器械/自重动作）：kind=workout，title 固定为“健身”，tags 第一个为“健身”，duration 如果用户说了总时长（如“练了一个小时”）就填总时长，没说就 null；每个动作输出一条 item，exercise 只含这一个动作：name 写动作名（去掉“第几个动作”“单只/每只/每边”等修饰）；weight 取公斤数字（31.5kg → 31.5），自重动作 weight 可为 null；sets 为组数；reps 为次数（“5-6 个”取 6），没说就 null。一条消息里有多个动作时拆成多条 workout items（它们属于同一场训练），系统会自动合并进当天同一条健身记录。reply 如“记下了：高位下拉 31.5kg × 4 组、坐姿划船 31.5kg × 4 组”。
11. 梦境记录（「记个梦，昨晚梦见…」「梦到一个…」「我做了个很长的梦…」，常是半梦半醒时的语音口述，可能有口语、重复、没标点）：kind="dream"；title 用 10~20 字概括梦的核心画面或情节（如「在找不到的教室里考试」「被追着跑进老房子」）；note 完整保留用户口述的梦境原文，只去掉“记一下 / 帮我记个梦 / 记个梦”这类口令，不改写、不删细节、不评价、不加分析；due_at 和 remind_at 都为 null；tags 给 1~2 个主题词（如 学校、追逐、家人、坠落、焦虑）；amount、duration、distance、exercise、link 一律 null；就算内容里出现跑步、买、考试、钱之类的词，只要是在讲梦，也必须是 dream，不要拆成多条。
12. 科研进展 / 学习记录（用户汇报已经做过的事、学到的东西、用过的方法，如「今天做了三组仿真并对比了结果，学了一种新的建模方法」「之前用新方法测了一轮数据」「科研：…」「实验记录：…」「论文笔记：…」「学习记录：…」）：kind="research"；这是在为以后写简历攒技术经历，要如实记录；title 用 10~30 字概括这次进展的核心动作和对象（如「完成三组仿真并对比结果」「用新方法测试了一轮数据」），保留专业名词、方法、指标，不要用“今天的工作”这种空泛说法；note 尽量完整保留用户原话（只去掉“科研：/实验记录：/记一下”这类口令），专业名词、方法名、指标、数字一个都别丢，可做轻微通顺整理；tags 给 1~3 个研究方向或技能词（如 实验、仿真、测试、分析、论文），小写；due_at、remind_at、amount、duration、distance、exercise、link 一律 null。已经发生的科研/学习汇报优先判成 research，不要判成 task 或 workout；只有明确是未来计划（如「明天要跑一组仿真」「下周三前把实验做完」「提醒我…」）才判成 task。一段话讲同一件事的多个步骤算一条，不要拆开。`;

async function llmParse(text: string, images?: string[]): Promise<{ reply: string; items: any[] }> {
  const now = shanghaiNow();
  const head = `当前时间：${now.display}（${now.weekday}，时区 Asia/Shanghai）\n用户输入：\n${text || '（无文字，只有图片）'}`;
  const imgs = (images || []).filter(Boolean).slice(0, 4);
  const userContent = imgs.length
    ? [
        { type: 'text', text: head },
        ...imgs.map((url) => ({ type: 'image_url', image_url: { url } })),
      ]
    : head;
  const res = await fetch(`${DS_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: imgs.length ? DS_VISION_MODEL : DS_MODEL,
      temperature: 0.2,
      max_tokens: 1200,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYS_PROMPT },
        { role: 'user', content: userContent },
      ],
    }),
  });
  if (!res.ok) throw new Error(`deepseek ${res.status}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(content);
  return {
    reply: typeof parsed.reply === 'string' ? parsed.reply : '',
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}

const ACTION_RE =
  /开会|提交|交表|交稿|交作业|缴费|递交|交|发送|发我|发一下|发给|写|完成|联系|回复|回电|买|采购|约|预订|订|准备|整理|检查|确认|安排|提醒|取|寄|还钱|还款|付款|付钱|做|搞|处理|跟进|打电话|沟通|汇报|上传|下载|打印|报名|预约|体检|洗|修|看医生|去医院|面试|出差|搬家|报销|签|领取|填|核对|反馈|申请/;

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

const DREAM_RE =
  /梦见|梦到|做了?.{0,6}?梦(?!境)|做梦|噩梦|美梦|梦[里中]|梦记(?:下|录|住|一下)|记(?:录)?(?:一下|下|个|住)?(?:我的|这个|昨晚的|今天的)?的?梦(?=[\s，。,:：!！?？]|$|昨|今|我|梦)|^[\s，。:：,、]*(?:昨晚|今天|刚才|刚刚|凌晨|夜里|半夜|睡醒|醒来)?的?梦[\s:：,，。！!]/;

const DREAM_CMD_RE =
  /^(?:帮我|请|麻烦)?(?:把(?:这个|我的|今天的|昨晚的|刚才的)?梦(?:记一下|记录一下|记下来|记下|记录|记)|记一下|记录一下|记下|记录|记个梦|记个|记|备忘|提醒我)[:：,，\s]*(?:(?:我的|这个|今天的|昨晚的)?梦[:：,，\s]*)?/;

const DREAM_VERB_RE =
  /^(?:做了?[^，。,.!！?？]{0,6}?的?梦(?!境)|梦到|梦见|梦(?=[\s:：,，。])|做梦)[:：,，\s]*/;

function dreamDraft(raw: string): Record<string, unknown> {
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

function cnNum(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const D: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (s === '十') return 10;
  if (s.startsWith('十')) return 10 + (D[s[1]] ?? 0);
  if (s.length === 2 && s[1] === '十') return (D[s[0]] ?? NaN) * 10;
  if (s.length === 3 && s[1] === '十') return (D[s[0]] ?? NaN) * 10 + (D[s[2]] ?? 0);
  return D[s] ?? NaN;
}

const RESEARCH_PREFIX_RE =
  /^(?:科研|科研进展|科研记录|科研动态|研究进展|研究记录|课题进展|实验记录|实验进展|实验|进展|论文笔记|论文阅读|论文|文献笔记|文献|学习记录|学习笔记)\s*[:：]/;

const RESEARCH_NOUN_RE =
  /(仿真|实验|论文|文献|算法|模型|数据集|代码|脚本|程序|数据|建模|推导|证明|综述|调研|测试)/i;

const RESEARCH_FUTURE_RE = /(明天|后天|大后天|下周|下个月|月底前|月底|截止|ddl|提醒我|记得|别忘了|要交|准备)/i;

function isResearchText(s: string): boolean {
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

function researchDraft(raw: string): Record<string, unknown> {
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

function isIncomeText(s: string): boolean {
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

function incomeDueIso(text: string, nowS: Date): string | null {
  const dm = text.match(/昨天|前天|今天|今日/);
  const md = text.match(/(\d{1,2})月(\d{1,2})[日号]?/);
  const t =
    text.match(/(上午|下午|晚上|中午|早上)?\s*(\d{1,2})[:：](\d{2})/) ||
    text.match(/(上午|下午|晚上|中午|早上)?\s*(\d{1,2})\s*点/);
  if (!dm && !md && !t) return null;
  let y = nowS.getUTCFullYear();
  let mo = nowS.getUTCMonth() + 1;
  let da = nowS.getUTCDate();
  if (md) {
    mo = Number(md[1]);
    da = Number(md[2]);
  } else if (dm) {
    const off = dm[0] === '昨天' ? -1 : dm[0] === '前天' ? -2 : 0;
    const d = new Date(Date.UTC(y, mo - 1, da + off));
    y = d.getUTCFullYear();
    mo = d.getUTCMonth() + 1;
    da = d.getUTCDate();
  }
  let hh = nowS.getUTCHours();
  let mm = nowS.getUTCMinutes();
  if (t) {
    const h = Number(t[2]);
    const m = t[3] ? Number(t[3]) : 0;
    if (Number.isFinite(h) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hh = h;
      mm = m;
      if ((t[1] === '下午' || t[1] === '晚上') && hh < 12) hh += 12;
      if (t[1] === '中午' && hh < 11) hh += 12;
    }
  }
  const p = (n: number) => String(n).padStart(2, '0');
  return `${y}-${p(mo)}-${p(da)}T${p(hh)}:${p(mm)}:00+08:00`;
}

function incomeDraft(raw: string, nowS: Date): Record<string, unknown> {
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
  const due = incomeDueIso(trimmed, nowS);
  if (due) {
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
    due_at: due || new Date().toISOString(),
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

function fallbackParse(text: string): { reply: string; items: any[] } {
  const nowS = new Date(Date.now() + 8 * 3600 * 1000);
  const items = text
    .split(/\r?\n|；|;/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      if (DREAM_RE.test(line.trim())) return dreamDraft(line);
      const rawLine = line.trim();
      const memoPrefix = /^(想法|灵感|备忘|记录|注意|资料|参考)/.test(rawLine);
      const expenseRaw = /(买了|花了|付了|消费|结账|充值|付款|发了?红包)/.test(rawLine);
      const wishRaw = /(想买|要买|种草|加购|购物清单|安利|推荐|入手|蹲一个)/.test(rawLine);
      if (!memoPrefix && !expenseRaw && !wishRaw) {
        if (
          isResearchText(rawLine) &&
          !/(\d+(?:\.\d+)?\s*(?:分钟|min|小时|公里|千米|km|米|kg|公斤|千克)|\d+\s*组|半小时)/i.test(rawLine)
        ) {
          return researchDraft(line);
        }
        if (isIncomeText(rawLine)) return incomeDraft(line, nowS);
      }
      let body = line;
      let due: string | null = null;

      const tags: string[] = [];
      body = body.replace(/#([^\s#，。；;、]+)/g, (_m, t: string) => {
        tags.push(t.toLowerCase());
        return ' ';
      });

      let link: string | null = null;
      const lm = body.match(/https?:\/\/[^\s，。；、）)】"']+/);
      if (lm) {
        link = lm[0];
        body = body.replace(lm[0], ' ');
      }

      let amount: number | null = null;
      const am =
        body.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)/) ||
        body.match(/(\d+(?:\.\d{1,2})?)\s*(?:元|块钱|块)(?![分发])/) ||
        body.match(/(?:买了|花了|付了|消费了?|充值了?|发了?红包)[^0-9]{0,10}(\d+(?:\.\d{1,2})?)(?![0-9.]*\s*(?:点|月|日|号|分钟|小时|个|杯|份|次|人))/);
      if (am) {
        const n = Number(am[1]);
        if (Number.isFinite(n) && n > 0) amount = Math.round(n * 100) / 100;
        const idx = am[0].lastIndexOf(am[1]);
        const keep = (am[0].slice(0, idx) + ' ' + am[0].slice(idx + am[1].length))
          .replace(/[¥￥]/g, ' ')
          .replace(/块钱|块|元/g, ' ');
        body = body.replace(am[0], () => keep);
      }

      const trimmed = line.trim();
      const workoutLike =
        /(跑步|跑了|慢跑|晨跑|夜跑|健身|撸铁|游泳|蛙泳|自由泳|仰泳|蝶泳|骑行|骑车|打球|篮球|羽毛球|网球|足球|瑜伽|普拉提|跳绳|爬山|徒步|散步|走了|运动|锻炼)/.test(trimmed);
      let duration: number | null = null;
      let distance: number | null = null;
      if (workoutLike) {
        const nHalf = body.match(/([一二两])\s*个\s*半\s*小时/);
        const halfH = nHalf ? null : body.match(/半\s*个?\s*小时/);
        const comp = nHalf || halfH
          ? null
          : body.match(/((?:\d+(?:\.\d+)?)|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*小时\s*(?:零)?\s*((?:\d+)|[一二两三四五六七八九十]{1,3})\s*(?:分钟|分)/);
        const durM = nHalf || halfH || comp
          ? null
          : body.match(/((?:\d+(?:\.\d+)?)|[一二两三四五六七八九十]{1,3})\s*(?:个)?\s*(分钟|min|小时|h)(?![a-z])/i);
        if (nHalf) {
          const d = cnNum(nHalf[1]) * 60 + 30;
          if (Number.isFinite(d) && d <= 1440) duration = d;
          body = body.replace(nHalf[0], ' ');
        } else if (halfH) {
          duration = 30;
          body = body.replace(halfH[0], ' ');
        } else if (comp) {
          const h = /^\d/.test(comp[1]) ? Number(comp[1]) : cnNum(comp[1]);
          const m = /^\d/.test(comp[2]) ? Number(comp[2]) : cnNum(comp[2]);
          const d = Math.round(h * 60 + m);
          if (Number.isFinite(d) && d > 0 && d <= 1440) duration = d;
          body = body.replace(comp[0], ' ');
        } else if (durM) {
          const n = /^\d/.test(durM[1]) ? Number(durM[1]) : cnNum(durM[1]);
          const isHour = /小时|^h$/i.test(durM[2]);
          const d = Math.round(isHour ? n * 60 : n);
          if (Number.isFinite(d) && d > 0 && d <= 1440) duration = d;
          body = body.replace(durM[0], ' ');
        }
        const km = body.match(/(\d+(?:\.\d{1,2})?)\s*(?:公里|千米|km)(?![a-z])/i);
        const mt = km ? null : body.match(/(\d+(?:\.\d{1,2})?)\s*米/);
        const d = km ? Math.round(Number(km[1]) * 1000) : mt ? Math.round(Number(mt[1])) : NaN;
        if (Number.isFinite(d) && d > 0 && d <= 2000000) distance = d;
      }

      const gymRe =
        /(健身|撸铁|卧推|深蹲|硬拉|划船|下拉|推举|弯举|飞鸟|引体|提踵|卷腹|平板支撑|俯卧撑|臂屈伸|侧平举)/;
      const gymLike = gymRe.test(trimmed) || /\d+(?:\.\d{1,2})?\s*(?:kg|公斤|千克)/i.test(trimmed);
      const exercises: Exercise[] = [];
      if (gymLike) {
        const segs = trimmed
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
          const weight = wm && Number.isFinite(Number(wm[1])) ? Math.round(Number(wm[1]) * 10) / 10 : null;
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

      const rel = body.match(/今天|明天|后天/);
      const dayOff = rel ? (rel[0] === '今天' ? 0 : rel[0] === '明天' ? 1 : 2) : 0;
      if (rel) body = body.replace(rel[0], ' ');
      const tm =
        body.match(/(上午|下午|晚上|中午|早上)?\s*(\d{1,2})[:：](\d{2})/) ||
        body.match(/(上午|下午|晚上|中午|早上)?\s*(\d{1,2})\s*点/);
      if (tm) {
        let h = Number(tm[2]);
        const m = tm[3] ? Number(tm[3]) : 0;
        if ((tm[1] === '下午' || tm[1] === '晚上') && h < 12) h += 12;
        const d = new Date(nowS.getTime() + dayOff * 86400 * 1000);
        if (!rel && h < nowS.getUTCHours()) d.setUTCDate(d.getUTCDate() + 1);
        const y = d.getUTCFullYear();
        const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
        const da = String(d.getUTCDate()).padStart(2, '0');
        due = `${y}-${mo}-${da}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+08:00`;
        body = body.replace(tm[0], ' ');
      } else if (rel) {
        const d = new Date(nowS.getTime() + dayOff * 86400 * 1000);
        const y = d.getUTCFullYear();
        const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
        const da = String(d.getUTCDate()).padStart(2, '0');
        due = `${y}-${mo}-${da}T23:59:00+08:00`;
      }

      let title = body.replace(/\s+/g, ' ').replace(/^[，。,.\s]+|[，。,.\s]+$/g, '').trim() || line;
      title = title.replace(/^(记一下|记下|提醒我|提醒一下|别忘了|记得|备忘|想法|灵感|买了|买|付了|花了|消费了?)[:：,，]?\s*/, '');

      const memoLike = /^(想法|灵感|备忘|记录|注意|资料|参考)/.test(trimmed);
      const wishLike = /(想买|要买|种草|加购|购物清单|安利|推荐|入手|蹲一个)/.test(trimmed);
      const expenseLike =
        /(买了|花了|付了|消费|结账|充值|付款|发了?红包)/.test(trimmed) ||
        (amount !== null && !wishLike && /(买|吃|喝|打车|外卖)/.test(trimmed));
      const shopLike = wishLike && !expenseLike;

      let kind = 'task';
      if (memoLike) kind = 'memo';
      else if (expenseLike) kind = 'expense';
      else if (shopLike) kind = 'shop';
      else if ((workoutLike || gymLike) && (duration !== null || exercises.length > 0 || distance !== null)) kind = 'workout';
      else if (!ACTION_RE.test(title)) kind = 'memo';

      if (kind !== 'task' && kind !== 'shop' && kind !== 'workout') due = null;
      let note: string | null = null;
      if (kind === 'expense') {
        title = title
          .replace(/^(买了|买|付了|花了|消费了?|发了(?=红包))/, '')
          .replace(/^(个|一个)(?=\S{2,})/, '')
          .trim() || title;
        if (!tags.length) tags.push('其他');
      }
      if (kind === 'workout') {
        due = due || new Date().toISOString();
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
          const hit = SPORTS.find((d) => d.re.test(trimmed)) || SPORTS.find((d) => d.re.test(rest));
          let sportTitle = '';
          if (hit) {
            if (hit.name) sportTitle = hit.name;
            else {
              const m = trimmed.match(hit.re) || rest.match(hit.re);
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

      return {
        kind,
        title,
        note,
        due_at: due,
        remind_at: kind === 'task' ? due : null,
        tags: [...new Set(tags)].slice(0, 5),
        priority: 0,
        amount,
        duration,
        distance: kind === 'workout' ? distance : null,
        exercises: kind === 'workout' && exercises.length ? exercises : null,
        link,
      };
    });
  const first: any = items[0];
  let reply = `（简单解析）已记下 ${items.length} 项`;
  if (items.length && items.every((i: any) => i.kind === 'research')) {
    reply = `（简单解析）科研进展记下了：${first.title}`;
  } else if (items.length && items.every((i: any) => i.kind === 'income')) {
    const cat = Array.isArray(first.tags) ? first.tags[0] : '';
    reply = `（简单解析）${cat === '存款' ? '存款' : '收入'}记下了：${first.title}${first.amount != null ? ` ¥${first.amount}` : ''}`;
  }
  return { reply, items };
}

let bucketReady = false;

async function ensureBucket() {
  if (bucketReady) return;
  try {
    await fetch(`${SB_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: 'photos', name: 'photos', public: true }),
    });
    bucketReady = true;
  } catch {
    /* 已存在或无权限，下一次上传再试 */
  }
}

async function uploadPhoto(dataUrl: string): Promise<string | null> {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  let bytes: Uint8Array;
  try {
    const bin = atob(m[2]);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch {
    return null;
  }
  if (bytes.length > 8 * 1024 * 1024) return null;
  const ext = m[1] === 'image/png' ? 'png' : m[1] === 'image/webp' ? 'webp' : 'jpg';
  const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  try {
    await ensureBucket();
    const res = await fetch(`${SB_URL}/storage/v1/object/photos/${path}`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': m[1],
        'x-upsert': 'true',
      },
      body: bytes,
    });
    if (!res.ok) return null;
    return `${SB_URL}/storage/v1/object/public/photos/${path}`;
  } catch {
    return null;
  }
}

async function visionDescribe(dataUrl: string): Promise<string | null> {
  if (!VISION_KEY) return null;
  try {
    const res = await fetch(`${VISION_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${VISION_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: VISION_MODEL,
        temperature: 0.1,
        max_tokens: 600,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: '看这张图片：如果是商品或推荐截图，读出商品名称、价格、平台、画面上可见的任何链接；如果是购物小票或付款截图，读出商家、总金额、主要明细和日期；其他图片用一句话描述。只输出简洁中文，保留所有数字、价格和链接。',
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const c = data?.choices?.[0]?.message?.content;
    return typeof c === 'string' && c.trim() ? c.trim().slice(0, 1000) : null;
  } catch {
    return null;
  }
}

const ASR_MAX_BYTES = 8_000_000;
const ASR_TYPES: Record<string, { ext: string; type: string }> = {
  'audio/webm': { ext: 'webm', type: 'audio/webm' },
  'audio/ogg': { ext: 'ogg', type: 'audio/ogg' },
  'audio/mp4': { ext: 'mp4', type: 'audio/mp4' },
  'audio/m4a': { ext: 'm4a', type: 'audio/mp4' },
  'audio/x-m4a': { ext: 'm4a', type: 'audio/mp4' },
  'audio/aac': { ext: 'aac', type: 'audio/aac' },
  'audio/mpeg': { ext: 'mp3', type: 'audio/mpeg' },
  'audio/mp3': { ext: 'mp3', type: 'audio/mpeg' },
  'audio/wav': { ext: 'wav', type: 'audio/wav' },
  'audio/x-wav': { ext: 'wav', type: 'audio/wav' },
  'audio/flac': { ext: 'flac', type: 'audio/flac' },
};

function decodeAudioDataUrl(raw: string): { bytes: Uint8Array; ext: string; type: string } | null {
  if (!raw || raw.length > 13_000_000) return null;
  const comma = raw.indexOf(',');
  if (comma < 0 || comma > 200) return null;
  const m = /^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64$/i.exec(raw.slice(0, comma));
  if (!m) return null;
  const entry = ASR_TYPES[m[1].toLowerCase()];
  if (!entry) return null;
  try {
    const bin = atob(raw.slice(comma + 1));
    if (!bin.length || bin.length > ASR_MAX_BYTES) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, ext: entry.ext, type: entry.type };
  } catch {
    return null;
  }
}

async function transcribeAudio(bytes: Uint8Array, ext: string, mime: string): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), `voice.${ext}`);
  form.append('model', ASR_MODEL);
  let res: Response;
  try {
    res = await fetch(`${ASR_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ASR_KEY}` },
      body: form,
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    const name = (e as Error)?.name || '';
    if (name === 'TimeoutError' || name === 'AbortError') throw new Error('语音识别超时了，再试一次');
    throw new Error('连不上语音识别服务，稍后再试');
  }
  const text = await res.text();
  if (!res.ok) {
    let msg = '';
    try {
      const j = JSON.parse(text);
      msg = String(j?.message || j?.error || '').trim();
    } catch {
      /* ignore */
    }
    if (res.status === 401 || res.status === 403) throw new Error('语音识别密钥无效，检查 ASR_API_KEY');
    if (res.status === 429) throw new Error('语音识别有点忙，稍后再说一次');
    throw new Error(`语音识别失败（${res.status}）${msg ? `：${msg.slice(0, 120)}` : ''}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* ignore */
  }
  const out = typeof data?.text === 'string' ? data.text.trim() : '';
  if (!out) throw new Error('没听清，再说一次试试');
  return out.slice(0, 2000);
}

function fmtEx(e: Exercise): string {
  let s = e.name;
  if (e.weight != null) s += ` ${e.weight}kg`;
  if (e.sets != null) s += ` ${e.sets} 组`;
  if (e.reps != null) s += e.sets != null ? ` × ${e.reps} 次` : ` ${e.reps} 个`;
  return s;
}

async function saveItems(
  rawItems: any[],
  text: string,
  source: string
): Promise<{ items: any[]; merged: string[]; newGym: string[]; created: string[] }> {
  const recs = rawItems.map(cleanDraft).filter(Boolean) as Record<string, unknown>[];
  if (!recs.length) {
    recs.push({
      kind: 'memo',
      title: text.trim().slice(0, 120),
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

  const results: any[] = [];
  const merged: string[] = [];
  const created: string[] = [];
  const toInsert: Record<string, unknown>[] = [];
  const { start, end } = dayRangeShanghai();
  let todaySessions: any[] | null = null;
  let pendingGym: Record<string, unknown> | null = null;
  const newGymExs: Exercise[] = [];

  for (const rec of recs) {
    const exs = rec.exercises as Exercise[] | null;
    if (rec.kind === 'workout' && exs?.length) {
      if (todaySessions === null) {
        todaySessions =
          (await sb(
            `items?select=id,title,tags,exercises&kind=eq.workout&due_at=gte.${encodeURIComponent(start)}&due_at=lt.${encodeURIComponent(end)}&order=created_at.desc&limit=20`
          )) ?? [];
      }
      const session = todaySessions.find((r) => Array.isArray(r.exercises) && r.exercises.length);
      if (session) {
        const next = [...session.exercises, ...exs];
        const rows = await sb(`items?id=eq.${encodeURIComponent(session.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ exercises: next, updated_at: new Date().toISOString() }),
          headers: { Prefer: 'return=representation' },
        });
        const saved = rows?.[0];
        if (saved) {
          session.exercises = next;
          results.push(saved);
          for (const e of exs) merged.push(fmtEx(e));
          continue;
        }
      }
      if (pendingGym) {
        pendingGym.exercises = [...(pendingGym.exercises as Exercise[]), ...exs];
        newGymExs.push(...exs);
        continue;
      }
      pendingGym = rec;
      rec.exercises = [...exs];
      newGymExs.push(...exs);
      toInsert.push(rec);
      continue;
    }
    toInsert.push(rec);
  }

  if (toInsert.length) {
    const rows = await sb('items', {
      method: 'POST',
      body: JSON.stringify(toInsert.map((r) => ({ ...r, raw_input: text.slice(0, 2000), source }))),
      headers: { Prefer: 'return=representation' },
    });
    if (Array.isArray(rows)) {
      results.push(...rows);
      for (const r of rows) if (r?.id) created.push(String(r.id));
    }
  }

  return { items: results, merged, newGym: newGymExs.map(fmtEx), created };
}

// Bark App 里复制的地址常带 /title/body 占位段或历史推送的标题正文，这里只保留服务地址 + 设备 Key
function barkTarget(raw: string): string {
  const u = new URL(raw.trim());
  const seg = u.pathname.split('/').filter(Boolean);
  let keep = seg;
  const tb = seg.lastIndexOf('title');
  if (tb >= 0 && seg[tb + 1] === 'body') keep = seg.slice(0, tb);
  else if (seg.length > 1 && /^[A-Za-z0-9_-]{16,}$/.test(seg[0])) keep = [seg[0]];
  const path = keep.length ? '/' + keep.join('/') : '';
  return u.origin + path;
}

async function barkSend(base: string, title: string, body: string) {
  const url = barkTarget(base);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, body, group: '记一下', level: 'timeSensitive', sound: 'bell' }),
  });
  if (!res.ok) throw new Error(`bark ${res.status}`);
  const data = await res.json().catch(() => ({}));
  if (data && typeof data.code === 'number' && data.code !== 200) throw new Error(`bark ${data.code}`);
  return true;
}

function splitUtf8(text: string, maxBytes: number): string[] {
  const enc = new TextEncoder();
  if (enc.encode(text).length <= maxBytes) return [text];
  const chunks: string[] = [];
  let cur = '';
  let curBytes = 0;
  const flush = () => {
    if (cur) chunks.push(cur);
    cur = '';
    curBytes = 0;
  };
  for (const line of text.split('\n')) {
    const piece = cur ? `\n${line}` : line;
    const size = enc.encode(piece).length;
    if (curBytes + size <= maxBytes) {
      cur += piece;
      curBytes += size;
      continue;
    }
    flush();
    const lineBytes = enc.encode(line).length;
    if (lineBytes <= maxBytes) {
      cur = line;
      curBytes = lineBytes;
    } else {
      for (const ch of line) {
        const n = enc.encode(ch).length;
        if (curBytes + n > maxBytes) flush();
        cur += ch;
        curBytes += n;
      }
    }
  }
  flush();
  return chunks;
}

async function wecomSend(webhook: string, content: string) {
  // 企业微信 text 消息上限 2048 字节，长简报按行拆成多条发
  for (const chunk of splitUtf8(content, 1800)) {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'text', text: { content: chunk } }),
    });
    if (!res.ok) throw new Error(`wecom ${res.status}`);
    const data = await res.json().catch(() => ({}));
    if (data && typeof data.errcode === 'number' && data.errcode !== 0) {
      throw new Error(`wecom ${data.errcode}`);
    }
  }
  return true;
}

async function getSettings(): Promise<Record<string, string>> {
  const rows = await sb('settings?select=key,value');
  const out: Record<string, string> = {};
  for (const r of rows ?? []) {
    if (typeof r?.key === 'string') out[r.key] = typeof r.value === 'string' ? r.value : String(r.value ?? '');
  }
  return out;
}

async function setSetting(key: string, value: string) {
  await setSettingsBulk({ [key]: value });
}

async function setSettingsBulk(pairs: Record<string, string>) {
  const rows = Object.entries(pairs).map(([key, value]) => ({
    key,
    value,
    updated_at: new Date().toISOString(),
  }));
  if (!rows.length) return;
  await sb('settings?on_conflict=key', {
    method: 'POST',
    body: JSON.stringify(rows),
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
  });
}

async function pushAll(settings: Record<string, string>, title: string, body: string): Promise<boolean> {
  const bark = (settings.bark_url || '').trim();
  const wecom = (settings.wecom_url || '').trim();
  let ok = false;
  if (bark) {
    try {
      await barkSend(bark, title, body);
      ok = true;
    } catch {
      /* 通道失败不影响另一个 */
    }
  }
  if (wecom) {
    try {
      await wecomSend(wecom, `${title}\n${body}`);
      ok = true;
    } catch {
      /* ignore */
    }
  }
  return ok;
}

function normTime(v: unknown): string {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : '21:30';
}

function normBriefingTime(v: unknown): string {
  return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim() : '07:30';
}

function hhmmDiff(a: string, b: string): number {
  const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return mins(a) - mins(b);
}

async function todayStats() {
  const t = shanghaiNow();
  const start = new Date(`${t.date}T00:00:00+08:00`).toISOString();
  const end = new Date(`${t.date}T23:59:59+08:00`).toISOString();
  const range = `due_at=gte.${encodeURIComponent(start)}&due_at=lte.${encodeURIComponent(end)}`;
  const [exp, wk] = await Promise.all([
    sb(`items?kind=eq.expense&${range}&select=id,amount`),
    sb(`items?kind=eq.workout&${range}&select=id,duration`),
  ]);
  const expenses: any[] = exp ?? [];
  const workouts: any[] = wk ?? [];
  return {
    date: t.date,
    expenseCount: expenses.length,
    expenseSum: Math.round(expenses.reduce((s, i) => s + (Number(i.amount) || 0), 0) * 100) / 100,
    workoutCount: workouts.length,
    workoutMin: workouts.reduce((s, i) => s + (Number(i.duration) || 0), 0),
  };
}

function nudgeMessage(st: Awaited<ReturnType<typeof todayStats>>): { title: string; body: string } {
  const hasExp = st.expenseCount > 0;
  const hasWk = st.workoutCount > 0;
  const wkText = st.workoutMin > 0 ? `${st.workoutMin} 分钟` : `${st.workoutCount} 次`;
  if (!hasExp && !hasWk) {
    return {
      title: '🐣 今天还空着',
      body: '今天还没有记账，也没有运动记录。现在花一分钟补一笔？打开「记一下」说一句就好。',
    };
  }
  if (hasExp && !hasWk) {
    return {
      title: '💰 账记了，运动呢',
      body: `今天记了 ${st.expenseCount} 笔账（¥${st.expenseSum}），运动还空着。今天动了吗？哪怕散步 10 分钟也值得记一笔。`,
    };
  }
  if (!hasExp && hasWk) {
    return {
      title: '💪 动了，账还没记',
      body: `今天运动了 ${wkText}，很棒。今天的开销还没记，顺手补一笔？`,
    };
  }
  return {
    title: '✅ 今天很完整',
    body: `记了 ${st.expenseCount} 笔账（¥${st.expenseSum}），运动 ${wkText}。都齐了，晚安。`,
  };
}

async function weeklyReportText(): Promise<string> {
  const since = Date.now() - 7 * 864e5;
  const rows: any[] = (await sb('items?select=*&order=created_at.desc&limit=300')) ?? [];
  const created = rows.filter((i) => new Date(i.created_at).getTime() >= since);
  const done = rows.filter(
    (i) => i.status === 'done' && i.completed_at && new Date(i.completed_at).getTime() >= since
  );
  const expenses = created.filter((i) => i.kind === 'expense');
  const workouts = created.filter((i) => i.kind === 'workout');
  const dreams = created.filter((i) => i.kind === 'dream');
  const spend = Math.round(expenses.reduce((s, i) => s + (Number(i.amount) || 0), 0) * 100) / 100;
  const minutes = workouts.reduce((s, i) => s + (Number(i.duration) || 0), 0);
  const wkLine = workouts.length
    ? minutes > 0
      ? `运动 ${workouts.length} 次共 ${minutes} 分钟`
      : `运动 ${workouts.length} 次`
    : '运动 0 次';

  const catMap = new Map<string, number>();
  for (const e of expenses) {
    const k = Array.isArray(e.tags) && e.tags.length ? String(e.tags[0]) : '其他';
    catMap.set(k, (catMap.get(k) || 0) + (Number(e.amount) || 0));
  }
  const cats = [...catMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const catLine = cats.length ? `消费主要在${cats.map(([k, v]) => `${k} ¥${Math.round(v)}`).join('、')}。` : '';
  const dreamLine = dreams.length ? `，记下 ${dreams.length} 个梦` : '';
  const statsLine = `过去 7 天：新记 ${created.length} 条，完成 ${done.length} 件，支出 ${expenses.length} 笔共 ¥${spend}，${wkLine}${dreamLine}。${catLine}`;
  const fallback =
    `${statsLine}` +
    (workouts.length ? '' : '这周还没有运动，下周挑两天动一动。') +
    (expenses.length ? '' : '这周没怎么记账，随手记一下会更有数。') +
    '下周也继续随手记，我帮你收着。';

  if (!DS_KEY) return fallback;
  try {
    const sample = created
      .slice(0, 20)
      .map((i) => `- ${i.title}${i.amount ? `（¥${i.amount}）` : ''}${i.duration ? `（${i.duration} 分钟）` : ''}`)
      .join('\n');
    const res = await fetch(`${DS_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: DS_MODEL,
        temperature: 0.6,
        max_tokens: 400,
        messages: [
          {
            role: 'system',
            content:
              '你是用户的私人记录助手「小记」。根据这一周的数据写一段中文周报：80-140 字，语气像靠谱的朋友，具体、有温度、不空洞；可以点出一个小亮点、一个小建议；不要 Markdown、不要分点、不要编造数据之外的事。',
          },
          { role: 'user', content: `${statsLine}\n本周记录：\n${sample || '（无）'}` },
        ],
      }),
    });
    if (!res.ok) throw new Error(`deepseek ${res.status}`);
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    return text || fallback;
  } catch {
    return fallback;
  }
}

async function dreamSummaryText(): Promise<string> {
  const rows: any[] =
    (await sb('items?select=id,title,note,due_at,created_at,tags&kind=eq.dream&order=created_at.desc&limit=30')) ?? [];
  if (!rows.length) return '';
  const list = rows.slice(0, 20);
  const latest = list[0];
  const tagCount = new Map<string, number>();
  for (const r of rows) {
    for (const t of Array.isArray(r.tags) ? r.tags : []) {
      const k = String(t).trim();
      if (k) tagCount.set(k, (tagCount.get(k) || 0) + 1);
    }
  }
  const topTags = [...tagCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k]) => k);
  const head = `最近记下 ${rows.length} 个梦，最新一个是「${latest.title}」。` + (topTags.length ? `常出现的主题：${topTags.join('、')}。` : '');
  if (!DS_KEY) {
    return `${head}连上 DeepSeek 后，这里会由 AI 帮你把反复出现的场景、人物和情绪串起来。`;
  }
  const fallback = `${head}（AI 小结暂时没生成出来，稍后再点「重新生成」试试。）`;
  try {
    const dateOf = (r: any) => {
      const d = new Date(new Date(r.due_at || r.created_at).getTime() + 8 * 3600 * 1000);
      return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
    };
    const content = list
      .map((r) => `- ${dateOf(r)} ${r.title}${r.note ? `：${String(r.note).replace(/\s+/g, ' ').slice(0, 240)}` : ''}`)
      .join('\n');
    const res = await fetch(`${DS_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: DS_MODEL,
        temperature: 0.7,
        max_tokens: 420,
        messages: [
          {
            role: 'system',
            content:
              '你是用户的私人梦境记录助手「小记」。下面是用户最近口述记下的梦（可能有语音转写的口语和重复）。请用中文写一段 100~160 字的梦境小结：像温和的朋友，先轻轻概括最近反复出现的场景、人物或情绪（例如总在赶路、考试、追逐、飞翔，或反复出现的人），再试着点出一两个可能的现实映射或心情线索；语气轻柔、留有余地（多些“也许”“可能”），不过度断言、不迷信、不解梦吉凶、不编造没提到的内容；不要 Markdown、不要分点、不要列表，只输出这一小段话。',
          },
          { role: 'user', content },
        ],
      }),
    });
    if (!res.ok) throw new Error(`deepseek ${res.status}`);
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    return text || fallback;
  } catch {
    return fallback;
  }
}

function researchSig(rows: any[]): string {
  const s = rows
    .map((r) => `${r.id}:${r.updated_at || r.created_at}:${r.title}:${String(r.note || '').length}:${(r.tags || []).join(',')}`)
    .join('|');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${rows.length}:${h.toString(36)}`;
}

async function saveResearchCache(sig: string, result: { summary: string; resume: string[] }) {
  try {
    await setSettingsBulk({
      research_cache_sig: sig,
      research_cache_summary: result.summary,
      research_cache_resume: JSON.stringify(result.resume),
    });
  } catch {
    /* 缓存写失败不影响返回 */
  }
}

async function researchSummaryData(force = false): Promise<{ summary: string; resume: string[] }> {
  const rows: any[] =
    (await sb(
      'items?select=id,title,note,created_at,updated_at,tags&kind=eq.research&order=created_at.desc&limit=60'
    )) ?? [];
  if (!rows.length) return { summary: '', resume: [] };
  const seen = new Set<string>();
  const list = rows.filter((r) => {
    const k = `${r.title}::${r.note || ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const sig = researchSig(list);
  if (!force) {
    try {
      const st = await getSettings();
      if (st.research_cache_sig === sig && st.research_cache_summary) {
        const resume = JSON.parse(st.research_cache_resume || '[]');
        if (Array.isArray(resume)) {
          return {
            summary: st.research_cache_summary,
            resume: resume.map((x) => String(x)).filter(Boolean),
          };
        }
      }
    } catch {
      /* 缓存读失败就重新生成 */
    }
  }
  const dateOf = (r: any) => {
    const d = new Date(new Date(r.created_at).getTime() + 8 * 3600 * 1000);
    return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
  };
  const tagCount = new Map<string, number>();
  for (const r of list) {
    for (const t of Array.isArray(r.tags) ? r.tags : []) {
      const k = String(t).trim();
      if (k) tagCount.set(k, (tagCount.get(k) || 0) + 1);
    }
  }
  const topTags = [...tagCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k]) => k);
  const days = new Set(list.map((r) => dateOf(r))).size;
  const head =
    `最近记下 ${list.length} 条科研进展，分布在 ${days} 天里。最新一条是「${list[0].title}」。` +
    (topTags.length ? `涉及方向：${topTags.join('、')}。` : '');
  const fallbackResume = [...new Set(list.map((r) => String(r.title).trim()).filter(Boolean))].slice(0, 6);
  if (!DS_KEY) {
    const result = {
      summary: `${head}连上 DeepSeek 后，这里会由 AI 帮你把进展按主题总结，并提炼成能写进简历的技术经历。`,
      resume: fallbackResume,
    };
    await saveResearchCache(sig, result);
    return result;
  }
  try {
    const content = list
      .slice(0, 40)
      .map(
        (r) =>
          `- ${dateOf(r)} ${r.title}${r.note ? `：${String(r.note).replace(/\s+/g, ' ').slice(0, 320)}` : ''}`
      )
      .join('\n');
    const res = await fetch(`${DS_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: DS_MODEL,
        temperature: 0.3,
        max_tokens: 1100,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              '你是用户的科研记录助手。用户平时会随手记下自己的科研进展、实验记录和学习笔记。' +
              '下面是用户随手记下的科研进展日志（按时间倒序）。请只依据日志内容，输出 JSON：' +
              '{"summary":"一段 100~180 字的中文小结：按主题概括他最近在做什么、掌握了哪些方法/技能、做过哪些测试或分析，像熟悉情况的同行在帮他梳理；不夸张、不编造日志里没有的内容；不要 Markdown。",' +
              '"resume":["3~6 条可以直接写进简历的技术经历/项目经历要点"]}。' +
              'resume 每条 18~40 字，用动词开头的短语，例如「完成三组仿真实验并对比关键指标」「整理并复现了论文中的核心方法」；' +
              '突出专业名词、工具方法、技能和指标；把重复或零散的同类工作合并成一条；不要写日期、不要用“我”、不要空泛的自我评价、不要编造日志没提到的成果或数字。',
          },
          { role: 'user', content },
        ],
      }),
    });
    if (!res.ok) throw new Error(`deepseek ${res.status}`);
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '').trim();
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('no json');
    const j = JSON.parse(m[0]);
    const summary = typeof j.summary === 'string' ? j.summary.replace(/\s+/g, ' ').trim().slice(0, 600) : '';
    const resume = Array.isArray(j.resume)
      ? j.resume
          .map((x: unknown) => String(x).replace(/\s+/g, ' ').replace(/^[-·•\d.、\s]+/, '').trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 6)
      : [];
    if (summary) {
      const result = { summary, resume: resume.length ? resume : fallbackResume };
      await saveResearchCache(sig, result);
      return result;
    }
    return {
      summary: `${head}（AI 小结暂时没生成出来，稍后再点「重新生成」试试。）`,
      resume: fallbackResume,
    };
  } catch {
    return {
      summary: `${head}（AI 小结暂时没生成出来，稍后再点「重新生成」试试。）`,
      resume: fallbackResume,
    };
  }
}

// ---------- 每日晨报 ----------
// 简报由几个独立模块拼成：天气、今日要闻、当天安排。之后想调整内容，增删这里的模块 / 数据源即可。
const BRIEFING_CITIES: Record<string, { lat: number; lon: number }> = {
  '南京': { lat: 32.0603, lon: 118.7969 },
  '北京': { lat: 39.9042, lon: 116.4074 },
  '上海': { lat: 31.2304, lon: 121.4737 },
  '广州': { lat: 23.1291, lon: 113.2644 },
  '深圳': { lat: 22.5431, lon: 114.0579 },
  '杭州': { lat: 30.2741, lon: 120.1551 },
  '成都': { lat: 30.5728, lon: 104.0668 },
  '武汉': { lat: 30.5928, lon: 114.3055 },
  '西安': { lat: 34.3416, lon: 108.9398 },
  '合肥': { lat: 31.8206, lon: 117.2272 },
  '苏州': { lat: 31.2989, lon: 120.5853 },
  '无锡': { lat: 31.4912, lon: 120.3119 },
  '宁波': { lat: 29.8683, lon: 121.544 },
  '天津': { lat: 39.0842, lon: 117.2009 },
  '重庆': { lat: 29.563, lon: 106.5516 },
  '长沙': { lat: 28.2282, lon: 112.9388 },
  '青岛': { lat: 36.0671, lon: 120.3826 },
  '厦门': { lat: 24.4798, lon: 118.0894 },
  '珠海': { lat: 22.2707, lon: 113.5767 },
  '哈尔滨': { lat: 45.8038, lon: 126.535 },
  '沈阳': { lat: 41.8057, lon: 123.4315 },
  '大连': { lat: 38.914, lon: 121.6147 },
  '济南': { lat: 36.6512, lon: 117.1201 },
  '郑州': { lat: 34.7466, lon: 113.6253 },
  '福州': { lat: 26.0745, lon: 119.2965 },
  '昆明': { lat: 25.0389, lon: 102.7183 },
  '贵阳': { lat: 26.647, lon: 106.6302 },
  '南宁': { lat: 22.817, lon: 108.3665 },
  '兰州': { lat: 36.0611, lon: 103.8343 },
  '太原': { lat: 37.8706, lon: 112.5489 },
  '石家庄': { lat: 38.0428, lon: 114.5149 },
  '长春': { lat: 43.8171, lon: 125.3235 },
  '南昌': { lat: 28.682, lon: 115.8579 },
  '海口': { lat: 20.044, lon: 110.1999 },
  '乌鲁木齐': { lat: 43.8256, lon: 87.6168 },
  '呼和浩特': { lat: 40.8424, lon: 111.749 },
  '银川': { lat: 38.4872, lon: 106.2309 },
  '西宁': { lat: 36.6171, lon: 101.7782 },
  '拉萨': { lat: 29.65, lon: 91.1 },
  '香港': { lat: 22.3193, lon: 114.1694 },
  '澳门': { lat: 22.1987, lon: 113.5439 },
  '台北': { lat: 25.033, lon: 121.5654 },
};
const DEFAULT_BRIEFING_CITY = '北京';
const BRIEFING_UA = 'Mozilla/5.0 (compatible; JotBriefing/1.0)';

function briefingCity(settings: Record<string, string>): string {
  const c = (settings.briefing_city || '').trim();
  return c && BRIEFING_CITIES[c] ? c : DEFAULT_BRIEFING_CITY;
}

function briefingLatLon(city: string): string {
  const c = BRIEFING_CITIES[city] || BRIEFING_CITIES[DEFAULT_BRIEFING_CITY];
  return `latitude=${c.lat}&longitude=${c.lon}`;
}

const weatherCache = new Map<string, { at: number; data: { text: string[]; data: BriefingWeatherData } }>();

function wmoText(code: number): string {
  const map: Record<number, string> = {
    0: '晴',
    1: '晴间多云',
    2: '多云',
    3: '阴',
    45: '雾',
    48: '雾凇',
    51: '毛毛雨',
    53: '毛毛雨',
    55: '毛毛雨',
    56: '冻毛毛雨',
    57: '冻毛毛雨',
    61: '小雨',
    63: '中雨',
    65: '大雨',
    66: '冻雨',
    67: '冻雨',
    71: '小雪',
    73: '中雪',
    75: '大雪',
    77: '米雪',
    80: '阵雨',
    81: '阵雨',
    82: '暴雨',
    85: '阵雪',
    86: '阵雪',
    95: '雷阵雨',
    96: '雷阵雨',
    99: '雷阵雨',
  };
  return map[code] ?? '多云';
}

function wmoRank(code: number): number {
  if (code >= 95) return 6;
  if (code >= 80 && code <= 82) return 5;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 4;
  if (code >= 51 && code <= 67) return 3;
  if (code === 45 || code === 48) return 2;
  if (code === 3) return 1;
  return 0;
}

function windLevel(kmh: number): number {
  const steps = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
  let lv = 0;
  for (const x of steps) if (kmh >= x) lv++;
  return lv;
}

function aqiLevel(aqi: number): string {
  if (aqi <= 50) return '优';
  if (aqi <= 100) return '良';
  if (aqi <= 150) return '轻度污染';
  if (aqi <= 200) return '中度污染';
  if (aqi <= 300) return '重度污染';
  return '严重污染';
}

function wmoIcon(code: number, hour: number): string {
  const night = hour >= 18 || hour < 6;
  if (code === 0) return night ? '🌙' : '☀️';
  if (code === 1) return night ? '🌙' : '🌤️';
  if (code === 2) return '⛅';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if (code >= 51 && code <= 57) return '🌦️';
  if (code === 61 || code === 80) return '🌦️';
  if (code === 63 || code === 65 || code === 66 || code === 67 || code === 81 || code === 82) return '🌧️';
  if (code === 71 || code === 77 || code === 85) return '🌨️';
  if (code === 73 || code === 75 || code === 86) return '❄️';
  if (code >= 95) return '⛈️';
  return '☁️';
}

interface BriefingHour {
  time: string;
  temp: number;
  icon: string;
  pop: number;
  wet: boolean;
}

interface BriefingWeatherData {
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

async function briefingWeather(city = DEFAULT_BRIEFING_CITY, fresh = false): Promise<{ text: string[]; data: BriefingWeatherData }> {
  const hit = weatherCache.get(city);
  if (!fresh && hit && Date.now() - hit.at < 20 * 60 * 1000) return hit.data;
  const latlon = briefingLatLon(city);
  const today = shanghaiNow().date;
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?${latlon}` +
    `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m` +
    `&hourly=temperature_2m,precipitation_probability,weather_code` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max` +
    `&timezone=Asia%2FShanghai&forecast_days=2`;
  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?${latlon}&current=pm2_5,us_aqi&timezone=Asia%2FShanghai`;
  const [res, airRes] = await Promise.all([
    fetch(forecastUrl, { signal: AbortSignal.timeout(9000) }),
    fetch(airUrl, { signal: AbortSignal.timeout(8000) }).catch(() => null),
  ]);
  if (!res.ok) throw new Error(`weather ${res.status}`);
  const j: any = await res.json();
  const d = j?.daily;
  const h = j?.hourly;
  if (!d?.time?.length || !h?.time?.length) throw new Error('weather empty');
  const di = d.time.indexOf(today);
  if (di < 0) throw new Error('weather day');
  const r = (x: unknown) => Math.round(Number(x));
  const lo = r(d.temperature_2m_min[di]);
  const hi = r(d.temperature_2m_max[di]);
  const dayCode = Number(d.weather_code?.[di] ?? 0);
  const summary = wmoText(dayCode);
  const icon = wmoIcon(dayCode, 12);
  const curTemp = typeof j?.current?.temperature_2m === 'number' ? r(j.current.temperature_2m) : null;
  const curFeels = typeof j?.current?.apparent_temperature === 'number' ? r(j.current.apparent_temperature) : null;

  const hours: BriefingHour[] = [];
  let firstWetHour: number | null = null;
  let lastWetHour: number | null = null;
  let maxPop = 0;
  let wetSnow = false;
  for (let i = 0; i < h.time.length; i++) {
    const stamp = String(h.time[i]);
    if (stamp.slice(0, 10) !== today) continue;
    const hh = Number(stamp.slice(11, 13));
    if (!Number.isFinite(hh) || hh < 6 || hh > 22) continue;
    const temp = typeof h.temperature_2m?.[i] === 'number' ? r(h.temperature_2m[i]) : null;
    if (temp === null) continue;
    const code = Number(h.weather_code?.[i] ?? 0);
    const pop = Math.max(0, Math.min(100, Math.round(Number(h.precipitation_probability?.[i] ?? 0) || 0)));
    const wet = wmoRank(code) >= 3 || pop >= 50;
    if (pop > maxPop) maxPop = pop;
    if (wet) {
      if (firstWetHour === null) firstWetHour = hh;
      lastWetHour = hh;
      if ((code >= 71 && code <= 77) || code === 85 || code === 86) wetSnow = true;
    }
    if (hh % 2 === 0) {
      hours.push({ time: `${String(hh).padStart(2, '0')}时`, temp, icon: wmoIcon(code, hh), pop, wet });
    }
  }

  let tip = '';
  if (firstWetHour !== null && lastWetHour !== null) {
    const span =
      firstWetHour === lastWetHour ? `${firstWetHour} 点前后` : `${firstWetHour}–${lastWetHour} 点`;
    tip = `${span}有${wetSnow ? '雪' : '雨'}（最高 ${maxPop}%），记得带伞`;
  } else if (maxPop >= 30) {
    tip = `降水概率最高 ${maxPop}%，出门留意`;
  }

  const windMax = Number(d.wind_speed_10m_max?.[di] ?? 0);
  const wind = Number.isFinite(windMax) && windMax >= 1 ? `风力 ${windLevel(windMax)} 级` : '';
  let air = '';
  if (airRes && airRes.ok) {
    try {
      const aj: any = await airRes.json();
      const aqi = Number(aj?.current?.us_aqi);
      const pm = Number(aj?.current?.pm2_5);
      if (Number.isFinite(aqi)) {
        air = `空气${aqiLevel(aqi)} · AQI ${r(aqi)}${Number.isFinite(pm) ? ` · PM2.5 ${r(pm)}` : ''}`;
      }
    } catch {
      /* 空气质量拿不到就不写 */
    }
  }
  let tomorrow = '';
  const ni = di + 1;
  if (ni < d.time.length) {
    const tCode = Number(d.weather_code?.[ni] ?? 0);
    tomorrow = `${wmoIcon(tCode, 12)} ${wmoText(tCode)} ${r(d.temperature_2m_min[ni])}~${r(d.temperature_2m_max[ni])}℃`;
  }

  const data: BriefingWeatherData = {
    city,
    summary,
    icon,
    temp: curTemp,
    feels: curFeels,
    lo,
    hi,
    hours,
    tip,
    wind,
    air,
    tomorrow,
  };

  const lines: string[] = [];
  lines.push(`${icon} ${city} · 今天${summary} ${lo}~${hi}℃`);
  const nowBits: string[] = [];
  if (curTemp !== null) nowBits.push(`${curTemp}℃`);
  if (curFeels !== null && (curTemp === null || Math.abs(curFeels - curTemp) >= 1)) {
    nowBits.push(`体感 ${curFeels}℃`);
  }
  if (nowBits.length) lines.push(`现在 ${nowBits.join('，')}`);
  if (hours.length) {
    lines.push('');
    for (const hh of hours) {
      const popTxt = hh.pop >= 20 ? `  💧${hh.pop}%` : '';
      lines.push(`${hh.time}  ${hh.icon} ${hh.temp}℃${popTxt}`);
    }
    lines.push('');
  }
  const foot: string[] = [];
  if (tip) foot.push(`🌂 ${tip}`);
  const meta: string[] = [];
  if (wind) meta.push(`💨 ${wind}`);
  if (air) meta.push(`🍃 ${air}`);
  if (meta.length) foot.push(meta.join(' · '));
  if (tomorrow) foot.push(`明天 ${tomorrow}`);
  lines.push(...foot);
  const result = { text: lines, data };
  weatherCache.set(city, { at: Date.now(), data: result });
  return result;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRss(xml: string, limit = 10): string[] {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const rows: { title: string; ts: number }[] = [];
  for (const raw of items) {
    const tm = raw.match(/<title>([\s\S]*?)<\/title>/i);
    const pm = raw.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const title = tm ? decodeXml(tm[1]) : '';
    if (!title) continue;
    const ts = pm ? Date.parse(decodeXml(pm[1])) || 0 : 0;
    rows.push({ title, ts });
  }
  rows.sort((a, b) => b.ts - a.ts);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    if (seen.has(r.title)) continue;
    seen.add(r.title);
    out.push(r.title);
    if (out.length >= limit) break;
  }
  return out;
}

async function fetchRss(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': BRIEFING_UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`rss ${res.status}`);
  return await res.text();
}

// 新闻源：按「AI / 科研 / 社会」三块挑的 RSS，免费无需 key。之后想换源改这里即可。
const BRIEFING_NEWS_FEEDS: { ai: string[]; science: string[]; society: string[] } = {
  ai: [
    'https://www.leiphone.com/feed',
    'https://www.ifanr.com/feed',
    'https://arstechnica.com/ai/feed/',
  ],
  science: [
    'https://phys.org/rss-feed/',
    'https://www.sciencedaily.com/rss/top/science.xml',
    'https://news.mit.edu/rss/topic/research',
  ],
  society: ['https://www.chinanews.com.cn/rss/society.xml'],
};

interface BriefingNewsData {
  ai: string[];
  science: string[];
  society: string[];
}

async function briefingNews(): Promise<BriefingNewsData | null> {
  const grab = async (urls: string[]) => {
    const lists = await Promise.all(
      urls.map((u) => fetchRss(u).then((xml) => parseRss(xml, 8), () => [] as string[]))
    );
    const seen = new Set<string>();
    const out: string[] = [];
    for (const list of lists) {
      for (const t of list) {
        if (seen.has(t)) continue;
        seen.add(t);
        out.push(t);
      }
    }
    return out.slice(0, 14);
  };
  const [ai, science, society] = await Promise.all([
    grab(BRIEFING_NEWS_FEEDS.ai),
    grab(BRIEFING_NEWS_FEEDS.science),
    grab(BRIEFING_NEWS_FEEDS.society),
  ]);
  if (!ai.length && !science.length && !society.length) return null;
  const plain = (list: string[]) =>
    list.slice(0, 3).map((t) => {
      const max = /[\u4e00-\u9fff]/.test(t) ? 34 : 64;
      return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
    });
  const fallback: BriefingNewsData = { ai: plain(ai), science: plain(science), society: plain(society) };
  if (!DS_KEY) return fallback;
  try {
    const res = await fetch(`${DS_BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: DS_MODEL,
        temperature: 0.3,
        max_tokens: 560,
        messages: [
          {
            role: 'system',
            content:
              '你是用户的早间简报编辑。读者平时最关心 AI 进展、科研突破和社会新闻，对一般的国内国际时政要闻不太感兴趣。下面给你三组今天的新闻标题：AI、科研、社会。' +
              '请每组挑出最有信息量、最值得他知道的 3 条，每条用一句不超过 26 字的中文概括（英文标题翻成中文，保留机构名、模型名、数字、关键技术词，不夸张、不评论、不编造标题之外的信息）。' +
              '只输出 JSON：{"ai":["…","…","…"],"science":["…","…","…"],"society":["…","…","…"]}，不要 Markdown，不要多余文字；某一类不够就给较少的条数或空数组。',
          },
          {
            role: 'user',
            content:
              `AI 新闻标题：\n${ai.map((t, i) => `${i + 1}. ${t}`).join('\n') || '（无）'}\n\n` +
              `科研新闻标题：\n${science.map((t, i) => `${i + 1}. ${t}`).join('\n') || '（无）'}\n\n` +
              `社会新闻标题：\n${society.map((t, i) => `${i + 1}. ${t}`).join('\n') || '（无）'}`,
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`deepseek ${res.status}`);
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '').trim();
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('no json');
    const j = JSON.parse(m[0]);
    const pick = (v: unknown) =>
      Array.isArray(v)
        ? v
            .map((x) => String(x).replace(/\s+/g, ' ').trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 3)
        : [];
    const a = pick(j.ai);
    const s = pick(j.science);
    const so = pick(j.society);
    return {
      ai: a.length ? a : fallback.ai,
      science: s.length ? s : fallback.science,
      society: so.length ? so : fallback.society,
    };
  } catch {
    return fallback;
  }
}

async function briefingPlan(): Promise<string[]> {
  const { start, end } = dayRangeShanghai();
  const rows: any[] =
    (await sb(
      `items?select=title,due_at&status=eq.open&kind=eq.task&due_at=gte.${encodeURIComponent(start)}&due_at=lt.${encodeURIComponent(end)}&order=due_at.asc&limit=5`
    )) ?? [];
  return rows.slice(0, 4).map((r0) => {
    const d = new Date(new Date(r0.due_at).getTime() + 8 * 3600 * 1000);
    const hh = d.getUTCHours();
    const mm = d.getUTCMinutes();
    const untimed = hh === 23 && mm === 59;
    return untimed ? `· ${r0.title}` : `· ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${r0.title}`;
  });
}

// ---------- 每日科研速报 ----------
// 研究方向 + 最近科研记录 → LLM 提炼英文检索词 → 抓 arXiv / OpenAlex 近 30 天论文 → LLM 挑 4~6 篇写中文速览
// → arXiv 论文抓第一张图缓存进 Storage → 按天缓存到 settings（research_daily_* 不返回给客户端）
const RESEARCH_UA = 'Mozilla/5.0 (compatible; JotResearchDigest/1.0)';
const RESEARCH_FRESH_DAYS = 30;
const RESEARCH_MAX_ITEMS = 6;
const RESEARCH_CANDIDATES = 15;
const DEFAULT_RESEARCH_FIELD = '人工智能与机器学习';
const DEFAULT_RESEARCH_KEYWORDS = [
  'large language model',
  'machine learning',
  'deep learning',
  'computer vision',
  'natural language processing',
  'reinforcement learning',
  'neural network',
  'data mining',
];

interface DigestCandidate {
  key: string;
  source: 'arxiv' | 'journal';
  arxivId?: string;
  title: string;
  abstract: string;
  authors: string;
  venue: string;
  date: string;
  url: string;
  score?: number;
  hits?: string[];
}

interface DigestItem {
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

interface ResearchDigest {
  date: string;
  generated_at: string;
  field: string;
  keywords: string[];
  intro: string;
  items: DigestItem[];
}

function shortSig(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.length}:${h.toString(36)}`;
}

function dateMinusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function cleanKeywords(v: unknown, fallback: string[]): string[] {
  const arr = Array.isArray(v) ? v : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const x of arr) {
    const k = String(x ?? '')
      .replace(/["'\\(){}[\]:;,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
    if (k.length < 3 || !/[A-Za-z]/.test(k)) continue;
    const low = k.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(k);
    if (out.length >= 8) break;
  }
  return out.length ? out : fallback;
}

async function researchProfile(
  settings: Record<string, string>,
  logs: any[]
): Promise<{ field: string; keywords: string[] }> {
  const custom = String(settings.research_field || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const logLines = logs
    .slice(0, 30)
    .map((r) => {
      const t = String(r?.title || '')
        .replace(/\s+/g, ' ')
        .trim();
      const note = r?.note
        ? String(r.note)
            .replace(/\s+/g, ' ')
            .slice(0, 140)
        : '';
      return t ? `- ${t}${note && note !== t ? `：${note}` : ''}` : '';
    })
    .filter(Boolean);
  const fallback = { field: custom || DEFAULT_RESEARCH_FIELD, keywords: [...DEFAULT_RESEARCH_KEYWORDS] };
  if (!custom && !logLines.length) return fallback;
  const sig = shortSig(`${custom}\n${logLines.join('\n')}`);
  if (settings.research_daily_profile_sig === sig && settings.research_daily_profile) {
    try {
      const j = JSON.parse(settings.research_daily_profile);
      const field = typeof j?.field === 'string' && j.field.trim() ? j.field.trim().slice(0, 40) : fallback.field;
      const keywords = cleanKeywords(j?.keywords, []);
      if (keywords.length) return { field, keywords };
    } catch {
      /* 缓存坏了就重新生成 */
    }
  }
  let profile = fallback;
  if (DS_KEY) {
    try {
      const res = await fetch(`${DS_BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          model: DS_MODEL,
          temperature: 0.2,
          max_tokens: 320,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                '你在帮「记一下」App 维护用户的科研画像。根据用户的科研记录（以及他手动填写的方向，可能为空），输出 JSON：' +
                '{"field":"12~24 字的中文研究方向描述，如「人工智能、机器学习与计算机视觉」",' +
                '"keywords":["4~8 个用来检索最新论文的英文关键词或短语，每个 2~4 个词，按相关性从高到低排序"]}。' +
                'keywords 要求：用论文标题/摘要里常见的标准学术术语；覆盖核心方向（理论、方法、模型、系统、应用）和相邻方向；' +
                '优先选具体、有区分度的短语，不要用 electronics、engineering、sensors 这种太泛的词；不要写中文；只输出 JSON。',
            },
            {
              role: 'user',
              content:
                `手动填写的方向：${custom || '（没填）'}\n\n` +
                `最近的科研记录：\n${logLines.join('\n') || '（还没有记录）'}`,
            },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const raw = String(data?.choices?.[0]?.message?.content || '').trim();
        const m = raw.match(/\{[\s\S]*\}/);
        const j = m ? JSON.parse(m[0]) : null;
        const field =
          typeof j?.field === 'string' && j.field.trim()
            ? j.field.replace(/\s+/g, ' ').trim().slice(0, 40)
            : '';
        const keywords = cleanKeywords(j?.keywords, []);
        if (field && keywords.length) profile = { field, keywords };
        else if (keywords.length) profile = { field: fallback.field, keywords };
      }
    } catch {
      /* 用默认画像 */
    }
  } else if (custom) {
    const latin = cleanKeywords(custom.match(/[A-Za-z][A-Za-z0-9-]+(?:\s+[A-Za-z][A-Za-z0-9-]+){0,2}/g) || [], []);
    if (latin.length) profile = { field: custom, keywords: latin };
  }
  try {
    await setSettingsBulk({
      research_daily_profile_sig: sig,
      research_daily_profile: JSON.stringify(profile),
    });
  } catch {
    /* 画像缓存写失败不影响速报 */
  }
  return profile;
}

function parseArxivFeed(xml: string): DigestCandidate[] {
  const entries = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const out: DigestCandidate[] = [];
  for (const raw of entries) {
    const idM = raw.match(/<id>([\s\S]*?)<\/id>/i);
    if (!idM) continue;
    const absUrl = decodeXml(idM[1]).trim();
    const am = absUrl.match(/abs\/([^/?#]+)$/);
    if (!am) continue;
    const arxivId = am[1];
    const tm = raw.match(/<title>([\s\S]*?)<\/title>/i);
    const title = tm ? decodeXml(tm[1]).replace(/\s+/g, ' ').trim() : '';
    if (!title) continue;
    const sm = raw.match(/<summary>([\s\S]*?)<\/summary>/i);
    const abstract = sm ? decodeXml(sm[1]).replace(/\s+/g, ' ').trim() : '';
    const pm = raw.match(/<published>([\s\S]*?)<\/published>/i);
    const date = pm ? decodeXml(pm[1]).slice(0, 10) : '';
    const authors: string[] = [];
    for (const m of raw.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/gi)) {
      const n = decodeXml(m[1]).trim();
      if (n) authors.push(n);
    }
    const catM =
      raw.match(/<arxiv:primary_category[^>]*\bterm="([^"]+)"/i) || raw.match(/<category[^>]*\bterm="([^"]+)"/i);
    const cat = catM ? catM[1] : '';
    out.push({
      key: `arxiv:${arxivId}`,
      source: 'arxiv',
      arxivId,
      title,
      abstract,
      authors: authors.slice(0, 3).join(', ') + (authors.length > 3 ? ' 等' : ''),
      venue: cat ? `arXiv · ${cat}` : 'arXiv',
      date,
      url: `https://arxiv.org/abs/${arxivId}`,
    });
  }
  return out;
}

const DIGEST_STOP_TOKENS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'about', 'over', 'under', 'between', 'via', 'using', 'based',
  'low', 'high', 'new', 'novel', 'design', 'analysis', 'study', 'method', 'methods', 'approach', 'system',
  'systems', 'performance', 'device', 'devices',
]);

function digestKeywordTokens(kw: string): string[] {
  const tokens = [
    ...new Set(
      kw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .filter((w) => w.length >= 3 && !DIGEST_STOP_TOKENS.has(w))
    ),
  ];
  if (tokens.length) return tokens.slice(0, 4);
  return kw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean).slice(0, 4);
}

async function fetchArxivCandidates(keywords: string[], days: number): Promise<DigestCandidate[]> {
  const kws = keywords
    .map((k) => ({ text: k.replace(/["\\]/g, ' ').trim(), tokens: digestKeywordTokens(k) }))
    .filter((k) => k.text && k.tokens.length)
    .slice(0, 8);
  if (!kws.length) return [];
  const groups = kws.map(({ tokens }) =>
    tokens.length >= 2 ? `(${tokens.map((t) => `all:"${t}"`).join(' AND ')})` : `all:"${tokens[0]}"`
  );
  const q = [...new Set(groups)].join(' OR ');
  const url =
    'https://export.arxiv.org/api/query?search_query=' +
    encodeURIComponent(q) +
    '&sortBy=submittedDate&sortOrder=descending&max_results=50';
  const getFeed = () => fetch(url, { headers: { 'User-Agent': RESEARCH_UA }, signal: AbortSignal.timeout(12000) });
  let res = await getFeed();
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 2000));
    res = await getFeed();
  }
  if (!res.ok) throw new Error(`arxiv ${res.status}`);
  const xml = await res.text();
  const cutoff = dateMinusDays(shanghaiNow().date, days);
  return parseArxivFeed(xml).filter((c) => !c.date || c.date >= cutoff);
}

function openAlexAbstract(inv: unknown): string {
  if (!inv || typeof inv !== 'object') return '';
  const pos: string[] = [];
  for (const [w, arr] of Object.entries(inv as Record<string, unknown>)) {
    if (!Array.isArray(arr)) continue;
    for (const p of arr) {
      const i = Number(p);
      if (Number.isInteger(i) && i >= 0 && i < 3000) pos[i] = w;
    }
  }
  return pos.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

async function fetchOpenAlexCandidates(keywords: string[], days: number): Promise<DigestCandidate[]> {
  const today = shanghaiNow().date;
  const from = dateMinusDays(today, days);
  const kws = keywords
    .filter((k) => k.trim().split(/\s+/).length >= 2)
    .slice(0, 5);
  if (!kws.length) return [];
  const oaKey = Deno.env.get('OPENALEX_API_KEY') ?? '';
  const fetchOne = async (kw: string): Promise<DigestCandidate[] | null> => {
    try {
      const params = new URLSearchParams({
        filter: `title_and_abstract.search:"${kw.replace(/["\\,]/g, ' ').trim()}",from_publication_date:${from}`,
        sort: 'publication_date:desc',
        'per-page': '8',
        select: 'id,doi,title,publication_date,authorships,primary_location,abstract_inverted_index',
      });
      if (oaKey) params.set('api_key', oaKey);
      const url = `https://api.openalex.org/works?${params.toString()}`;
      // 匿名调用是共享额度，并发容易 429；逐个请求并在 429 时退避重试一次
      const getJson = async (): Promise<any | null> => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = await fetch(url, {
            headers: { 'User-Agent': RESEARCH_UA },
            signal: AbortSignal.timeout(10000),
          });
          if (res.status === 429 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          if (!res.ok) return null;
          return await res.json();
        }
        return null;
      };
      const j = await getJson();
      if (!j) return null;
      const out: DigestCandidate[] = [];
      for (const r of j?.results ?? []) {
        const title = String(r?.title || r?.display_name || '')
          .replace(/\s+/g, ' ')
          .trim();
        const venue = String(r?.primary_location?.source?.display_name || '')
          .replace(/\s+/g, ' ')
          .trim();
        const date = String(r?.publication_date || '').slice(0, 10);
        if (!title || !venue || !date) continue;
        if (/^zenodo\b/i.test(venue)) continue;
        const authors = (Array.isArray(r?.authorships) ? r.authorships : [])
          .map((a: any) => String(a?.author?.display_name || '').trim())
          .filter(Boolean);
        const doi = String(r?.doi || '').trim();
        const url = /^https?:\/\//.test(doi) ? doi : String(r?.primary_location?.landing_page_url || '').trim();
        if (!url) continue;
        out.push({
          key: `oa:${String(r?.id || url).split('/').pop()}`,
          source: 'journal',
          title,
          abstract: openAlexAbstract(r?.abstract_inverted_index),
          authors: authors.slice(0, 3).join(', ') + (authors.length > 3 ? ' 等' : ''),
          venue: venue.slice(0, 60),
          date,
          url,
        });
      }
      return out;
    } catch {
      return null;
    }
  };
  const lists: DigestCandidate[][] = [];
  for (const kw of kws) {
    const got = await fetchOne(kw);
    if (got) lists.push(got);
  }
  if (!lists.length) throw new Error('openalex unavailable');
  return lists.flat();
}

function normalizeTitleForDedupe(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim();
}

function rankDigestCandidates(
  cands: DigestCandidate[],
  keywords: string[],
  seen: Record<string, string>,
  today: string
): DigestCandidate[] {
  const dedup = new Map<string, DigestCandidate>();
  for (const c of cands) {
    const k = normalizeTitleForDedupe(c.title);
    if (!k) continue;
    const cur = dedup.get(k);
    if (!cur) {
      dedup.set(k, c);
      continue;
    }
    const scoreOf = (x: DigestCandidate) => (x.source === 'arxiv' ? 200 : 0) + (x.abstract || '').length;
    if (scoreOf(c) > scoreOf(cur)) dedup.set(k, c);
  }
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/[-_/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const kws = keywords
    .map((k) => ({ raw: k.toLowerCase().trim(), norm: norm(k), tokens: digestKeywordTokens(k) }))
    .filter((k) => k.norm);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const out: DigestCandidate[] = [];
  for (const c of dedup.values()) {
    if (!c.date) continue;
    const age = Math.round((todayMs - Date.parse(`${c.date}T00:00:00Z`)) / 86400000);
    if (!Number.isFinite(age) || age < 0 || age > RESEARCH_FRESH_DAYS + 1) continue;
    const tl = norm(c.title);
    const al = norm(c.abstract || '');
    let score = 1 + Math.max(0, 12 - age * 0.35);
    const hits: string[] = [];
    for (const k of kws) {
      const inTPhrase = tl.includes(k.norm);
      const inAPhrase = al.includes(k.norm);
      const inT = inTPhrase || (k.tokens.length >= 2 && k.tokens.every((t) => tl.includes(t)));
      const inA = inAPhrase || (k.tokens.length >= 2 && k.tokens.every((t) => al.includes(t)));
      if (inT || inA) hits.push(k.raw);
      if (inT) score += inTPhrase || k.tokens.length < 2 ? 6 : 4;
      if (inA) score += inAPhrase || k.tokens.length < 2 ? 2 : 1;
    }
    if (!hits.length) continue;
    if (!c.abstract) score -= 3;
    if (c.source === 'arxiv') score += 0.5;
    const seenDay = seen[c.key];
    if (seenDay && seenDay !== today) score -= 18;
    else if (seenDay === today) score -= 30;
    c.score = score;
    c.hits = hits;
    out.push(c);
  }
  out.sort((a, b) => (b.score || 0) - (a.score || 0) || b.date.localeCompare(a.date));
  return out;
}

function pickDigestCandidates(ranked: DigestCandidate[], max: number): DigestCandidate[] {
  const top = ranked.slice(0, max);
  if (top.length === ranked.length) return top;
  // 尽量让 arXiv 和期刊都有露脸机会
  for (const src of ['arxiv', 'journal'] as const) {
    if (top.some((c) => c.source === src)) continue;
    const extra = ranked.find((c) => c.source === src && !top.includes(c));
    if (extra) top.splice(top.length - 1, 1, extra);
  }
  return top;
}

async function llmDigest(
  profile: { field: string; keywords: string[] },
  cands: DigestCandidate[]
): Promise<{ intro: string; picks: { i: number; title: string; summary: string; why: string; tags: string[] }[] } | null> {
  if (!DS_KEY || !cands.length) return null;
  const list = cands
    .map((c, i) => {
      const abs = (c.abstract || '').replace(/\s+/g, ' ').trim().slice(0, 760) || '（无摘要）';
      return `[${i + 1}] 来源：${c.venue} ｜ 日期：${c.date} ｜ 标题：${c.title}\n作者：${c.authors || '未知'}\n摘要：${abs}`;
    })
    .join('\n\n');
  const res = await fetch(`${DS_BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${DS_KEY}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({
      model: DS_MODEL,
      temperature: 0.35,
      max_tokens: 1800,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            `你是用户的「每日科研速报」编辑。目前研究方向：${profile.field}。` +
            '下面给你最近 30 天里和这个方向相关的论文候选（来自 arXiv 和学术期刊，带编号）。' +
            `请挑出最值得用户知道的 3~${RESEARCH_MAX_ITEMS} 篇（优先：和方向直接相关、有新方法 / 新模型 / 新结果 / 新数据集 / 新分析的；纯应用、综述、纯工程实现或不相关的不选；宁缺毋滥，不要编造摘要里没有的内容）。` +
            '只输出 JSON：{"intro":"50~90 字中文速览：这批新工作整体在关注什么，像同行帮他划重点，不夸张、不评论、不用 Markdown",' +
            '"picks":[{"i":编号,"title":"中文标题，不超过 34 字，保留模型名/方法名/指标缩写","summary":"1~2 句中文：他们做了什么、关键结果或数字是什么，不超过 80 字，只依据摘要","why":"一句话：为什么值得用户关注（和用户方向的关系），不超过 34 字","tags":["2~4 个短标签，如 大模型、机器学习、视觉、算法、数据"]}]}。' +
            'picks 按 i 编号引用候选，不要输出链接；没有合适的就返回空数组。',
        },
        { role: 'user', content: list },
      ],
    }),
  });
  if (!res.ok) throw new Error(`deepseek ${res.status}`);
  const data = await res.json();
  const raw = String(data?.choices?.[0]?.message?.content || '').trim();
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no json');
  const j = JSON.parse(m[0]);
  const intro =
    typeof j.intro === 'string'
      ? j.intro
          .replace(/[#*`]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200)
      : '';
  const used = new Set<number>();
  const picks: { i: number; title: string; summary: string; why: string; tags: string[] }[] = [];
  for (const p of Array.isArray(j.picks) ? j.picks : []) {
    const i = Number(p?.i);
    if (!Number.isInteger(i) || i < 1 || i > cands.length || used.has(i)) continue;
    const title = typeof p?.title === 'string' ? p.title.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    const summary = typeof p?.summary === 'string' ? p.summary.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
    if (!title && !summary) continue;
    const why = typeof p?.why === 'string' ? p.why.replace(/\s+/g, ' ').trim().slice(0, 70) : '';
    const tags = Array.isArray(p?.tags)
      ? p.tags
          .map((t: unknown) =>
            String(t ?? '')
              .replace(/^#/, '')
              .replace(/\s+/g, '')
              .trim()
              .slice(0, 12)
          )
          .filter(Boolean)
          .slice(0, 4)
      : [];
    used.add(i);
    picks.push({ i, title, summary, why, tags });
    if (picks.length >= RESEARCH_MAX_ITEMS) break;
  }
  if (!picks.length) return null;
  return { intro, picks };
}

function fallbackDigestItems(cands: DigestCandidate[]): DigestItem[] {
  return cands.map((c) => {
    const abs = (c.abstract || '').replace(/\s+/g, ' ').trim();
    return {
      id: c.key,
      source: c.source,
      title: c.title,
      title_zh: c.title,
      summary: abs ? (abs.length > 190 ? `${abs.slice(0, 190).trimEnd()}…` : abs) : '（这篇暂时没有摘要，点开看原文）',
      why: '',
      tags: (c.hits || []).slice(0, 3),
      authors: c.authors,
      venue: c.venue,
      date: c.date,
      url: c.url,
      figure: null,
    };
  });
}

async function readResponseHead(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks.push(value);
      total += value.length;
    }
  } catch {
    /* 读多少算多少 */
  }
  try {
    await reader.cancel();
  } catch {
    /* ignore */
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }
  return new TextDecoder().decode(buf);
}

async function arxivFigureUrl(arxivId: string): Promise<string | null> {
  const base = `https://arxiv.org/html/${arxivId}`;
  const res = await fetch(base, {
    headers: { 'User-Agent': RESEARCH_UA, Accept: 'text/html' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;
  const html = await readResponseHead(res, 450_000);
  const tags = html.match(/<img\b[^>]*>/gi) ?? [];
  let fallback: string | null = null;
  for (const tag of tags) {
    const sm = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (!sm) continue;
    const src = sm[1].replace(/&amp;/g, '&').trim();
    if (!src || /logo|icon|static\.arxiv\.org/i.test(src)) continue;
    const looksFig = /ltx_graphics|Refer to caption/i.test(tag) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(src);
    if (!looksFig) continue;
    const wm = tag.match(/\bwidth\s*=\s*["']?(\d+)/i);
    const hm = tag.match(/\bheight\s*=\s*["']?(\d+)/i);
    const w = wm ? Number(wm[1]) : 0;
    const h = hm ? Number(hm[1]) : 0;
    if (w && w < 200) continue;
    if (h && h < 110) continue;
    let abs: string;
    try {
      // arXiv HTML 里的图片 src 形如 {id}/fig1.png，相对于 /html/ 目录
      abs = new URL(src, base).href;
    } catch {
      continue;
    }
    if (!/^https?:\/\/([a-z0-9-]+\.)*arxiv\.org\//i.test(abs)) continue;
    const ratio = w && h ? w / h : 1.5;
    if (ratio >= 1.05 && ratio <= 2.4) return abs;
    if (!fallback && w >= 220) fallback = abs;
  }
  return fallback;
}

async function cacheDigestFigure(imgUrl: string, date: string, slug: string): Promise<string | null> {
  try {
    const res = await fetch(imgUrl, { headers: { 'User-Agent': RESEARCH_UA }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(png|jpeg|webp|gif)$/.test(type)) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 1500 || buf.length > 2_500_000) return null;
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/gif' ? 'gif' : 'jpg';
    await ensureBucket();
    const safe = slug.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 48) || 'fig';
    const path = `research/${date}/${safe}.${ext}`;
    const up = await fetch(`${SB_URL}/storage/v1/object/photos/${path}`, {
      method: 'POST',
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${SB_KEY}`,
        'Content-Type': type,
        'x-upsert': 'true',
      },
      body: buf,
    });
    if (!up.ok) return null;
    return `${SB_URL}/storage/v1/object/public/photos/${path}`;
  } catch {
    return null;
  }
}

async function getResearchDigestData(
  opts: { force?: boolean; settings?: Record<string, string> } = {}
): Promise<ResearchDigest> {
  const settings = opts.settings ?? (await getSettings().catch(() => ({} as Record<string, string>)));
  const today = shanghaiNow().date;
  let logs: any[] = [];
  try {
    logs =
      (await sb('items?select=title,note,tags,created_at&kind=eq.research&order=created_at.desc&limit=30')) ?? [];
  } catch {
    logs = [];
  }
  const profile = await researchProfile(settings, logs);
  const digestKey = `${today}|${profile.field}|${profile.keywords.join(',')}`;
  if (!opts.force && settings.research_daily_key === digestKey && settings.research_daily_json) {
    try {
      const cached = JSON.parse(settings.research_daily_json) as ResearchDigest;
      if (cached && cached.date === today && Array.isArray(cached.items)) return cached;
    } catch {
      /* 缓存坏了就重新生成 */
    }
  }
  let seen: Record<string, string> = {};
  try {
    const j = JSON.parse(settings.research_daily_seen || '{}');
    if (j && typeof j === 'object' && !Array.isArray(j)) seen = j as Record<string, string>;
  } catch {
    /* ignore */
  }
  const [arx, oa] = await Promise.all([
    fetchArxivCandidates(profile.keywords, RESEARCH_FRESH_DAYS).then(
      (items) => ({ ok: true, items }),
      () => ({ ok: false, items: [] as DigestCandidate[] })
    ),
    fetchOpenAlexCandidates(profile.keywords, RESEARCH_FRESH_DAYS).then(
      (items) => ({ ok: true, items }),
      () => ({ ok: false, items: [] as DigestCandidate[] })
    ),
  ]);
  if (!arx.ok && !oa.ok) throw new Error('论文源暂时连不上，稍后再试');
  const ranked = rankDigestCandidates([...arx.items, ...oa.items], profile.keywords, seen, today);
  const pool = pickDigestCandidates(ranked, RESEARCH_CANDIDATES);
  let intro = '';
  let items: DigestItem[] = [];
  if (pool.length) {
    let llm: Awaited<ReturnType<typeof llmDigest>> = null;
    if (DS_KEY) {
      try {
        llm = await llmDigest(profile, pool);
      } catch {
        llm = null;
      }
    }
    if (llm && llm.picks.length) {
      intro = llm.intro || `今天挑出了 ${llm.picks.length} 篇和你方向相关的新论文。`;
      for (const p of llm.picks) {
        const c = pool[p.i - 1];
        if (!c) continue;
        items.push({
          id: c.key,
          source: c.source,
          title: c.title,
          title_zh: p.title || c.title,
          summary: p.summary || fallbackDigestItems([c])[0].summary,
          why: p.why,
          tags: p.tags.length ? p.tags : (c.hits || []).slice(0, 3),
          authors: c.authors,
          venue: c.venue,
          date: c.date,
          url: c.url,
          figure: null,
        });
      }
    } else {
      const picked = pool.slice(0, 5);
      items = fallbackDigestItems(picked);
      intro = DS_KEY
        ? '今天挑出了几篇和你方向相关的新论文（AI 摘要暂时没生成出来，先看原标题和摘要）。'
        : '今天挑出了几篇和你方向相关的新论文（配好 DeepSeek 后会自动翻成中文摘要）。';
    }
  } else {
    intro = '今天没有检索到新的相关论文，明天再看看。';
  }
  await Promise.all(
    items.map(async (it) => {
      if (!it.id.startsWith('arxiv:')) return;
      const arxivId = it.id.slice(6);
      try {
        const fig = await arxivFigureUrl(arxivId);
        if (!fig) return;
        const cached = await cacheDigestFigure(fig, today, `arxiv-${arxivId}`);
        it.figure = cached || fig;
      } catch {
        /* 没图就用前端生成的封面 */
      }
    })
  );
  const digest: ResearchDigest = {
    date: today,
    generated_at: new Date().toISOString(),
    field: profile.field,
    keywords: profile.keywords,
    intro,
    items,
  };
  const keepFrom = dateMinusDays(today, 21);
  const nextSeen: Record<string, string> = {};
  for (const [k, v] of Object.entries(seen)) {
    if (typeof v === 'string' && v >= keepFrom) nextSeen[k] = v;
  }
  for (const it of items) nextSeen[it.id] = today;
  try {
    await setSettingsBulk({
      research_daily_key: digestKey,
      research_daily_json: JSON.stringify(digest),
      research_daily_seen: JSON.stringify(nextSeen),
    });
  } catch {
    /* 缓存写失败不影响返回 */
  }
  return digest;
}

function researchBriefingLines(digest: ResearchDigest, limit: number): string[] {
  const lines: string[] = [`📄 今日科研速报 · ${digest.field}`];
  if (digest.intro) lines.push(digest.intro);
  for (const it of digest.items.slice(0, limit)) {
    lines.push(`· ${it.title_zh || it.title}${it.summary ? `：${it.summary}` : ''}`);
  }
  if (digest.items.length > limit) lines.push(`…还有 ${digest.items.length - limit} 篇，打开「记一下 → 科研」看图文版`);
  return lines;
}

function researchDigestPushBody(digest: ResearchDigest, limit = 6): string {
  const lines: string[] = [];
  if (digest.intro) lines.push(digest.intro);
  for (const it of digest.items.slice(0, limit)) {
    lines.push('');
    lines.push(`· ${it.title_zh || it.title}`);
    if (it.summary && it.summary !== it.title_zh) lines.push(`  ${it.summary}`);
    if (it.why) lines.push(`  ↳ ${it.why}`);
    const meta = [it.venue, it.date].filter(Boolean).join(' · ');
    if (meta) lines.push(`  ${meta}`);
  }
  if (digest.items.length > limit) lines.push('', `…还有 ${digest.items.length - limit} 篇`);
  lines.push('', '打开「记一下 → 科研」看图文版和原文链接');
  return lines.join('\n');
}

interface BriefingData {
  title: string;
  body: string;
  rest: string;
  weather: BriefingWeatherData | null;
  news: BriefingNewsData | null;
  research: ResearchDigest | null;
  plan: string[];
}

async function buildBriefing(opts: { settings?: Record<string, string> } = {}): Promise<BriefingData> {
  const settings = opts.settings ?? (await getSettings().catch(() => ({} as Record<string, string>)));
  const city = briefingCity(settings);
  const name = (settings.user_name || '').trim().slice(0, 20);
  const showWeather = settings.briefing_weather_on !== '0';
  const showNews = settings.briefing_news_on !== '0';
  const showPlan = settings.briefing_plan_on !== '0';
  const showResearch = settings.briefing_research_on !== '0';
  const t = shanghaiNow();
  const [weatherRes, news, research, plan] = await Promise.all([
    showWeather ? briefingWeather(city).catch(() => null) : Promise.resolve(null),
    showNews ? briefingNews().catch(() => null) : Promise.resolve(null),
    showResearch ? getResearchDigestData({ settings }).catch(() => null) : Promise.resolve(null),
    showPlan ? briefingPlan().catch(() => [] as string[]) : Promise.resolve([] as string[]),
  ]);
  const weather = weatherRes?.data ?? null;
  const md = `${Number(t.date.slice(5, 7))}月${Number(t.date.slice(8, 10))}日`;
  const title = `${weather?.icon || '☀️'} 早安${name ? `，${name}` : '简报'} · ${md} ${t.weekday}`;
  const greet = name ? `早上好，${name}！` : '早上好！';
  const blocks: string[] = [greet];
  const restBlocks: string[] = [greet];
  let hasSection = false;
  if (weatherRes?.text?.length) {
    blocks.push(weatherRes.text.join('\n'));
    hasSection = true;
  }
  if (news && (news.ai.length || news.science.length || news.society.length)) {
    const nl: string[] = ['🧭 今日关注'];
    if (news.ai.length) nl.push(`🤖 AI：${news.ai.join('；')}`);
    if (news.science.length) nl.push(`🔬 科研：${news.science.join('；')}`);
    if (news.society.length) nl.push(`📰 社会：${news.society.join('；')}`);
    const nt = nl.join('\n');
    blocks.push(nt);
    restBlocks.push(nt);
    hasSection = true;
  }
  if (research && research.items.length) {
    const rt = researchBriefingLines(research, 3).join('\n');
    blocks.push(rt);
    restBlocks.push(rt);
    hasSection = true;
  }
  if (plan.length) {
    const pt = `📌 今日安排（${plan.length} 件）\n${plan.join('\n')}`;
    blocks.push(pt);
    restBlocks.push(pt);
    hasSection = true;
  }
  if (!hasSection) {
    const none = `${greet}${city}的天气和今天的新闻暂时没取到，稍后再打开「记一下」看看吧。`;
    return { title, body: none, rest: none, weather: null, news: null, research: null, plan: [] };
  }
  const body = blocks.join('\n\n');
  const rest = weather ? restBlocks.join('\n\n') : body;
  return { title, body, rest, weather, news, research, plan };
}

async function handleTick() {
  const settings = await getSettings();
  const nowIso = new Date().toISOString();
  let sent = 0;
  const marked: string[] = [];

  const rows = await sb(
    `items?status=eq.open&notified=eq.false&remind_at=not.is.null&remind_at=lte.${encodeURIComponent(nowIso)}&select=*&limit=50`
  );

  const hasChannel = !!((settings.bark_url || '').trim() || (settings.wecom_url || '').trim());

  for (const it of rows ?? []) {
    const age = Date.now() - new Date(it.remind_at).getTime();
    if (hasChannel && age < 6 * 3600 * 1000) {
      const ok = await pushAll(
        settings,
        '⏰ ' + it.title,
        fmtShanghai(it.remind_at) + (it.tags?.length ? ' · #' + it.tags.join(' #') : '')
      );
      if (!ok) continue; // 推送失败，下一分钟重试
      sent++;
    }
    marked.push(it.id);
  }

  if (marked.length) {
    await sb(`items?id=in.(${marked.join(',')})`, {
      method: 'PATCH',
      body: JSON.stringify({ notified: true, updated_at: new Date().toISOString() }),
      headers: { Prefer: 'return=minimal' },
    });
  }

  const t = shanghaiNow();
  const briefingDelay = hhmmDiff(t.hhmm, normBriefingTime(settings.daily_briefing_time));

  // 只在设定时间后的 15 分钟内尝试（失败会下一分钟重试），避免推不出去时整天反复拉新闻和调模型
  if (
    hasChannel &&
    settings.daily_briefing_enabled !== '0' &&
    briefingDelay >= 0 &&
    briefingDelay <= 15 &&
    settings.last_briefing !== t.date
  ) {
    try {
      const b = await buildBriefing({ settings });
      if (await pushAll(settings, b.title, b.body)) {
        await setSetting('last_briefing', t.date);
        sent++;
      }
    } catch {
      /* 下一分钟再试 */
    }
  }

  if (hasChannel && t.hhmm >= normTime(settings.daily_nudge_time) && settings.last_nudge_date !== t.date) {
    try {
      const st = await todayStats();
      const msg = nudgeMessage(st);
      if (await pushAll(settings, msg.title, msg.body)) {
        await setSetting('last_nudge_date', t.date);
        sent++;
      }
    } catch {
      /* 下一分钟再试 */
    }
  }

  if (hasChannel && t.weekdayIndex === 0 && t.hhmm >= '21:00' && settings.last_weekly !== t.date) {
    try {
      const text = await weeklyReportText();
      if (await pushAll(settings, '📊 本周回顾', text)) {
        await setSetting('last_weekly', t.date);
        sent++;
      }
    } catch {
      /* 下一分钟再试 */
    }
  }

  return json({ sent, marked: marked.length });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  try {
    if (!API_TOKEN) return json({ error: '服务端未设置 API_TOKEN 密钥' }, 500);
    if (req.headers.get('authorization') !== `Bearer ${API_TOKEN}`) {
      return json({ error: 'unauthorized' }, 401);
    }

    const seg = new URL(req.url).pathname.split('/').filter(Boolean);
    const idx = seg.lastIndexOf('api');
    const route = idx >= 0 ? seg.slice(idx + 1) : [];
    const method = req.method;

    if (route[0] === 'items') {
      if (method === 'GET' && route.length === 1) {
        const PAGE = 1000;
        const all: any[] = [];
        for (let offset = 0; offset < 50000; offset += PAGE) {
          const rows = await sb(
            `items?select=*&order=created_at.desc,id.desc&limit=${PAGE}&offset=${offset}`
          );
          if (!Array.isArray(rows) || !rows.length) break;
          all.push(...rows);
          if (rows.length < PAGE) break;
        }
        return json(all);
      }
      if (method === 'POST' && route.length === 1) {
        const body = await req.json().catch(() => ({}));
        const rec = pickItem(body);
        if (!rec.title) return json({ error: 'title 不能为空' }, 400);
        const rows = await sb('items', {
          method: 'POST',
          body: JSON.stringify(rec),
          headers: { Prefer: 'return=representation' },
        });
        return json(rows?.[0] ?? null);
      }
      if (route.length === 3 && route[2] === 'reparse' && method === 'POST') {
        const id = route[1];
        const rows = await sb(`items?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
        const cur = Array.isArray(rows) ? rows[0] : null;
        if (!cur) return json({ error: '条目不存在' }, 404);
        const raw = String(cur.raw_input || cur.title || '').trim();
        if (!raw) return json({ error: '这条没有可重新解析的原文' }, 400);
        let parsed: { reply: string; items: any[] } | null = null;
        if (DS_KEY) {
          try {
            parsed = await llmParse(raw);
          } catch {
            parsed = null;
          }
        }
        if (!parsed) parsed = fallbackParse(raw);
        const draft = (parsed.items || []).map(cleanDraft).filter(Boolean)[0];
        if (!draft) return json({ error: '没能从原文里解析出内容' }, 422);
        const patch: Record<string, unknown> = { ...draft, updated_at: new Date().toISOString() };
        delete patch.photo;
        delete patch.raw_input;
        delete patch.source;
        const saved = await sb(`items?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
          headers: { Prefer: 'return=representation' },
        });
        return json(saved?.[0] ?? null);
      }
      if (route.length === 2) {
        const id = route[1];
        if (method === 'PATCH') {
          const body = await req.json().catch(() => ({}));
          const rec = pickItem(body);
          rec.updated_at = new Date().toISOString();
          const rows = await sb(`items?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify(rec),
            headers: { Prefer: 'return=representation' },
          });
          return json(rows?.[0] ?? null);
        }
        if (method === 'DELETE') {
          await sb(`items?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
          return new Response(null, { status: 204, headers: CORS });
        }
      }
    }

    if (route[0] === 'capture' && method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const text = String(body.text || '').trim().slice(0, 4000);
      const rawImages: string[] = [];
      if (Array.isArray(body.images)) {
        for (const x of body.images.slice(0, 4)) {
          if (typeof x === 'string' && x.startsWith('data:image/')) rawImages.push(x.slice(0, 12_000_000));
        }
      } else if (typeof body.image === 'string' && body.image.startsWith('data:image/')) {
        rawImages.push(body.image.slice(0, 12_000_000));
      }
      const images = rawImages.slice(0, 4);
      if (!text && !images.length) return json({ error: '内容为空' }, 400);

      const photoUrls: string[] = [];
      for (const img of images) {
        const u = await uploadPhoto(img);
        if (u) photoUrls.push(u);
      }

      let parsed: { reply: string; items: any[] } | null = null;
      if (DS_KEY) {
        try {
          parsed = await llmParse(text, images);
        } catch {
          parsed = null;
        }
      }

      let vision = '';
      if (!parsed && images.length && VISION_KEY) {
        vision = (await visionDescribe(images[0])) || '';
        if (vision && DS_KEY) {
          try {
            parsed = await llmParse(`[图片内容] ${vision}${text ? `\n[用户输入] ${text}` : ''}`);
          } catch {
            parsed = null;
          }
        }
      }

      if (!parsed) {
        if (images.length) {
          parsed = {
            reply: images.length > 1 ? `拍下了，${images.length} 张图片已存好` : '拍下了，图片已存好',
            items: [
              {
                kind: 'memo',
                title: (text || vision || '随手拍').slice(0, 120),
                note: vision || null,
                due_at: null,
                remind_at: null,
                tags: [],
                priority: 0,
              },
            ],
          };
        } else {
          parsed = fallbackParse(text);
        }
      }

      const saved = await saveItems(
        parsed.items,
        text || (vision ? `[图片] ${vision}` : ''),
        body.source === 'shortcut' ? 'shortcut' : 'api'
      );
      const items = saved.items;
      if (photoUrls.length && items?.length) {
        try {
          const patch: Record<string, unknown> = { photo: photoUrls[0] };
          if (photoUrls.length > 1) {
            const extra = photoUrls
              .slice(1)
              .map((u, i) => `图片 ${i + 2}：${u}`)
              .join('\n');
            patch.note = (items[0].note ? `${items[0].note}\n\n${extra}` : extra).slice(0, 4000);
          }
          await sb(`items?id=eq.${encodeURIComponent(items[0].id)}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
            headers: { Prefer: 'return=minimal' },
          });
          items[0].photo = photoUrls[0];
          if (patch.note) items[0].note = patch.note;
        } catch {
          /* 图片没挂上也别丢文字记录 */
        }
      }
      let reply = parsed.reply || `已记下 ${items?.length ?? 0} 项`;
      if (saved.merged.length) reply = `已加进今天的健身：${saved.merged.join('、')}`;
      else if (saved.newGym.length > 1) reply = `已记下今天的健身：${saved.newGym.join('、')}`;
      return json({ reply, items: items ?? [], created: saved.created });
    }

    if (route[0] === 'transcribe' && method === 'POST') {
      if (!ASR_KEY) {
        return json({ error: '还没配置语音识别：在 Supabase Secrets 里加 ASR_API_KEY（硅基流动的 Key 即可）' }, 400);
      }
      if (Number(req.headers.get('content-length') || 0) > 20_000_000) {
        return json({ error: '录音太长了，分几次说' }, 413);
      }
      const body = await req.json().catch(() => ({}));
      const raw = typeof body.audio === 'string' ? body.audio : '';
      if (!raw) return json({ error: '没有收到录音' }, 400);
      const audio = decodeAudioDataUrl(raw);
      if (!audio) return json({ error: '录音格式不支持或文件太大' }, 400);
      try {
        const text = await transcribeAudio(audio.bytes, audio.ext, audio.type);
        return json({ text });
      } catch (e) {
        return json({ error: (e as Error)?.message || '语音识别失败，稍后再说一次' }, 502);
      }
    }

    if (route[0] === 'tick' && (method === 'POST' || method === 'GET')) {
      return await handleTick();
    }

    if (route[0] === 'settings') {
      if (method === 'GET') {
        const rows = await sb('settings?select=key,value');
        const out: Record<string, unknown> = {};
        for (const r of rows ?? []) {
          const k = String(r?.key || '');
          if (!k || k.startsWith('last_') || k.startsWith('research_cache_') || k.startsWith('research_daily_')) continue;
          out[k] = r.value;
        }
        return json(out);
      }
      if (method === 'PUT') {
        const body = await req.json().catch(() => ({}));
        const updates: { key: string; value: string }[] = [];
        if (typeof body.bark_url === 'string') {
          updates.push({ key: 'bark_url', value: body.bark_url.trim().slice(0, 500) });
        }
        if (typeof body.wecom_url === 'string') {
          updates.push({ key: 'wecom_url', value: body.wecom_url.trim().slice(0, 500) });
        }
        if (typeof body.daily_nudge_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.daily_nudge_time.trim())) {
          updates.push({ key: 'daily_nudge_time', value: body.daily_nudge_time.trim() });
        }
        if (typeof body.daily_briefing_time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.daily_briefing_time.trim())) {
          updates.push({ key: 'daily_briefing_time', value: body.daily_briefing_time.trim() });
        }
        if (body.daily_briefing_enabled === true || body.daily_briefing_enabled === '1') {
          updates.push({ key: 'daily_briefing_enabled', value: '1' });
        } else if (body.daily_briefing_enabled === false || body.daily_briefing_enabled === '0') {
          updates.push({ key: 'daily_briefing_enabled', value: '0' });
        }
        if (typeof body.user_name === 'string') {
          updates.push({ key: 'user_name', value: body.user_name.trim().slice(0, 20) });
        }
        if (typeof body.monthly_budget === 'number' || typeof body.monthly_budget === 'string') {
          const b = Number(body.monthly_budget);
          updates.push({
            key: 'monthly_budget',
            value: Number.isFinite(b) && b > 0 && b < 1e9 ? String(Math.round(b * 100) / 100) : '',
          });
        }
        if (typeof body.briefing_city === 'string') {
          const c = body.briefing_city.trim();
          if (BRIEFING_CITIES[c]) updates.push({ key: 'briefing_city', value: c });
        }
        if (typeof body.research_field === 'string') {
          updates.push({ key: 'research_field', value: body.research_field.replace(/\s+/g, ' ').trim().slice(0, 80) });
        }
        for (const k of ['briefing_weather_on', 'briefing_news_on', 'briefing_plan_on', 'briefing_research_on'] as const) {
          const v = body[k];
          if (v === true || v === '1' || v === 1) updates.push({ key: k, value: '1' });
          else if (v === false || v === '0' || v === 0) updates.push({ key: k, value: '0' });
        }
        if (updates.length) {
          await sb('settings?on_conflict=key', {
            method: 'POST',
            body: JSON.stringify(updates.map((u) => ({ ...u, updated_at: new Date().toISOString() }))),
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          });
        }
        return json({ ok: true });
      }
    }

    if (route[0] === 'report' && method === 'GET') {
      return json({ text: await weeklyReportText() });
    }

    if (route[0] === 'dream-summary' && method === 'GET') {
      return json({ text: await dreamSummaryText() });
    }

    if (route[0] === 'research-summary' && method === 'GET') {
      const force = new URL(req.url).searchParams.get('force') === '1';
      return json(await researchSummaryData(force));
    }

    if (route[0] === 'research-digest') {
      if (route.length === 1 && method === 'GET') {
        const force = new URL(req.url).searchParams.get('force') === '1';
        try {
          return json(await getResearchDigestData({ force }));
        } catch (e) {
          return json({ error: (e as Error)?.message || '科研速报暂时没取到，稍后再试' }, 502);
        }
      }
      if (route[1] === 'push' && method === 'POST') {
        const settings = await getSettings();
        if (!(settings.bark_url || '').trim() && !(settings.wecom_url || '').trim()) {
          return json({ error: '还没有设置 Bark 或企业微信群机器人' }, 400);
        }
        let digest: ResearchDigest;
        try {
          digest = await getResearchDigestData({ settings });
        } catch (e) {
          return json({ error: (e as Error)?.message || '科研速报暂时没取到' }, 502);
        }
        if (!digest.items.length) return json({ error: '今天没有新的科研速报可以推' }, 400);
        const ok = await pushAll(settings, `📄 今日科研速报 · ${digest.field}`, researchDigestPushBody(digest));
        if (!ok) return json({ error: '推送没发出去，检查 Bark 链接或企业微信 webhook' }, 502);
        return json({ ok: true, digest });
      }
    }

    if (route[0] === 'weather' && method === 'GET') {
      const settings = await getSettings().catch(() => ({} as Record<string, string>));
      const city = briefingCity(settings);
      const fresh = new URL(req.url).searchParams.get('fresh') === '1';
      try {
        const w = await briefingWeather(city, fresh);
        return json({ city, weather: w.data });
      } catch {
        return json({ error: '天气暂时没取到，稍后再试' }, 502);
      }
    }

    if (route[0] === 'briefing') {
      if (method === 'GET') {
        return json(await buildBriefing());
      }
      if (method === 'POST') {
        const settings = await getSettings();
        if (!(settings.bark_url || '').trim() && !(settings.wecom_url || '').trim()) {
          return json({ error: '还没有设置 Bark 或企业微信群机器人' }, 400);
        }
        const b = await buildBriefing({ settings });
        const ok = await pushAll(settings, b.title, b.body);
        if (!ok) return json({ error: '推送没发出去，检查 Bark 链接或企业微信 webhook' }, 502);
        return json({ ok: true, ...b });
      }
    }

    if (route[0] === 'test-push' && method === 'POST') {
      const settings = await getSettings();
      if (!(settings.bark_url || '').trim() && !(settings.wecom_url || '').trim()) {
        return json({ ok: false, error: '还没有设置 Bark 或企业微信群机器人' }, 400);
      }
      const ok = await pushAll(settings, '记一下 · 测试推送', '如果你看到这条，推送就通了 🎉');
      if (!ok) return json({ ok: false, error: '推送没发出去，检查 Bark 链接或企业微信 webhook' }, 502);
      return json({ ok: true });
    }

    return json({ error: 'not found' }, 404);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
