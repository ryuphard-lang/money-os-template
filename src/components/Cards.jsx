import { useMemo, useState } from 'react'
import { yen } from '../supabase.js'
import { confirmAction } from '../lib/confirm.js'
import {
  addMonths,
  md,
  monthShort,
  monthLabel,
  statementBreakdown,
  statementFor,
  installmentsFor,
  fixedCostsFor,
  monthOf,
  isMonth,
  dateIn,
} from '../lib/money.js'
import { Detail, Seg, Empty } from './ui.jsx'

const TABS = [
  { key: 'list', label: '明細一覧' },
  { key: 'cycle', label: '支払いサイクル' },
  { key: 'plan', label: '毎月の予定' },
  { key: 'recon', label: '請求の照合' },
]

function cardName(state, id) {
  return state.cards.find((c) => c.id === id)?.short || id
}

export default function Cards({ state, proj, cycle, dbUsage, actions }) {
  const [tab, setTab] = useState('list')
  const [cardFilter, setCardFilter] = useState('all')
  const [monthFilter, setMonthFilter] = useState('all')
  const [q, setQ] = useState('')
  const [stmtMonth, setStmtMonth] = useState(() => cycle?.month || monthOf(new Date().getFullYear(), new Date().getMonth() + 1))

  const usage = useMemo(() => [...(state.usage || []), ...(dbUsage || [])], [state.usage, dbUsage])

  const months = useMemo(() => {
    const set = new Set(usage.map((u) => String(u.date || '').slice(0, 7)).filter(isMonth))
    proj.months.forEach((m) => set.add(m))
    return [...set].sort()
  }, [usage, proj.months])

  const rows = useMemo(() => {
    const needle = q.trim()
    return usage
      .filter((u) => (cardFilter === 'all' ? true : u.cardId === cardFilter))
      .filter((u) => (monthFilter === 'all' ? true : String(u.date || '').slice(0, 7) === monthFilter))
      .filter((u) => (!needle ? true : `${u.title || ''} ${u.note || ''}`.toLowerCase().includes(needle.toLowerCase())))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  }, [usage, cardFilter, monthFilter, q])

  const total = rows.reduce((a, u) => a + (Number(u.amount) || 0), 0)
  const unverified = rows.filter((u) => !u.verified).length

  return (
    <div className="view-grid">
      <div className="sub-tabs" role="tablist" aria-label="カード明細の表示">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={'sub-tab' + (tab === t.key ? ' on' : '')}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'list' && (
        <section className="card">
          <div className="card-head">
            <span className="card-title">使いすぎを、記録する。</span>
            <button type="button" className="mini-btn accent" onClick={() => actions.openUsage()}>
              ＋ 利用を記録
            </button>
          </div>
          <div className="filters">
            <select className="in" value={cardFilter} onChange={(e) => setCardFilter(e.target.value)} aria-label="支払い方法">
              <option value="all">すべての支払い</option>
              {state.cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select className="in" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} aria-label="利用月">
              <option value="all">すべての利用月</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <input className="in" placeholder="お店・内容で検索" value={q} onChange={(e) => setQ(e.target.value)} aria-label="検索" />
          </div>
          <div className="list-summary">
            <span>{rows.length} 件の記録</span>
            <span>合計 {yen(total)}</span>
            <span className={unverified ? 'warn-text' : ''}>未照合 {unverified} 件</span>
          </div>

          {rows.length === 0 ? (
            <Empty>この条件の記録はありません。</Empty>
          ) : (
            <ul className="rows">
              {rows.map((u) => {
                const st = u.fromDb ? null : statementMonthLabel(state, u)
                return (
                  <li key={(u.fromDb ? 'db-' : '') + u.id} className={'row' + (u.included === false ? ' off' : '')}>
                    <div className="row-main">
                      <div className="row-top">
                        <span className="row-name">{u.title}</span>
                        <span className="row-amt">{yen(u.amount)}</span>
                      </div>
                      <div className="row-sub">
                        <span>{md(u.date)}</span>
                        <span className="pill xs">{cardName(state, u.cardId)}</span>
                        {st && <span className="muted">支払 {st}</span>}
                        {u.state === '資金移動' && <span className="pill xs">資金移動</span>}
                        {u.verified ? (
                          <span className="pill xs good">確認済み</span>
                        ) : (
                          <span className="pill xs">未照合</span>
                        )}
                        {u.fromDb && <span className="pill xs blue">メール同期</span>}
                        {u.note && <span className="muted">{u.note}</span>}
                      </div>
                    </div>
                    <div className="row-actions">
                      {!u.fromDb && (
                        <button type="button" className="mini-btn" onClick={() => actions.editUsage(u)}>
                          編集
                        </button>
                      )}
                      <button
                        type="button"
                        className="del"
                        aria-label={`${u.title} を削除`}
                        onClick={async () => {
                          if (await confirmAction(`「${u.title} ${yen(u.amount)}」を削除しますか？`)) actions.deleteUsage(u)
                        }}
                      >
                        ×
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="hint">
            「メール同期」は Supabase の transactions に入っている領収書です。支払月はカードの締め日から自動で判定します。
          </p>
        </section>
      )}

      {tab === 'cycle' && (
        <CycleView state={state} proj={proj} stmtMonth={stmtMonth} setStmtMonth={setStmtMonth} cycle={cycle} actions={actions} />
      )}

      {tab === 'plan' && <PlanView state={state} proj={proj} actions={actions} />}

      {tab === 'recon' && <ReconView state={state} proj={proj} actions={actions} />}
    </div>
  )
}

function statementMonthLabel(state, u) {
  const card = state.cards.find((c) => c.id === u.cardId)
  if (!card || card.kind === 'cash') return null
  const b = billingMonth(card, u.date)
  return b ? monthShort(b) + '請求' : null
}

function billingMonth(card, date) {
  const d = String(date || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null
  const month = d.slice(0, 7)
  const day = Number(d.slice(8, 10))
  const close = Number(card.closeDay) || 31
  return day <= close ? month : addMonths(month, 1)
}

/* ------------------------------ 支払いサイクル ------------------------------ */
function CycleView({ state, proj, stmtMonth, setStmtMonth, cycle, actions }) {
  const months = proj.months
  const sel = proj.byMonth[stmtMonth] || cycle
  const cards = state.cards.filter((c) => c.kind !== 'cash')

  return (
    <>
      <section className="card">
        <div className="card-head">
          <span className="card-title">{monthShort(sel.month)}使用分のカード請求</span>
          <select className="in slim" value={sel.month} onChange={(e) => setStmtMonth(e.target.value)} aria-label="使用月">
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)} 使用分
              </option>
            ))}
          </select>
        </div>
        {cards.map((card) => {
          const st = card.id === 'mainCard' ? sel.mainCard : card.id === 'subCard' ? sel.subCard : null
          if (!st) return null
          const bd = statementBreakdown(state, st, proj.extraUsage || [])
          const diff = Number(st.amount) - bd.known
          const isBudget = st.status === '予算'
          const due = card.id === 'mainCard' ? sel.dates.mainCardDue : sel.dates.subCardDue
          return (
            <div key={card.id} className="card-block">
              <div className="cb-head">
                <span className={'cb-card ' + (card.tone || '')}>{card.name}</span>
                <span className={'pill ' + (st.status === '確定' || st.status === '実測' ? 'good' : st.status === '予算' ? 'accent' : '')}>
                  {st.status}
                </span>
                <span className="cb-amt">{yen(st.amount)}</span>
              </div>
              <div className="cb-meta">
                {md(due)} 引き落とし ・ {state.accounts.find((a) => a.id === card.accountId)?.name} ・ {monthShort(st.month)}請求
              </div>
              <div className="lines">
                <Line label="サブスク・固定費" amount={bd.fixed} />
                <Line label={`分割（${bd.insts.length}件）`} amount={bd.installments} />
                <Line label={`登録した利用（${bd.rows.length}件）`} amount={bd.entered} />
                {bd.other > 0 && <Line label="入力済み（移行分）" amount={bd.other} muted />}
                {bd.fee > 0 && <Line label="再振替手数料" amount={bd.fee} />}
                <Line label={isBudget ? '通常利用枠（まだ使っていない分）' : '通常利用枠の未入力分'} amount={bd.rest} muted />
                <Line label="照合小計" amount={bd.known} strong />
                {!isBudget && Math.abs(diff) > 0 && (
                  <Line label={diff > 0 ? '請求額との差（未入力）' : '請求額を超えています'} amount={diff} tone={diff > 0 ? '' : 'over'} />
                )}
              </div>
              {st.note && <p className="hint">{st.note}</p>}
              <div className="hero-actions tight">
                <button type="button" className="mini-btn" onClick={() => actions.openStatement(card.id, st.month)}>
                  請求額を登録・変更
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => actions.openUsage({ cardId: card.id, date: dateInStatementMonth(card, st.month) })}
                >
                  ＋ 利用を追加
                </button>
              </div>
            </div>
          )
        })}
        <p className="hint">
          メインカードは末日締め（翌月27日払い）、サブカードは10日締め（翌月4日払い）です。同じ「使用分」でも請求月が1か月ずれます。
        </p>
      </section>
      <PlansMemo state={state} />
    </>
  )
}

/* 請求月の中の「その月らしい利用日」を初期値に（締め日で前月に寄る） */
function dateInStatementMonth(card, m) {
  if (!card) return `${m}-15`
  return Number(card.closeDay) >= 31 ? `${m}-15` : dateIn(addMonths(m, -1), 20)
}

/* 残高計算に入れない支払い予定（現地決済・あとで払う分など）のメモ */
function PlansMemo({ state }) {
  const plans = (state.plans || []).filter((p) => p.cardId === 'subCardLocal')
  if (!plans.length) return null
  return (
    <section className="card">
      <div className="card-head">
        <span className="card-title">残高計算に入れない支払い予定</span>
        <span className="card-sub">メモ（予測には反映しません）</span>
      </div>
      {plans.map((p) => (
        <div key={p.id} className="line">
          <div className="line-main">
            <div className="line-name">{p.label}</div>
            <div className="line-meta">
              {md(p.date)} ・ {p.note}
            </div>
          </div>
          <div className="row-amt">{yen(p.amount)}</div>
        </div>
      ))}
    </section>
  )
}

/* ------------------------------ 毎月の予定 ------------------------------ */
function PlanView({ state, proj, actions }) {
  const cards = state.cards.filter((c) => c.kind !== 'cash')
  return (
    <>
      <section className="card">
        <div className="card-head">
          <span className="card-title">毎月の支払い予定</span>
          <span className="card-sub">固定費・分割を、支払月へ</span>
        </div>
        <div className="two-col tight">
          {cards.map((card) => {
            const fixed = fixedCostsFor(state, card.id)
            const insts = installmentsFor(state, card.id, proj.months[1] || proj.months[0])
            const totalFixed = fixed.reduce((a, f) => a + Number(f.amount), 0)
            const totalInst = insts.reduce((a, i) => a + i.amount, 0)
            return (
              <div key={card.id} className="card-block">
                <div className="cb-head">
                  <span className={'cb-card ' + (card.tone || '')}>{card.name}</span>
                  <span className="cb-amt">{yen(totalFixed + totalInst)}</span>
                </div>
                <div className="cb-meta">毎月（分割 {insts.length}件・固定費 {yen(totalFixed)}）</div>
                {fixed.map((f) => (
                  <div key={f.id} className="line">
                    <div className="line-main">
                      <div className="line-name">{f.name}</div>
                      {f.note && <div className="line-meta">{f.note}</div>}
                    </div>
                    <div className="row-amt">{yen(f.amount)}</div>
                    <button type="button" className="del" aria-label={`${f.name} を削除`} onClick={() => actions.deleteFixedCost(f)}>
                      ×
                    </button>
                  </div>
                ))}
                {Number(card.budgetMonthly) > 0 && (
                  <div className="line">
                    <div className="line-main">
                      <div className="line-name">毎月の予算（通常利用枠を含む）</div>
                      <div className="line-meta">この額を請求見込みにします</div>
                    </div>
                    <div className="row-amt">{yen(card.budgetMonthly)}</div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">固定費を追加</span>
          <span className="card-sub">サブスク・毎月の支払い</span>
        </div>
        <FixedCostForm cards={cards} onAdd={actions.addFixedCost} />
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">これからの月別支出見込み</span>
          <span className="card-sub">6か月</span>
        </div>
        <div className="scroll-x">
          <table className="cmp small">
            <thead>
              <tr>
                <th className="cmp-h">支払月</th>
                {Array.from({ length: 6 }, (_, i) => addMonths(state.settings.startMonth, i + 1)).map((m) => (
                  <th key={m}>{monthShort(m)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cards.map((card) => (
                <tr key={card.id}>
                  <th>{card.short}</th>
                  {Array.from({ length: 6 }, (_, i) => addMonths(state.settings.startMonth, i + 1)).map((m) => {
                    const st = statementFor(state, card.id, m, proj.extraUsage || [])
                    return (
                      <td key={m} className="num">
                        {st && Number(st.amount) ? yen(st.amount) : '—'}
                      </td>
                    )
                  })}
                </tr>
              ))}
              <tr className="cmp-total">
                <th>合計</th>
                {Array.from({ length: 6 }, (_, i) => addMonths(state.settings.startMonth, i + 1)).map((m) => {
                  const t = cards.reduce((a, c) => a + Number(statementFor(state, c.id, m, proj.extraUsage || [])?.amount || 0), 0)
                  return (
                    <td key={m} className="num">
                      {yen(t)}
                    </td>
                  )
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function FixedCostForm({ cards, onAdd }) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [cardId, setCardId] = useState(cards[0]?.id || 'subCard')
  const submit = (e) => {
    e.preventDefault()
    const n = Number(String(amount).replace(/[^\d]/g, ''))
    if (!name.trim() || !n) return
    onAdd({ name: name.trim(), amount: n, cardId, monthly: true })
    setName('')
    setAmount('')
  }
  return (
    <form className="add-form" onSubmit={submit}>
      <input className="in" placeholder="名称（例：Netflix）" value={name} onChange={(e) => setName(e.target.value)} aria-label="名称" />
      <input className="in" inputMode="numeric" placeholder="毎月の金額" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="金額" />
      <select className="in" value={cardId} onChange={(e) => setCardId(e.target.value)} aria-label="カード">
        {cards.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <button className="btn primary" type="submit">
        ＋ 追加
      </button>
    </form>
  )
}

/* ------------------------------ 請求の照合 ------------------------------ */
function ReconView({ state, proj, actions }) {
  const [cardId, setCardId] = useState('subCard')
  const [month, setMonth] = useState(() => proj.months[1] || proj.months[0])
  const [amount, setAmount] = useState('')
  const [status, setStatus] = useState('確定')
  const months = Array.from({ length: 10 }, (_, i) => addMonths(state.settings.startMonth, i))

  const submit = (e) => {
    e.preventDefault()
    const n = Number(String(amount).replace(/[^\d]/g, ''))
    if (!n) return
    actions.saveStatement({ cardId, month, amount: n, status })
    setAmount('')
  }

  const registered = [...(state.statements || [])].sort((a, b) => (a.month < b.month ? 1 : -1))

  return (
    <>
      <section className="card">
        <div className="card-head">
          <span className="card-title">請求総額を登録</span>
          <span className="card-sub">カード会社の請求額を起点にする</span>
        </div>
        <form className="add-form" onSubmit={submit}>
          <select className="in" value={cardId} onChange={(e) => setCardId(e.target.value)} aria-label="カード">
            {state.cards
              .filter((c) => c.kind !== 'cash')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
          <select className="in" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="支払月">
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}請求
              </option>
            ))}
          </select>
          <input className="in" inputMode="numeric" placeholder="請求額（円）" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="請求額" />
          <select className="in" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="状態">
            <option value="確定">確定（サイトで確認）</option>
            <option value="未確定">未確定</option>
            <option value="予算">予算</option>
          </select>
          <button className="btn primary" type="submit">
            保存
          </button>
        </form>
        <p className="hint">
          公式の請求額を登録した月は、内訳の積み上げより請求額を優先します（二重計上しません）。CSVの取り込みはまだありません。
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">登録した請求</span>
          <span className="card-sub">{registered.length} 件</span>
        </div>
        <div className="scroll-x">
          <table className="cmp small">
            <thead>
              <tr>
                <th className="cmp-h">カード</th>
                <th>支払月</th>
                <th>請求額</th>
                <th>状態</th>
                <th>積み上げ</th>
                <th>差</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {registered.map((st) => {
                const bd = statementBreakdown(state, st, proj.extraUsage || [])
                const diff = Number(st.amount) - bd.known
                return (
                  <tr key={st.id}>
                    <th>{cardName(state, st.cardId)}</th>
                    <td>{monthLabel(st.month)}</td>
                    <td className="num">{yen(st.amount)}</td>
                    <td>
                      <span className={'pill xs ' + (st.status === '確定' || st.status === '実測' ? 'good' : '')}>{st.status}</span>
                    </td>
                    <td className="num">{yen(bd.known)}</td>
                    <td className={'num ' + (diff < 0 ? 'over' : '')}>
                      {diff === 0 ? '—' : (diff < 0 ? '−' : '+') + yen(Math.abs(diff))}
                    </td>
                    <td>
                      <button type="button" className="del" aria-label="削除" onClick={() => actions.deleteStatement(st)}>
                        ×
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function Line({ label, amount, strong, muted, tone }) {
  const n = Number(amount) || 0
  return (
    <div className={'line' + (strong ? ' strong' : '')}>
      <div className="line-main">
        <div className="line-name">{label}</div>
      </div>
      <div className={'row-amt' + (tone ? ' ' + tone : n < 0 ? ' minus' : '') + (muted ? ' muted' : '')}>
        {n < 0 ? '−' : ''}
        {yen(Math.abs(n))}
      </div>
    </div>
  )
}
