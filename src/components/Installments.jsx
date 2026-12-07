import { useState } from 'react'
import { yen } from '../supabase.js'
import { addMonths, installmentsFor, installmentAmount, monthShort, monthLabel, parseMonth, dateIn } from '../lib/money.js'
import { Empty } from './ui.jsx'

export default function Installments({ state, proj, actions }) {
  const months = Array.from({ length: 12 }, (_, i) => addMonths(state.settings.startMonth, i))
  const current = state.settings.usageMonth || state.settings.startMonth
  const cards = state.cards.filter((c) => c.kind !== 'cash')
  const insts = state.installments || []
  const monthlyTotal = (m) => insts.reduce((a, i) => a + installmentAmount(i, m), 0)

  return (
    <div className="view-grid">
      <div className="view-head">
        <div>
          <div className="vh-title">分割・終了予定</div>
          <div className="vh-sub">カードごとの分割と、終わる月。{insts.length}件</div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <span className="card-title">月々の分割合計</span>
          <span className="card-sub">購入総額は足さず、毎月の分割額だけを積みます</span>
        </div>
        <div className="cy-strip">
          {months.slice(0, 6).map((m) => (
            <div key={m} className="cy-item static">
              <span className="cy-m">{monthShort(m)}</span>
              <span className="cy-v">{yen(monthlyTotal(m))}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">分割の一覧</span>
          <span className="card-sub">{state.settings.startMonth} 〜 {months[months.length - 1]}</span>
        </div>
        {insts.length === 0 ? (
          <Empty>分割はまだ登録されていません。</Empty>
        ) : (
          <div className="scroll-x">
            <table className="gantt">
              <thead>
                <tr>
                  <th className="g-name">内容</th>
                  {months.map((m) => (
                    <th key={m}>{parseMonth(m).m}</th>
                  ))}
                  <th className="g-sum">月額</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {insts.map((inst) => {
                  const card = state.cards.find((c) => c.id === inst.cardId)
                  return (
                    <tr key={inst.id}>
                      <th className="g-name">
                        <span className={'cb-card tiny ' + (card?.tone || '')}>{card?.short}</span>
                        <span className="g-title">{inst.name}</span>
                        {inst.count ? <span className="g-sub">{inst.count}回</span> : null}
                      </th>
                      {months.map((m) => {
                        const v = installmentAmount(inst, m)
                        return (
                          <td key={m} className={'g-cell' + (v ? ' on' : '')} title={v ? yen(v) : ''}>
                            {v ? <i /> : null}
                          </td>
                        )
                      })}
                      <td className="g-sum">{yen(installmentAmount(inst, current))}</td>
                      <td>
                        <button type="button" className="del" aria-label={`${inst.name} を削除`} onClick={() => actions.deleteInstallment(inst)}>
                          ×
                        </button>
                      </td>
                    </tr>
                  )
                })}
                <tr className="gantt-total">
                  <th className="g-name">合計</th>
                  {months.map((m) => (
                    <td key={m} className="g-cell total">
                      {monthlyTotal(m) ? <span>{Math.round(monthlyTotal(m) / 1000)}k</span> : ''}
                    </td>
                  ))}
                  <td className="g-sum">{yen(monthlyTotal(current))}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">分割を登録</span>
          <span className="card-sub">終了月を過ぎた予定は自動で外れます</span>
        </div>
        <InstallmentForm cards={cards} onAdd={actions.addInstallment} firstMonth={current} />
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">カード別の今月分</span>
        </div>
        {cards.map((card) => {
          const list = installmentsFor(state, card.id, current)
          return (
            <div key={card.id} className="line">
              <div className="line-main">
                <div className="line-name">{card.name}</div>
                <div className="line-meta">
                  {monthLabel(current)}請求・{list.length}件
                </div>
              </div>
              <div className="row-amt">{yen(list.reduce((a, i) => a + i.amount, 0))}</div>
            </div>
          )
        })}
      </section>
    </div>
  )
}

function InstallmentForm({ cards, onAdd, firstMonth }) {
  const [form, setForm] = useState({ cardId: cards[0]?.id || 'mainCard', name: '', total: '', count: '', firstMonth: firstMonth || '', lastMonth: '' })
  const monthly = Number(form.total) && Number(form.count) ? Math.round(Number(form.total) / Number(form.count)) : 0
  const submit = (e) => {
    e.preventDefault()
    const total = Number(String(form.total).replace(/[^\d]/g, ''))
    const count = Number(String(form.count).replace(/[^\d]/g, ''))
    if (!form.name.trim() || !total || !count) return
    onAdd({
      cardId: form.cardId,
      name: form.name.trim(),
      total,
      count,
      monthly: Math.round(total / count),
      firstMonth: form.firstMonth,
      lastMonth: form.lastMonth || null,
    })
    setForm({ ...form, name: '', total: '', count: '', lastMonth: '' })
  }
  return (
    <form className="add-form wrap3" onSubmit={submit}>
      <select className="in" value={form.cardId} onChange={(e) => setForm({ ...form, cardId: e.target.value })} aria-label="カード">
        {cards.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <input className="in" placeholder="内容（例：MacBook）" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="内容" />
      <input className="in" inputMode="numeric" placeholder="購入総額" value={form.total} onChange={(e) => setForm({ ...form, total: e.target.value })} aria-label="購入総額" />
      <input className="in" inputMode="numeric" placeholder="回数" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} aria-label="回数" />
      <input className="in" type="month" value={form.firstMonth} onChange={(e) => setForm({ ...form, firstMonth: e.target.value })} aria-label="初回支払月" />
      <input className="in" type="month" value={form.lastMonth} onChange={(e) => setForm({ ...form, lastMonth: e.target.value })} aria-label="終了月（任意）" />
      <button className="btn primary" type="submit" disabled={!monthly}>
        ＋ 登録{monthly ? `（月 ${yen(monthly)}）` : ''}
      </button>
    </form>
  )
}
