import type { Config, Item } from '../types';
import type { ResearchDigest } from '../data/adapter';
import { emptyConfig } from '../types';

const ITEMS_KEY = 'jot.local.items';
const CONFIG_KEY = 'jot.config';

function laterToday(
  now: Date,
  preferredH: number,
  preferredM: number,
  fallbackH: number,
  fallbackM: number
): string {
  const preferred = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    preferredH,
    preferredM,
    0,
    0
  );
  if (preferred.getTime() > now.getTime()) return preferred.toISOString();
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    fallbackH,
    fallbackM,
    0,
    0
  ).toISOString();
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function at(d: Date, h: number, m: number): string {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).toISOString();
}

function isoAt(now: Date, dayOffset: number, h: number, m: number): string {
  return at(addDays(startOfDay(now), dayOffset), h, m);
}

function monthDayAt(now: Date, dayOffset: number, h: number, m: number): string {
  const day = Math.max(1, now.getDate() + dayOffset);
  return at(new Date(now.getFullYear(), now.getMonth(), day), h, m);
}

function prevMonthAt(now: Date, day: number, h: number, m: number): string {
  return at(new Date(now.getFullYear(), now.getMonth() - 1, day), h, m);
}

function mk(p: Partial<Item> & Pick<Item, 'id' | 'kind' | 'title'>): Item {
  const created = p.created_at || new Date().toISOString();
  return {
    note: null,
    due_at: null,
    remind_at: null,
    status: 'open',
    tags: [],
    priority: 0,
    amount: null,
    duration: null,
    distance: null,
    exercises: null,
    link: null,
    photo: null,
    raw_input: null,
    source: 'demo',
    notified: false,
    updated_at: created,
    completed_at: null,
    ...p,
    created_at: created,
  };
}

function buildDemoItems(now: Date): Item[] {
  const daysSinceMonday = (now.getDay() + 6) % 7;
  const today = startOfDay(now);
  const items: Item[] = [];

  // 任务
  const task1 = isoAt(now, -1, 8, 12);
  const dryCleanDue = laterToday(now, 20, 0, 23, 58);
  const dryCleanRemind = laterToday(now, 19, 45, 23, 53);
  const callDue = laterToday(now, 21, 0, 23, 59);
  const callRemind = laterToday(now, 20, 50, 23, 54);
  items.push(
    mk({
      id: 'demo-task-dry-clean',
      kind: 'task',
      title: '取干洗的外套',
      due_at: dryCleanDue,
      remind_at: dryCleanRemind,
      tags: ['生活'],
      raw_input: '今晚八点去取干洗的外套 #生活',
      created_at: task1,
    }),
    mk({
      id: 'demo-task-call-home',
      kind: 'task',
      title: '给家里打个电话',
      due_at: callDue,
      remind_at: callRemind,
      tags: ['生活'],
      raw_input: '今晚九点给家里打个电话 #生活',
      created_at: isoAt(now, -1, 21, 10),
    }),
    mk({
      id: 'demo-task-report',
      kind: 'task',
      title: '把季度报告发给老王',
      due_at: isoAt(now, 1, 15, 0),
      remind_at: isoAt(now, 1, 14, 50),
      tags: ['工作'],
      raw_input: '明天下午3点前把季度报告发给老王 #工作',
      created_at: isoAt(now, -1, 8, 40),
    }),
    mk({
      id: 'demo-task-power',
      kind: 'task',
      title: '交电费',
      due_at: isoAt(now, 1, 23, 59),
      tags: ['生活'],
      raw_input: '明天交电费 #生活',
      created_at: isoAt(now, -1, 18, 10),
    }),
    mk({
      id: 'demo-task-slides',
      kind: 'task',
      title: '准备下周的分享会 PPT',
      due_at: isoAt(now, 2, 18, 0),
      remind_at: isoAt(now, 2, 17, 30),
      tags: ['工作'],
      raw_input: '后天前准备下周的分享会 PPT #工作',
      created_at: isoAt(now, -2, 9, 0),
    }),
    mk({
      id: 'demo-task-bnb',
      kind: 'task',
      title: '订周末的民宿',
      due_at: isoAt(now, 3, 17, 0),
      remind_at: isoAt(now, 3, 9, 0),
      tags: ['旅行'],
      raw_input: '周六前订好周末的民宿 #旅行',
      created_at: isoAt(now, -3, 10, 0),
    }),
    mk({
      id: 'demo-task-dentist',
      kind: 'task',
      title: '上午去看牙',
      due_at: isoAt(now, 5, 10, 0),
      remind_at: isoAt(now, 5, 9, 30),
      tags: ['健康'],
      raw_input: '上午去看牙 #健康',
      created_at: isoAt(now, -1, 19, 30),
    }),
    mk({
      id: 'demo-task-package',
      kind: 'task',
      title: '取快递',
      status: 'done',
      due_at: isoAt(now, -1, 14, 0),
      completed_at: isoAt(now, -1, 13, 20),
      tags: ['生活'],
      raw_input: '今天下午取快递',
      created_at: isoAt(now, -2, 20, 5),
    }),
    mk({
      id: 'demo-task-desk',
      kind: 'task',
      title: '整理桌面和文件夹',
      status: 'done',
      due_at: isoAt(now, -3, 18, 0),
      completed_at: isoAt(now, -3, 17, 40),
      tags: ['生活'],
      raw_input: '整理一下桌面和文件夹 #生活',
      created_at: isoAt(now, -4, 9, 0),
    })
  );

  // 记账：本月支出
  const expense = (
    id: string,
    title: string,
    amount: number,
    tag: string,
    offset: number,
    h: number,
    m: number,
    raw: string
  ) => {
    const ts = monthDayAt(now, offset, h, m);
    items.push(
      mk({
        id,
        kind: 'expense',
        title,
        amount,
        tags: [tag],
        due_at: ts,
        raw_input: raw,
        created_at: ts,
      })
    );
  };
  expense('demo-exp-latte', '拿铁', 18, '餐饮', 0, 9, 20, '拿铁 18 元 #餐饮');
  expense('demo-exp-noodles', '牛肉面', 22, '餐饮', 0, 12, 10, '午饭牛肉面 22 元 #餐饮');
  expense('demo-exp-metro', '地铁充值', 100, '交通', -1, 8, 40, '地铁充值 100 元 #交通');
  expense('demo-exp-market', '超市采购', 86.4, '日用', -2, 19, 5, '超市采购 86.4 元 #日用');
  expense('demo-exp-movie', '电影票', 45, '娱乐', -3, 19, 30, '电影票 45 元 #娱乐');
  expense('demo-exp-lamp', '台灯', 129, '购物', -4, 15, 20, '买了个台灯 129 元 #购物');
  expense('demo-exp-phone', '话费充值', 50, '通信', -5, 10, 0, '话费充值 50 元 #通信');
  expense('demo-exp-pool', '游泳馆门票', 35, '运动', -2, 18, 20, '游泳馆门票 35 元 #运动');
  expense('demo-exp-fruit', '水果', 22.8, '餐饮', -4, 20, 15, '水果 22.8 元 #餐饮');
  expense('demo-exp-beans', '咖啡豆', 68, '餐饮', -6, 14, 10, '咖啡豆 68 元 #餐饮');

  // 收入 / 存款
  const salaryTs = at(new Date(now.getFullYear(), now.getMonth(), 1), 10, 0);
  const feeTs = monthDayAt(now, -4, 16, 0);
  const depositTs = prevMonthAt(now, 15, 9, 0);
  items.push(
    mk({
      id: 'demo-inc-salary',
      kind: 'income',
      title: '工资',
      amount: 8500,
      tags: ['工资'],
      due_at: salaryTs,
      raw_input: '收到工资 8500',
      created_at: salaryTs,
    }),
    mk({
      id: 'demo-inc-fee',
      kind: 'income',
      title: '稿费',
      amount: 800,
      tags: ['兼职'],
      due_at: feeTs,
      raw_input: '收到稿费 800',
      created_at: feeTs,
    }),
    mk({
      id: 'demo-inc-deposit',
      kind: 'income',
      title: '存款',
      amount: 30000,
      tags: ['存款'],
      due_at: depositTs,
      raw_input: '我目前的存款有 30000',
      created_at: depositTs,
    })
  );

  // 购物清单
  items.push(
    mk({
      id: 'demo-shop-keyboard',
      kind: 'shop',
      title: '机械键盘',
      amount: 499,
      tags: ['数码'],
      raw_input: '想买机械键盘 #数码',
      created_at: isoAt(now, -6, 21, 10),
    }),
    mk({
      id: 'demo-shop-chair',
      kind: 'shop',
      title: '人体工学椅',
      amount: 1299,
      tags: ['家居'],
      raw_input: '想买人体工学椅 #家居',
      created_at: isoAt(now, -8, 22, 0),
    }),
    mk({
      id: 'demo-shop-kettle',
      kind: 'shop',
      title: '手冲咖啡壶',
      amount: 199,
      tags: ['家居'],
      raw_input: '种草手冲咖啡壶 #家居',
      created_at: isoAt(now, -10, 20, 30),
    }),
    mk({
      id: 'demo-shop-headphones',
      kind: 'shop',
      title: '降噪耳机',
      amount: 899,
      tags: ['数码'],
      status: 'done',
      raw_input: '想买降噪耳机 #数码',
      completed_at: isoAt(now, -9, 15, 0),
      created_at: isoAt(now, -12, 21, 0),
    })
  );

  // 运动（本周）
  const runTs = at(today, 19, 30);
  items.push(
    mk({
      id: 'demo-wk-run',
      kind: 'workout',
      title: '跑步',
      note: '滨江夜跑',
      duration: 30,
      distance: 5000,
      tags: ['跑步'],
      due_at: runTs,
      raw_input: '跑步 30 分钟 5 公里 #跑步',
      created_at: runTs,
    })
  );
  const gymDay = daysSinceMonday >= 1 ? addDays(today, -1) : today;
  const gymTs = at(gymDay, daysSinceMonday >= 1 ? 20 : 7, daysSinceMonday >= 1 ? 0 : 30);
  items.push(
    mk({
      id: 'demo-wk-gym',
      kind: 'workout',
      title: '健身',
      duration: 50,
      tags: ['健身'],
      exercises: [
        { name: '高位下拉', weight: 31.5, sets: 4, reps: 12 },
        { name: '坐姿划船', weight: 31.5, sets: 4, reps: 12 },
        { name: '卧推', weight: 40, sets: 4, reps: 10 },
        { name: '哑铃弯举', weight: 12, sets: 3, reps: 12 },
      ],
      due_at: gymTs,
      raw_input: '高位下拉 31.5kg 四组，坐姿划船 31.5kg 四组，卧推 40kg 四组，哑铃弯举 12kg 三组',
      created_at: gymTs,
    })
  );
  if (daysSinceMonday >= 2) {
    const swimTs = isoAt(now, -2, 18, 30);
    items.push(
      mk({
        id: 'demo-wk-swim',
        kind: 'workout',
        title: '游泳',
        duration: 25,
        distance: 800,
        tags: ['游泳'],
        due_at: swimTs,
        raw_input: '游泳 800 米 25 分钟',
        created_at: swimTs,
      })
    );
  }
  if (daysSinceMonday >= 4) {
    const cycleTs = isoAt(now, -4, 16, 0);
    items.push(
      mk({
        id: 'demo-wk-cycle',
        kind: 'workout',
        title: '骑行',
        duration: 45,
        distance: 16000,
        tags: ['骑行'],
        due_at: cycleTs,
        raw_input: '骑行 16 公里 45 分钟',
        created_at: cycleTs,
      })
    );
  }
  if (daysSinceMonday >= 5) {
    const oldRunTs = isoAt(now, -5, 19, 0);
    items.push(
      mk({
        id: 'demo-wk-run-old',
        kind: 'workout',
        title: '跑步',
        duration: 28,
        distance: 4500,
        tags: ['跑步'],
        due_at: oldRunTs,
        raw_input: '跑步 28 分钟 4.5 公里',
        created_at: oldRunTs,
      })
    );
  }
  const lastRunTs = isoAt(now, -8, 19, 0);
  items.push(
    mk({
      id: 'demo-wk-run-last',
      kind: 'workout',
      title: '跑步',
      duration: 28,
      distance: 4500,
      tags: ['跑步'],
      due_at: lastRunTs,
      raw_input: '跑步 28 分钟 4.5 公里',
      created_at: lastRunTs,
    })
  );

  // 科研
  const research = (
    id: string,
    title: string,
    note: string,
    tags: string[],
    offset: number,
    h: number,
    m: number,
    raw: string
  ) => {
    const ts = isoAt(now, offset, h, m);
    items.push(
      mk({
        id,
        kind: 'research',
        title,
        note,
        tags,
        due_at: ts,
        raw_input: raw,
        created_at: ts,
      })
    );
  };
  research(
    'demo-research-baseline',
    '复现了图像分类基线，整理好训练与评估脚本',
    '对齐数据增强和评估指标，完成三组对比实验并整理成表格。',
    ['仿真', '论文'],
    0,
    10,
    30,
    '科研：复现了图像分类基线，整理好训练与评估脚本 #仿真 #论文'
  );
  research(
    'demo-research-notes',
    '整理了小样本学习的文献笔记，对比三种常见方法',
    '梳理了原型网络、匹配网络和微调方案的适用场景与优缺点。',
    ['论文'],
    -1,
    16,
    10,
    '科研：整理了小样本学习的文献笔记，对比三种常见方法 #论文'
  );
  research(
    'demo-research-ablation',
    '完成一组消融实验，定位数据增强对准确率的影响',
    '控制变量做了三组，去掉数据增强后准确率下降约 3 个点，已补做随机种子复现。',
    ['实验', '分析'],
    -2,
    15,
    0,
    '实验记录：完成一组消融实验，定位数据增强对准确率的影响 #实验 #分析'
  );
  research(
    'demo-research-script',
    '写好数据清洗与可视化脚本，方便后续实验复用',
    '统一了输入格式，自动输出类别分布和误差分析图。',
    ['实现'],
    -4,
    11,
    20,
    '科研：写好数据清洗与可视化脚本，方便后续实验复用 #实现'
  );
  research(
    'demo-research-survey',
    '读完一篇大模型推理加速综述，整理了关键结论',
    '把蒸馏、量化和缓存复用三类方法的核心思路记成了对照表。',
    ['论文', '分析'],
    -6,
    20,
    40,
    '论文笔记：读完一篇大模型推理加速综述，整理了关键结论 #论文 #分析'
  );

  // 梦境
  const dream = (
    id: string,
    title: string,
    note: string,
    tags: string[],
    offset: number,
    h: number,
    m: number,
    raw: string
  ) => {
    const ts = isoAt(now, offset, h, m);
    items.push(
      mk({
        id,
        kind: 'dream',
        title,
        note,
        tags,
        due_at: ts,
        raw_input: raw,
        created_at: ts,
      })
    );
  };
  dream(
    'demo-dream-sea',
    '在海上骑自行车',
    '梦见在海上骑自行车，海面像玻璃一样透明，车轮下面全是鱼。',
    ['自由', '海'],
    0,
    7,
    20,
    '记个梦，昨晚梦见在海上骑自行车，海面像玻璃一样透明'
  );
  dream(
    'demo-dream-sunrise',
    '和一群朋友去山顶看日出',
    '梦见和一群朋友去山顶看日出，太阳出来的时候大家都在鼓掌。',
    ['朋友', '自由'],
    -2,
    7,
    35,
    '记个梦，昨晚梦见和一群朋友去山顶看日出'
  );
  dream(
    'demo-dream-train',
    '赶不上高铁，行李箱还丢了',
    '梦见赶不上高铁，行李箱还丢了，一直在站台里跑。',
    ['焦虑', '追赶'],
    -5,
    7,
    10,
    '记个梦，昨晚梦见赶不上高铁，行李箱还丢了'
  );

  // 备忘
  items.push(
    mk({
      id: 'demo-memo-hike',
      kind: 'memo',
      title: '周末去爬山看枫叶',
      tags: ['想法'],
      raw_input: '想法：周末去爬山看枫叶',
      created_at: isoAt(now, -1, 22, 10),
    }),
    mk({
      id: 'demo-memo-progress',
      kind: 'memo',
      title: '给晨报加一个本周进度条',
      tags: ['灵感'],
      raw_input: '灵感：给晨报加一个本周进度条',
      created_at: isoAt(now, -2, 22, 40),
    }),
    mk({
      id: 'demo-memo-earphone',
      kind: 'memo',
      title: '降噪耳机选购对比清单',
      tags: ['资料'],
      raw_input: '资料：降噪耳机选购对比清单',
      created_at: isoAt(now, -3, 21, 15),
    })
  );

  return items;
}

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function buildDemoResearchDigest(now = new Date()): ResearchDigest {
  const date = ymd(now);
  return {
    date,
    generated_at: now.toISOString(),
    field: '人工智能与机器学习',
    keywords: ['language model', 'few-shot learning', 'computer vision'],
    intro:
      '这是两条虚构的示例论文，用来展示每日科研速报的排版；连接 Supabase 后会换成真实的 arXiv 和期刊论文。',
    items: [
      {
        id: 'demo-digest-long-context',
        source: 'demo',
        title: 'Memory-Efficient Attention for Long-Context Language Models',
        title_zh: '更省显存的长上下文注意力方法（示例）',
        summary:
          '提出一种分块稀疏的注意力实现，在不明显损失长文本理解效果的前提下降低显存占用，并给出了可复现的实验设置。',
        why: '适合了解长上下文训练里的工程取舍。',
        tags: ['长上下文', '注意力', '效率'],
        authors: '示例作者',
        venue: '示例 · 每日速报',
        date,
        url: '',
        figure: null,
      },
      {
        id: 'demo-digest-few-shot',
        source: 'demo',
        title: 'A Unified Benchmark for Few-Shot Image Classification',
        title_zh: '小样本图像分类的统一评测框架（示例）',
        summary:
          '整理了常见小样本分类任务的数据划分与评测流程，对比了原型方法和微调方法在不同设置下的稳定性。',
        why: '可以当作实验设计和对比表格的参考。',
        tags: ['小样本', '图像分类', '评测'],
        authors: '示例作者',
        venue: '示例 · 每日速报',
        date,
        url: '',
        figure: null,
      },
    ],
  };
}

export function ensureDemoSeed(): void {
  if (typeof window === 'undefined' || window.jot?.isElectron) return;
  try {
    if (localStorage.getItem(ITEMS_KEY) !== null) return;
    const rawConfig = localStorage.getItem(CONFIG_KEY);
    let storedConfig: Partial<Config> | null = null;
    if (rawConfig) {
      try {
        storedConfig = JSON.parse(rawConfig) as Partial<Config>;
      } catch {
        storedConfig = null;
      }
    }
    if (storedConfig && storedConfig.url && storedConfig.token) return;
    localStorage.setItem(ITEMS_KEY, JSON.stringify(buildDemoItems(new Date())));
    if (storedConfig === null) {
      const demoConfig: Config = {
        ...emptyConfig,
        name: '小夏',
        briefingCity: '上海',
        monthlyBudget: '3000',
      };
      localStorage.setItem(CONFIG_KEY, JSON.stringify(demoConfig));
    }
  } catch {
    /* storage unavailable */
  }
}
