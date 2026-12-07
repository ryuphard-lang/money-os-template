/* ============================================================================
 * お金の計算はこのファイルに集約する（コンポーネントに散らさない）
 *  - 使用月サイクル / カードの締め日と引落日
 *  - 収入（固定報酬・制作費・消費税・源泉・パートナー）
 *  - カード請求額と内訳（固定費・分割・入力済み・未入力枠・手数料）
 *  - 2口座の日付単位キャッシュフロー（残高連鎖・口座間移動・不足）
 * ========================================================================== */

const pad = (n) => String(n).padStart(2, '0')

/* ------------------------------ 月・日付 ------------------------------ */
export const monthOf = (y, m) => `${y}-${pad(m)}`
export const parseMonth = (m) => ({ y: Number(String(m).slice(0, 4)), m: Number(String(m).slice(5, 7)) })
export const isMonth = (m) => /^\d{4}-\d{2}$/.test(String(m || ''))

export const addMonths = (m, n) => {
  const { y, m: mo } = parseMonth(m)
  const d = new Date(Date.UTC(y, mo - 1 + n, 1))
  return monthOf(d.getUTCFullYear(), d.getUTCMonth() + 1)
}

export const lastDay = (m) => {
  const { y, m: mo } = parseMonth(m)
  return new Date(Date.UTC(y, mo, 0)).getUTCDate()
}

export const dateIn = (m, day) => `${m}-${pad(Math.min(Number(day) || 1, lastDay(m)))}`
export const monthLabel = (m) => `${parseMonth(m).y}年${parseMonth(m).m}月`
export const monthShort = (m) => `${parseMonth(m).m}月`
export const monthNum = (m) => parseMonth(m).m
export const monthEnd = (m) => dateIn(m, lastDay(m))
export const md = (d) => (d ? `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}` : '')
export const ymd = (d) => (d ? String(d).slice(0, 10).replace(/-/g, '/') : '')
export const addDays = (d, n) => {
  const t = new Date(`${String(d).slice(0, 10)}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
export const isWeekend = (d) => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay()
  return w === 0 || w === 6
}
/* 銀行休業日（土日）は翌営業日扱い。祝日は考慮しない（注記で明示） */
export const nextBusinessDay = (d) => {
  let x = d
  let i = 0
  while (isWeekend(x) && i++ < 7) x = addDays(x, 1)
  return x
}
export const prevBusinessDay = (d) => {
  let x = addDays(d, -1)
  let i = 0
  while (isWeekend(x) && i++ < 7) x = addDays(x, -1)
  return x
}
export const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000)

export const sum = (arr, f = (x) => x) => (arr || []).reduce((a, x) => a + (Number(f(x)) || 0), 0)

/* ------------------------------ カード・口座 ------------------------------ */
export const cardOf = (state, id) => (state.cards || []).find((c) => c.id === id) || null
export const accountOf = (state, id) => (state.accounts || []).find((a) => a.id === id) || null

/** 締め日と支払日から「請求月」と「引落日」を出す */
export function billingOf(card, dateStr) {
  const d = String(dateStr || '').slice(0, 10)
  if (!card || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null
  const month = d.slice(0, 7)
  const day = Number(d.slice(8, 10))
  if (card.kind === 'cash') return { statement: month, due: d, cash: true }
  const close = Number(card.closeDay) || 31
  const pay = Number(card.payDay) || 27
  // 締め日が月内（例 10日）なら、それ以降の利用は翌月請求
  const statement = day <= close ? month : addMonths(month, 1)
  return { statement, due: nextBusinessDay(dateIn(addMonths(statement, 1), pay)) }
}

/**
 * 使用月サイクル：どの支払日で締めるか。
 *  - 末締めのカード（closeDay 28以上）は、その月の利用が翌月の支払日に落ちる
 *  - 月内締めのカード（closeDay 10 など）は、翌月請求・翌々月の支払日
 *  - 入金は翌月末（名目日）。締め日・支払日は state.cards の設定から読む
 */
export function cycleDates(month, state) {
  const incomeMonth = addMonths(month, 1)
  const cards = (state && state.cards) || []
  const main = cards.find((c) => c.id === 'mainCard')
  const sub = cards.find((c) => c.id === 'subCard')
  const statementOf = (card, m) => (card && Number(card.closeDay) < 28 ? addMonths(m, 1) : m)
  const mainStatement = statementOf(main, month)
  const subStatement = statementOf(sub, month)
  return {
    month,
    mainCardStatement: mainStatement,
    mainCardDue: nextBusinessDay(dateIn(addMonths(mainStatement, 1), Number(main?.payDay) || 27)),
    subCardStatement: subStatement,
    subCardDue: nextBusinessDay(dateIn(addMonths(subStatement, 1), Number(sub?.payDay) || 4)),
    incomeDue: dateIn(incomeMonth, lastDay(incomeMonth)),
    window: { start: dateIn(month, 11), end: dateIn(incomeMonth, 10) },
  }
}

/** 請求月に対する「利用期間」（明細の突合範囲） */
export function statementWindow(card, statementMonth) {
  if (!card) return null
  if (Number(card.closeDay) >= 31) {
    return { start: dateIn(statementMonth, 1), end: dateIn(statementMonth, lastDay(statementMonth)) }
  }
  return { start: dateIn(addMonths(statementMonth, -1), 11), end: dateIn(statementMonth, Number(card.closeDay) || 10) }
}

/* ------------------------------ 分割 ------------------------------ */
export function installmentAmount(inst, month) {
  if (!inst.firstMonth || month < inst.firstMonth) return 0
  if (inst.lastMonth && month > inst.lastMonth) return 0
  if (inst.switchMonth && month >= inst.switchMonth) return Number(inst.monthlyAfter ?? inst.monthly) || 0
  return Number(inst.monthly) || 0
}

export function installmentsFor(state, cardId, month) {
  return (state.installments || [])
    .filter((i) => i.cardId === cardId)
    .map((i) => ({ ...i, amount: installmentAmount(i, month) }))
    .filter((i) => i.amount !== 0)
}

/* ------------------------------ 収入・請求 ------------------------------ */
export function incomeFor(state, month) {
  const s = state.settings
  const locked = state.locked?.[month]
  if (locked && locked.income != null) {
    return {
      locked: true,
      fixed: null,
      production: null,
      productionReal: true,
      invoices: [],
      tax: null,
      withholding: null,
      other: 0,
      gross: locked.income,
      net: locked.income,
      note: locked.incomeNote || '実績（確定）',
    }
  }
  const invs = (state.invoices || []).filter((i) => i.month === month)
  const productionInvoices = invs.filter((i) => i.kind !== '立替')
  const reimb = sum(invs.filter((i) => i.kind === '立替'), (i) => Number(i.unitPrice) * Number(i.qty || 1))
  const realProd = sum(productionInvoices, (i) => Number(i.unitPrice) * Number(i.qty || 1))
  const production = realProd > 0 ? realProd : Number(s.oneOffMonthly) || 0
  const fixed = Number(s.fixedMonthly) || 0
  const base = fixed + production
  const tax = Math.round(base * Number(s.taxRate ?? 0.1))
  const withholding = Math.round(production * Number(s.withholdingRate ?? 0.1021))
  const other = sum((state.otherIncomes || []).filter((o) => o.month === month), (o) => o.amount)
  return {
    locked: false,
    fixed,
    production,
    productionReal: realProd > 0,
    invoices: invs,
    reimb,
    tax,
    withholding,
    other,
    base,
    gross: base + tax,
    net: base + tax - withholding + reimb + other,
  }
}

export function partnerFor(state, month) {
  const s = state.settings
  const locked = state.locked?.[month]
  if (locked && locked.partner != null) return locked.partner
  const inc = incomeFor(state, month)
  return Math.round((inc.fixed + inc.production) * Number(s.partnerRate ?? 0.1) * (1 + Number(s.taxRate ?? 0.1)))
}

/* ------------------------------ カード請求 ------------------------------ */
export function fixedCostsFor(state, cardId) {
  return (state.fixedCosts || []).filter((f) => f.cardId === cardId && f.monthly !== false)
}

export function usageInStatement(state, cardId, statementMonth, extra = []) {
  const card = cardOf(state, cardId)
  const win = statementWindow(card, statementMonth)
  if (!win) return []
  return [...(state.usage || []), ...extra].filter((u) => {
    if (u.cardId !== cardId || !u.date || u.state === '資金移動') return false
    if (u.statement) return u.statement === statementMonth
    return u.date >= win.start && u.date <= win.end
  })
}

/** 明細1件が属する請求月 */
export function statementMonthOfUsage(state, u) {
  if (u.statement) return u.statement
  const card = cardOf(state, u.cardId)
  if (!card || card.kind === 'cash') return null
  const b = billingOf(card, u.date)
  return b ? b.statement : null
}

/** 請求額と内訳（固定費・分割・入力済み・手数料・未入力枠） */
export function statementBreakdown(state, st, extra = []) {
  const card = cardOf(state, st.cardId)
  const fixed = sum(fixedCostsFor(state, st.cardId), (f) => f.amount)
  const insts = installmentsFor(state, st.cardId, st.month)
  const installments = sum(insts, (i) => i.amount)
  const rows = usageInStatement(state, st.cardId, st.month, extra).filter((u) => u.included !== false)
  const entered = sum(rows, (u) => u.amount)
  const other = Number(st.enteredAdjust || 0)
  const fee = Number(st.fee || 0)
  /* 公式請求額（確定・実測）は個別明細を含んだ額なので、入力済みを足さない */
  const counted = st.authoritative ? fixed + installments + other + fee : fixed + installments + entered + other + fee
  const rest = Math.max(0, Number(st.amount) - counted)
  return {
    fixed,
    installments,
    insts,
    entered,
    rows,
    other,
    fee,
    known: counted,
    rest,
    over: counted > Number(st.amount) ? counted - Number(st.amount) : 0,
    card,
  }
}

/** その支払月の請求（登録が無ければ見込みで作る） */
export function statementFor(state, cardId, statementMonth, extra = []) {
  const found = (state.statements || []).find((s) => s.cardId === cardId && s.month === statementMonth)
  if (found) return { ...found, estimated: false }
  const card = cardOf(state, cardId)
  if (!card) return null
  const fixed = sum(fixedCostsFor(state, cardId), (f) => f.amount)
  const installments = sum(installmentsFor(state, cardId, statementMonth), (i) => i.amount)
  const entered = sum(
    usageInStatement(state, cardId, statementMonth, extra).filter((u) => u.included !== false),
    (u) => u.amount
  )
  if (Number(card.budgetMonthly) > 0) {
    return {
      id: `est-${cardId}-${statementMonth}`,
      cardId,
      month: statementMonth,
      amount: Math.max(Number(card.budgetMonthly), fixed + installments + entered),
      status: '見込み',
      estimated: true,
      note: '毎月の予算から見込み',
    }
  }
  return {
    id: `est-${cardId}-${statementMonth}`,
    cardId,
    month: statementMonth,
    amount: fixed + installments + entered,
    status: '見込み',
    estimated: true,
    note: '固定費＋分割＋入力済みから見込み',
  }
}

export function statementsForCycle(state, cycleMonth, extra = []) {
  const d = cycleDates(cycleMonth, state)
  return {
    mainCard: statementFor(state, 'mainCard', d.mainCardStatement, extra),
    subCard: statementFor(state, 'subCard', d.subCardStatement, extra),
    subCardLocal: statementFor(state, 'subCardLocal', d.subCardStatement, extra),
    dates: d,
  }
}

/* ------------------------------ サイクル（1か月分） ------------------------------ */
export function buildCycle(state, month, extra = []) {
  const s = state.settings
  const locked = state.locked?.[month]
  const inc = incomeFor(state, month)
  const partner = partnerFor(state, month)
  const sts = statementsForCycle(state, month, extra)
  const rak = sts.mainCard
  const sai = sts.subCard
  const cash = locked?.cash != null ? locked.cash : Number(s.cashPlan) || 0
  const other = Number(locked?.other) || 0
  /* 口座から現金を引き出した分（支出ではなく、財布への移動）。locked に日付ごと持つ */
  const withdrawals = (locked?.withdrawals || [])
    .filter((w) => w && w.date)
    .map((w) => ({ account: 'mainBank', label: '現金引き出し', ...w, amount: Number(w.amount) || 0 }))
  const withdrawTotal = sum(withdrawals, (w) => w.amount)
  /* 口座残高の連鎖から出ていく「その他の出金」＝ other ＋ 現金引出 */
  const otherOut = other + withdrawTotal
  /* 実際に組んだ口座間の振替（金額が分かっているときだけ。無ければ不足分を自動で入れる） */
  const transfers = (locked?.transfers || [])
    .filter((t) => t && t.date && t.from && t.to)
    .map((t) => ({ label: '口座間の移動', ...t, amount: Number(t.amount) || 0 }))
  /* 請求ごとに実際の引落日（dueDate）が分かっている場合はそれを優先 */
  const mainCardDue = rak?.dueDate || sts.dates.mainCardDue
  const subCardDue = sai?.dueDate || sts.dates.subCardDue
  const ownUsage = Number(rak?.amount || 0) + Number(sai?.amount || 0) + cash
  const payTotal = ownUsage + partner
  return {
    month,
    label: monthLabel(month),
    locked: Boolean(locked),
    dates: { ...sts.dates, mainCardDue, subCardDue },
    mainCardDue,
    subCardDue,
    income: inc,
    partner,
    mainCard: rak,
    subCard: sai,
    cash,
    other,
    withdrawals,
    withdrawTotal,
    transfers,
    otherOut,
    ownUsage,
    payTotal,
    net: inc.net - payTotal,
    cashOut: cash,
  }
}

/* 同じ日の並び順。振替は入金・契約分のあと、メインカード・サブカードの引落の前（同じ日なら引落の直前） */
const EVENT_ORDER = { income: 0, other_in: 1, withdraw: 2, partner: 3, transfer: 4, mainCard: 5, subCard: 6, other: 7, cover: 8 }

/**
 * 2口座の日付単位キャッシュフロー。
 * 起点（前回の支払い後）から、入金・パートナー・メインカード・サブカードを日付順に並べ、
 * 引落口座が足りないときは、もう一方の口座から「前営業日」に振替を入れる。
 *
 * 「不足」はサイクルの締め残高（最後の支払い後・2口座合計）が実際にマイナスになったときだけ。
 * カード引落が入金より先に来る月のように、日付のズレで一時的にマイナスになるだけの場合は
 * 警告にせず、`cycle.dips`（参考表示）に残す。入金があった日は、マイナスになった口座を
 * 入金口座から同じ日に補填する（口座間移動＝`kind: 'cover'`）。
 */
export function buildProjection(state, count = 5, extraUsage = []) {
  const s = state.settings
  const start = isMonth(s.startMonth) ? s.startMonth : monthOf(new Date().getFullYear(), new Date().getMonth() + 1)
  const months = Array.from({ length: count }, (_, i) => addMonths(start, i))
  const accounts = state.accounts || []
  const anchor = s.anchor || { date: dateIn(start, 1), balances: {} }
  const bal = {}
  accounts.forEach((a) => {
    bal[a.id] = Number(anchor.balances?.[a.id] ?? 0)
  })
  const totalOf = () => Object.values(bal).reduce((a, b) => a + b, 0)

  const cycles = months.map((m) => buildCycle(state, m, extraUsage))
  const events = []

  for (const c of cycles) {
    const incDate = c.dates.incomeDue
    if (c.income.net) events.push({ date: incDate, kind: 'income', cycle: c.month, account: 'mainBank', delta: c.income.net, label: '報酬の入金' })
    if (c.partner) events.push({ date: incDate, kind: 'partner', cycle: c.month, account: 'mainBank', delta: -c.partner, label: 'パートナーへの支払い' })
    for (const t of c.transfers) {
      if (t.amount) {
        events.push({
          date: t.date,
          kind: 'transfer',
          cycle: c.month,
          from: t.from,
          to: t.to,
          delta: Number(t.amount),
          label: t.label || '口座間の移動',
        })
      }
    }
    for (const w of c.withdrawals) {
      if (w.amount) {
        events.push({
          date: w.date,
          kind: 'withdraw',
          cycle: c.month,
          account: w.account || 'mainBank',
          delta: -Number(w.amount),
          label: w.label || '現金引き出し',
        })
      }
    }
    if (c.mainCard?.amount) {
      events.push({
        date: c.mainCardDue,
        kind: 'mainCard',
        cycle: c.month,
        account: cardOf(state, 'mainCard')?.accountId || 'subBank',
        delta: -Number(c.mainCard.amount),
        label: 'メインカードの支払い',
      })
    }
    if (c.subCard?.amount) {
      events.push({
        date: c.subCardDue,
        kind: 'subCard',
        cycle: c.month,
        account: cardOf(state, 'subCard')?.accountId || 'mainBank',
        delta: -Number(c.subCard.amount),
        label: 'サブカードの支払い',
      })
    }
    if (c.other) events.push({ date: dateIn(addMonths(c.month, 1), 10), kind: 'other', cycle: c.month, account: 'mainBank', delta: -c.other, label: 'その他の出金' })
  }

  events.sort((a, b) => (a.date === b.date ? EVENT_ORDER[a.kind] - EVENT_ORDER[b.kind] : a.date < b.date ? -1 : 1))

  const timeline = []
  /* サイクル途中で引落口座に足りなかった分（警告にはしない。締め残高で判定する） */
  const shortfalls = []

  const pushTransfer = (date, cycle, from, to, amount, label) => {
    const before = { ...bal }
    bal[from] = (bal[from] || 0) - amount
    bal[to] = (bal[to] || 0) + amount
    timeline.push({ date, kind: 'transfer', cycle, from, to, delta: amount, label, before, balances: { ...bal }, total: totalOf() })
  }

  const applyEvent = (ev) => {
    const before = { ...bal }
    if (ev.kind === 'transfer' && ev.from && ev.to) {
      bal[ev.from] = (bal[ev.from] || 0) - ev.delta
      bal[ev.to] = (bal[ev.to] || 0) + ev.delta
      timeline.push({ ...ev, before, balances: { ...bal }, total: totalOf() })
      return
    }
    if (ev.delta < 0) {
      const need = -ev.delta
      if ((bal[ev.account] || 0) < need) {
        const otherAcc = accounts.find((a) => a.id !== ev.account)
        const shortfall = need - (bal[ev.account] || 0)
        const available = otherAcc ? Math.max(0, bal[otherAcc.id] || 0) : 0
        const move = Math.min(shortfall, available)
        if (move > 0 && otherAcc) {
          pushTransfer(
            prevBusinessDay(ev.date),
            ev.cycle,
            otherAcc.id,
            ev.account,
            move,
            `${otherAcc.name} → ${accountOf(state, ev.account)?.name || ev.account} へ移動`
          )
        }
        if (move < shortfall) shortfalls.push({ date: ev.date, account: ev.account, amount: shortfall - move, cycle: ev.cycle })
      }
    }
    bal[ev.account] = (bal[ev.account] || 0) + ev.delta
    timeline.push({ ...ev, before, balances: { ...bal }, total: totalOf() })
  }

  /* 入金があった日、マイナスになった口座を入金口座から同じ日に戻す（振替） */
  const coverNegatives = (date, cycle) => {
    for (const a of accounts) {
      if ((bal[a.id] || 0) >= 0) continue
      const src = accounts
        .filter((x) => x.id !== a.id)
        .sort((x, y) => (bal[y.id] || 0) - (bal[x.id] || 0))[0]
      const avail = src ? Math.max(0, bal[src.id] || 0) : 0
      const move = Math.min(-bal[a.id], avail)
      if (!src || move <= 0) continue
      const before = { ...bal }
      bal[src.id] -= move
      bal[a.id] += move
      timeline.push({
        date,
        kind: 'cover',
        cycle,
        from: src.id,
        to: a.id,
        delta: move,
        label: `${src.name} → ${a.name} へ補填`,
        before,
        balances: { ...bal },
        total: totalOf(),
      })
    }
  }

  for (let i = 0; i < events.length; ) {
    const date = events[i].date
    const sameDate = []
    while (i < events.length && events[i].date === date) sameDate.push(events[i++])
    for (const ev of sameDate) applyEvent(ev)
    const inflow = sameDate.find((ev) => ev.delta > 0)
    if (inflow) coverNegatives(date, inflow.cycle)
  }

  /* 振替は引落の前営業日に置くため、日付順に並べ直す */
  timeline.sort((a, b) => (a.date === b.date ? EVENT_ORDER[a.kind] - EVENT_ORDER[b.kind] : a.date < b.date ? -1 : 1))

  /* 各サイクルの締め残高（最後の支払い後） */
  let prev = Object.values(anchor.balances || {}).reduce((a, b) => a + (Number(b) || 0), 0)
  const issues = []
  for (const c of cycles) {
    c.timeline = timeline.filter((t) => t.cycle === c.month)
    c.opening = prev
    c.openingDate = anchor.date
    const last = [...c.timeline].reverse().find((t) => t.kind !== 'transfer' && t.kind !== 'cover')
    c.closing = last ? last.total : prev
    c.closingBalances = c.timeline.length ? c.timeline[c.timeline.length - 1].balances : { ...(anchor.balances || {}) }
    c.delta = c.closing - c.opening
    prev = c.closing
    c.lastDate = c.timeline.length ? c.timeline[c.timeline.length - 1].date : c.subCardDue
    /* 不足は「サイクルの締め残高が実際にマイナス」のときだけ。途中の一時的なマイナスは出さない */
    const negAcc = accounts
      .filter((a) => (c.closingBalances[a.id] || 0) < 0)
      .sort((x, y) => (c.closingBalances[x.id] || 0) - (c.closingBalances[y.id] || 0))[0]
    c.short = c.closing < 0
      ? [{ date: c.lastDate, cycle: c.month, kind: 'short', account: negAcc ? negAcc.id : null, amount: -c.closing }]
      : []
    c.short.forEach((i) => issues.push(i))
    /* 途中でマイナスになっても、サイクル内の入金で戻った分は参考表示だけにする */
    c.dips = []
    if (c.closing >= 0) {
      for (const a of accounts) {
        const neg = c.timeline.filter((t) => (t.balances[a.id] || 0) < 0)
        if (!neg.length) continue
        const worst = neg.reduce((mn, t) => Math.min(mn, t.balances[a.id] || 0), 0)
        const first = neg[0]
        const back = c.timeline.find((t) => t.date >= first.date && (t.balances[a.id] || 0) >= 0)
        c.dips.push({ account: a.id, date: first.date, amount: Math.abs(worst), recoverDate: back ? back.date : null })
      }
    }
    c.minKeep = Number(s.minKeep) || 0
    c.belowKeep = c.closing < c.minKeep
  }

  const result = {
    months,
    cycles,
    byMonth: Object.fromEntries(cycles.map((c) => [c.month, c])),
    timeline,
    issues,
    shortfalls,
    accounts,
    anchor,
    startTotal: Object.values(anchor.balances || {}).reduce((a, b) => a + (Number(b) || 0), 0),
  }

  /* 先頭より前の「締め済み」サイクル（実績）を並びの前に足す。連鎖には加わらない */
  const pastMonths = Object.keys(state.locked || {})
    .filter((m) => isMonth(m) && m < start && state.locked[m]?.closed)
    .sort()
  if (pastMonths.length) {
    const past = pastMonths.map((m) => buildClosedCycle(state, m))
    result.past = past
    result.months = [...past.map((c) => c.month), ...months]
    result.cycles = [...past, ...cycles]
    result.byMonth = Object.fromEntries(result.cycles.map((c) => [c.month, c]))
  }

  return result
}

/**
 * 締め済みサイクル（locked[m].closed = true）。
 * locked 側に opening（前回の支払い後の残高）を持たせ、その1サイクルだけを
 * 同じ計算で組み立てる。実残高に合わせた着地をそのまま表示できる。
 */
export function buildClosedCycle(state, month) {
  const locked = state.locked?.[month] || {}
  const opening = locked.opening?.balances
    ? locked.opening
    : { date: dateIn(addMonths(month, -1), 1), balances: { ...(state.settings.anchor?.balances || {}) } }
  const scoped = {
    ...state,
    settings: { ...state.settings, startMonth: month, cycleCount: 1, anchor: opening },
    locked: { [month]: { ...locked, closed: false } },
  }
  const c = buildProjection(scoped, 1).cycles[0]
  return { ...c, closed: true, past: true }
}

/** サイクルの注意書き（画面の「確認事項」） */
export function cycleWarnings(state, cycle, proj) {
  const out = []
  if (!cycle) return out
  if (cycle.short?.length) {
    for (const i of cycle.short) {
      out.push({ level: 'warn', text: `支払い後（${md(i.date)}）の2口座合計が ¥${i.amount.toLocaleString('ja-JP')} 不足します` })
    }
  } else if (cycle.dips?.length) {
    /* 日付のズレで一時的にマイナスになるだけの場合は警告にしない（参考として1行だけ） */
    for (const d of cycle.dips) {
      const acc = accountOf(state, d.account)
      out.push({
        level: 'info',
        text: `${md(d.date)}に${acc?.name || d.account}が一時的に ¥${d.amount.toLocaleString('ja-JP')} マイナスになりますが、${d.recoverDate ? md(d.recoverDate) : 'サイクル内'}の入金で戻ります（対応は不要）`,
      })
    }
  }
  if (cycle.belowKeep) {
    out.push({ level: 'warn', text: `支払い後の残高が最低キープ ¥${(cycle.minKeep || 0).toLocaleString('ja-JP')} を下回ります` })
  }
  const unverified = (state.usage || []).filter((u) => statementMonthOfUsage(state, u) === cycle.mainCard?.month && !u.verified).length
  if (unverified) out.push({ level: 'info', text: `未照合の利用が ${unverified} 件あります（カード明細で確認）` })
  if (cycle.mainCard?.status && /未確定|仮|見込み/.test(cycle.mainCard.status)) {
    out.push({ level: 'info', text: `メインカード ${monthShort(cycle.dates.mainCardStatement)}請求は${cycle.mainCard.status} ¥${Number(cycle.mainCard.amount).toLocaleString('ja-JP')} です` })
  }
  if (cycle.income && !cycle.income.locked && !cycle.income.productionReal) {
    out.push({ level: 'info', text: '単発案件はまだ未登録の見込み（¥' + Number(state.settings.oneOffMonthly || 0).toLocaleString('ja-JP') + '）で計算しています' })
  }
  return out
}

/* ------------------------------ 表示補助 ------------------------------ */
export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)
export const diffText = (now, prev) => {
  if (prev == null || now == null) return null
  const d = now - prev
  const p = prev === 0 ? null : Math.round((d / Math.abs(prev)) * 1000) / 10
  return { diff: d, pct: p, up: d > 0 }
}
export const signedYen = (n) => (Number(n) > 0 ? '+' : '') + yen(n)

export const STATUS_LABEL = { 確定: '確定', 未確定: '未確定', 仮: '仮', 予算: '予算', 見込み: '見込み' }
