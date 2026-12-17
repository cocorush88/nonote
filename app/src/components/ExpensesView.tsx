import { useState, type ReactNode } from 'react';
import { useStore } from '../data/store';
import type { Item } from '../types';
import { dayjs, dayKey, fmtDayTitle } from '../lib/date';
import { fmtMoney, parseAmount } from '../lib/money';
import { Icon } from './Icons';
import { ItemRow } from './ItemRow';
import { CategoryReport } from './Charts';
import { Empty } from './Empty';

const isSavings = (i: Item) => i.kind === 'income' && i.tags[0] === '存款';
const itemTs = (i: Item) => new Date(i.due_at || i.created_at).getTime();

export function ExpensesView({ onOpen }: { onOpen: (it: Item) => void }) {
  const s = useStore();
  const tab = s.expenseTab;
  const setTab = s.setExpenseTab;
  const [moneyTab, setMoneyTab] = useState<'all' | 'expense' | 'income'>('all');
  const curYm = dayjs().format('YYYY-MM');
  const [ym, setYm] = useState(curYm);
  const [budgetEdit, setBudgetEdit] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  const q = s.search.trim().toLowerCase();
  const match = (i: Item) =>
    !q ||
    i.title.toLowerCase().includes(q) ||
    (i.note || '').toLowerCase().includes(q) ||
    i.tags.some((t) => t.toLowerCase().includes(q));
  const byCreated = (a: Item, b: Item) => b.created_at.localeCompare(a.created_at);

  const moneyAll = s.items.filter((i) => i.kind === 'expense' || i.kind === 'income');
  const shopOpenAll = s.items.filter((i) => i.kind === 'shop' && i.status === 'open');

  const tabs = (
    <div className="seg mini ledger-tabs">
      <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setTab('ledger')}>
        账单
      </button>
      <button className={tab === 'shop' ? 'on' : ''} onClick={() => setTab('shop')}>
        购物
        {shopOpenAll.length > 0 && <em>{shopOpenAll.length}</em>}
      </button>
    </div>
  );

  if (tab === 'shop') {
    const openShop = s.items
      .filter((i) => i.kind === 'shop' && i.status === 'open' && match(i))
      .sort(byCreated);
    const bought = s.items
      .filter((i) => i.kind === 'shop' && i.status === 'done' && match(i))
      .sort((a, b) =>
        (b.completed_at || b.updated_at || b.created_at).localeCompare(
          a.completed_at || a.updated_at || a.created_at
        )
      )
      .slice(0, 40);
    if (!openShop.length && !bought.length) {
      return (
        <div className="groups expenses-view">
          {tabs}
          <Empty
            icon="cart"
            title={q ? '没有匹配的记录' : '购物清单是空的'}
            hint={q ? '换个关键词试试' : '说一句「想买降噪耳机」或发张截图，我来归类'}
          />
        </div>
      );
    }
    const shopMap = new Map<string, Item[]>();
    for (const it of openShop) {
      const k = it.tags[0] || '未分类';
      const arr = shopMap.get(k);
      if (arr) arr.push(it);
      else shopMap.set(k, [it]);
    }
    return (
      <div className="groups expenses-view">
        {tabs}
        {[...shopMap.entries()].map(([k, items]) => (
          <section className="group" key={k}>
            <div className="section-title">
              {k}
              <span>{items.length}</span>
            </div>
            <div className="card rows">
              {items.map((it) => (
                <ItemRow key={it.id} item={it} onOpen={onOpen} />
              ))}
            </div>
          </section>
        ))}
        {bought.length > 0 && (
          <section className="group">
            <div className="section-title">
              已买
              <span>{bought.length}</span>
            </div>
            <div className="card rows">
              {bought.map((it) => (
                <ItemRow key={it.id} item={it} onOpen={onOpen} />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  if (!moneyAll.length) {
    return (
      <div className="groups expenses-view">
        {tabs}
        <Empty
          icon="wallet"
          title={q ? '没有匹配的记录' : '还没有账单'}
          hint={
            q
              ? '换个关键词试试'
              : '说一句「买了咖啡 32」「收到生活费 2000」或「存款 50000」就记上了'
          }
        />
      </div>
    );
  }

  const now = dayjs();
  const hasIncome = moneyAll.some((i) => i.kind === 'income');
  const thisMonth = dayjs(ym + '-01');
  const monthNum = thisMonth.month() + 1;
  const monthLabel = thisMonth.year() === now.year() ? `${monthNum}月` : `${thisMonth.year()}年${monthNum}月`;

  const monthAll = moneyAll.filter((i) => dayjs(i.due_at || i.created_at).format('YYYY-MM') === ym);
  const monthExpenses = monthAll.filter((i) => i.kind === 'expense');
  const monthRealIncome = monthAll.filter((i) => i.kind === 'income' && !isSavings(i));
  const monthExpenseSum = monthExpenses.reduce((acc, i) => acc + (i.amount || 0), 0);
  const monthIncomeSum = monthRealIncome.reduce((acc, i) => acc + (i.amount || 0), 0);
  const monthNet = monthIncomeSum - monthExpenseSum;

  // 以最近一次「存款」快照为基线，只叠加它之后的非存款收入与支出，避免把快照前已包含的流水重复扣减
  const snapshots = moneyAll.filter(isSavings).sort((a, b) => itemTs(b) - itemTs(a));
  const snap = snapshots[0] || null;
  const snapTs = snap ? itemTs(snap) : 0;
  const savedBase = snap ? snap.amount || 0 : 0;
  const savedInc = moneyAll
    .filter((i) => {
      if (i.kind !== 'income' || isSavings(i)) return false;
      return !snap || itemTs(i) > snapTs;
    })
    .reduce((acc, i) => acc + (i.amount || 0), 0);
  const savedExp = moneyAll
    .filter((i) => i.kind === 'expense' && (!snap || itemTs(i) > snapTs))
    .reduce((acc, i) => acc + (i.amount || 0), 0);
  const saved = savedBase + savedInc - savedExp;

  const budgetNum = Number(s.config.monthlyBudget);
  const budget = Number.isFinite(budgetNum) && budgetNum > 0 ? budgetNum : 0;
  const budgetLeft = budget - monthExpenseSum;
  const budgetPct = budget > 0 ? Math.min(100, Math.round((monthExpenseSum / budget) * 100)) : 0;
  const budgetTone = budget <= 0 ? '' : monthExpenseSum > budget ? 'over' : monthExpenseSum >= budget * 0.8 ? 'warn' : 'ok';
  const isCurMonth = ym === curYm;
  const daysLeft = isCurMonth ? thisMonth.daysInMonth() - now.date() + 1 : 0;

  const startBudgetEdit = () => {
    setBudgetDraft(budget > 0 ? String(budget) : '');
    setBudgetEdit(true);
  };
  const saveBudget = () => {
    const n = parseAmount(budgetDraft);
    const next = n ? String(n) : '';
    setBudgetEdit(false);
    if (next === s.config.monthlyBudget) return;
    s.saveConfig({ ...s.config, monthlyBudget: next });
    s.toast(next ? `每月预算设为 ¥${fmtMoney(Number(next))}` : '已清除预算');
  };

  const list = monthAll
    .filter((i) => (moneyTab === 'all' || i.kind === moneyTab) && match(i))
    .sort((a, b) => itemTs(b) - itemTs(a));
  const dayMap = new Map<string, Item[]>();
  for (const it of list) {
    const k = dayKey(it.due_at || it.created_at);
    const arr = dayMap.get(k);
    if (arr) arr.push(it);
    else dayMap.set(k, [it]);
  }

  const budgetCard: ReactNode = (
    <div className={`card budget-card ${budgetTone}`}>
      {budgetEdit ? (
        <div className="budget-edit">
          <span className="budget-edit-label">{monthLabel}预算 ¥</span>
          <input
            className="budget-input"
            inputMode="decimal"
            placeholder="比如 3000"
            value={budgetDraft}
            onChange={(e) => setBudgetDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveBudget();
              if (e.key === 'Escape') setBudgetEdit(false);
            }}
            autoFocus
          />
          <button className="budget-edit-btn" onClick={saveBudget}>
            保存
          </button>
          <button className="budget-edit-btn ghost" onClick={() => setBudgetEdit(false)}>
            取消
          </button>
        </div>
      ) : budget > 0 ? (
        <>
          <div className="budget-top">
            <div>
              <div className="label">{monthLabel}预算 ¥{fmtMoney(budget)}</div>
              <strong className={budgetLeft < 0 ? 'neg' : ''}>
                {budgetLeft >= 0
                  ? `还剩 ¥${fmtMoney(budgetLeft) || 0}`
                  : `超支 ¥${fmtMoney(Math.abs(budgetLeft)) || 0}`}
              </strong>
            </div>
            <button className="budget-edit-btn" onClick={startBudgetEdit}>
              修改
            </button>
          </div>
          <div className="budget-bar">
            <i style={{ width: `${budgetPct}%` }} />
          </div>
          <div className="budget-foot">
            <span>已用 ¥{fmtMoney(monthExpenseSum) || 0} · {budgetPct}%</span>
            {daysLeft > 0 && budgetLeft > 0 && (
              <span>日均还能花 ¥{fmtMoney(budgetLeft / daysLeft)}</span>
            )}
          </div>
        </>
      ) : (
        <div className="budget-empty">
          <span>还没设{monthLabel}预算，设一个心里有数</span>
          <button className="budget-edit-btn" onClick={startBudgetEdit}>
            设预算
          </button>
        </div>
      )}
    </div>
  );

  const donut =
    monthExpenses.length > 0 && moneyTab !== 'income' ? (
      <section className="group">
        <div className="section-title">
          {monthLabel}支出分类
          <span>{monthExpenses.length} 笔</span>
        </div>
        <CategoryReport expenses={monthExpenses} caption={`${monthNum}月支出`} />
      </section>
    ) : null;

  const filterSeg = hasIncome ? (
    <div className="seg mini money-filter">
      {(
        [
          ['all', '全部'],
          ['expense', '支出'],
          ['income', '收入'],
        ] as const
      ).map(([v, label]) => (
        <button key={v} className={moneyTab === v ? 'on' : ''} onClick={() => setMoneyTab(v)}>
          {label}
        </button>
      ))}
    </div>
  ) : null;

  const dayList = [...dayMap.entries()].map(([k, items]) => {
    const exp = items.filter((i) => i.kind === 'expense').reduce((acc, i) => acc + (i.amount || 0), 0);
    const inc = items
      .filter((i) => i.kind === 'income' && !isSavings(i))
      .reduce((acc, i) => acc + (i.amount || 0), 0);
    const sum = [
      inc > 0 ? `收入 ¥${fmtMoney(inc)}` : '',
      exp > 0 ? `支出 ¥${fmtMoney(exp)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <section className="group" key={k}>
        <div className="section-title">
          {fmtDayTitle(k)}
          {sum && <span>{sum}</span>}
        </div>
        <div className="card rows">
          {items.map((it) => (
            <ItemRow key={it.id} item={it} onOpen={onOpen} />
          ))}
        </div>
      </section>
    );
  });

  return (
    <div className="groups expenses-view">
      {tabs}
      <div className="month-nav">
        <button
          className="icon-btn"
          onClick={() => setYm(thisMonth.subtract(1, 'month').format('YYYY-MM'))}
          aria-label="上个月"
        >
          <Icon name="chevronLeft" size={16} />
        </button>
        <span className="month-nav-label">{thisMonth.format('YYYY年M月')}</span>
        <button
          className="icon-btn"
          onClick={() => setYm(thisMonth.add(1, 'month').format('YYYY-MM'))}
          aria-label="下个月"
        >
          <Icon name="chevronRight" size={16} />
        </button>
        {!isCurMonth && (
          <button className="month-nav-now" onClick={() => setYm(curYm)}>
            回到本月
          </button>
        )}
      </div>

      {hasIncome ? (
        <>
          <div className="card spend-card">
            <div>
              <div className="label">{monthLabel}结余</div>
              <strong className={monthNet < 0 ? 'neg' : ''}>
                {monthNet < 0 ? '-' : ''}¥{fmtMoney(Math.abs(monthNet)) || 0}
              </strong>
            </div>
            <span className="count">
              {monthLabel} {monthAll.length} 笔
            </span>
          </div>
          <div className="money-stats">
            <div className="card money-stat">
              <div className="label">{monthLabel}收入</div>
              <strong className="income">+¥{fmtMoney(monthIncomeSum) || 0}</strong>
              <span className="count">{monthRealIncome.length} 笔</span>
            </div>
            <div className="card money-stat">
              <div className="label">{monthLabel}支出</div>
              <strong>-¥{fmtMoney(monthExpenseSum) || 0}</strong>
              <span className="count">{monthExpenses.length} 笔</span>
            </div>
          </div>
          {budgetCard}
          <div className="card balance-card">
            <div className="balance-top">
              <div>
                <div className="label">当前存款（估算）</div>
                <strong className={saved < 0 ? 'neg' : ''}>
                  {saved < 0 ? '-' : ''}¥{fmtMoney(Math.abs(saved)) || 0}
                </strong>
              </div>
              <span className="balance-tag">{snap ? '最近存款 + 之后的收支' : '收入 − 支出'}</span>
            </div>
            <div className="balance-break">
              {snap ? (
                <>
                  <span>
                    存款 ¥{fmtMoney(savedBase) || 0}（
                    {dayjs(snap.due_at || snap.created_at).format('M月D日')}）
                  </span>
                  <span>+ 之后收入 ¥{fmtMoney(savedInc) || 0}</span>
                  <span>− 之后支出 ¥{fmtMoney(savedExp) || 0}</span>
                </>
              ) : (
                <>
                  <span>+ 收入 ¥{fmtMoney(savedInc) || 0}</span>
                  <span>− 支出 ¥{fmtMoney(savedExp) || 0}</span>
                </>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="card spend-card">
            <div>
              <div className="label">{monthLabel}支出</div>
              <strong>¥{fmtMoney(monthExpenseSum) || 0}</strong>
            </div>
            <span className="count">{monthExpenses.length} 笔</span>
          </div>
          {budgetCard}
        </>
      )}

      {filterSeg}
      {donut}

      {!list.length ? (
        <div className="empty small">
          <p>
            {q
              ? '换个关键词试试'
              : !isCurMonth
                ? `${monthLabel}没有记录，点上面「回到本月」看看`
                : '这个月还没有记录，说一句「买了咖啡 32」试试'}
          </p>
        </div>
      ) : (
        dayList
      )}
    </div>
  );
}
