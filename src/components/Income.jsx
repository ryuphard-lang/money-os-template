import { useState } from 'react'
import { yen } from '../supabase.js'
import { addMonths, md, monthShort, monthLabel } from '../lib/money.js'
import { Detail, MonthNav, Empty } from './ui.jsx'

const emptyForm = (month) => ({ id: null, client: 'クライアントA', month, kind: '制作費', title: '', unitPrice: '', qty: 1, status: '確定', basis: '' })

export default function Income({ state, proj, cycle, onSelectMonth, actions }) {
  const [form, setForm] = useState(() => emptyForm(cycle.month))
  const inc = cycle.income
  const s = state.settings
  const invoices = (state.invoices || []).filter((i) => i.month === cycle.month)
  const others = (state.otherIncomes || []).filter((o) => o.month === cycle.month)

  const submit = (e) => {
    e.preventDefault()
    const price = Number(String(form.unitPrice).replace(/[^\d]/g, ''))
    if (!form.title.trim() || !price) return
    actions.saveInvoice({
      ...form,
      unitPrice: price,
      qty: Number(form.qty) || 1,
      id: form.id || `inv-${Date.now()}`,
    })
    setForm(emptyForm(cycle.month))
  }

  const edit = (inv) => setForm({ ...inv, unitPrice: String(inv.unitPrice) })

  return (
    <div className="view-grid">
      <div className="view-head">
        <div>
          <div className="vh-title">売上・請求</div>
          <div className="vh-sub">固定報酬＋請求明細＋単発の見込み → 消費税・源泉 → 入金見込み</div>
        </div>
        <MonthNav month={cycle.month} onChange={onSelectMonth} />
      </div>

      <section className="card">
        <div className="card-head">
          <span className="card-title">{monthLabel(cycle.month)} の売上と入金見込み</span>
          <span className="card-sub">{md(cycle.dates.incomeDue)} 入金（翌月末）</span>
        </div>
        <div className="big-line">
          <div>
            <div className="big-label">入金見込み（源泉控除後）</div>
            <div className="big-num income">{yen(inc.net)}</div>
            <div className="big-sub">{inc.locked ? inc.note : `請求先：${s.client}`}</div>
          </div>
        </div>
        {inc.locked ? (
          <p className="hint">{monthShort(cycle.month)}分は実績値です。</p>
        ) : (
          <Detail summary="計算の内訳" meta="税・源泉" defaultOpen>
            <div className="lines">
              <Line label="固定報酬" meta="毎月の報酬・税抜" amount={inc.fixed} />
              {invoices
                .filter((i) => i.kind !== '立替')
                .map((i) => (
                  <Line key={i.id} label={`${i.title}`} meta={`${i.client}・${i.kind}・${i.status}`} amount={Number(i.unitPrice) * Number(i.qty || 1)} />
                ))}
              {!inc.productionReal && <Line label="まだ登録されていない単発案件の見込み" meta="請求書には含めません" amount={inc.production} muted />}
              <Line label={`消費税 ${Math.round(s.taxRate * 100)}%`} amount={inc.tax} />
              <Line label={`源泉徴収 ${(s.withholdingRate * 100).toFixed(2)}%（制作費のみ）`} amount={-inc.withholding} />
              {inc.reimb > 0 && <Line label="立替（税・源泉の対象外）" amount={inc.reimb} />}
              {inc.other > 0 && <Line label="その他の入金" amount={inc.other} />}
              <Line label="入金見込み" amount={inc.net} strong />
            </div>
          </Detail>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">請求明細</span>
          <span className="card-sub">{invoices.length} 件</span>
        </div>
        {invoices.length === 0 ? (
          <Empty>この月の請求明細はまだありません（固定報酬と単発の見込みで計算しています）。</Empty>
        ) : (
          <ul className="rows">
            {invoices.map((inv) => (
              <li key={inv.id} className="row">
                <div className="row-main">
                  <div className="row-top">
                    <span className="row-name">{inv.title}</span>
                    <span className="row-amt">{yen(Number(inv.unitPrice) * Number(inv.qty || 1))}</span>
                  </div>
                  <div className="row-sub">
                    <span className="pill xs">{inv.client}</span>
                    <span className="pill xs">{inv.kind}</span>
                    <span className={'pill xs ' + (inv.status === '確定' ? 'good' : '')}>{inv.status}</span>
                    {Number(inv.qty) > 1 && <span className="muted">{yen(inv.unitPrice)} × {inv.qty}</span>}
                    {inv.basis && <span className="muted">{inv.basis}</span>}
                  </div>
                </div>
                <div className="row-actions">
                  <button type="button" className="mini-btn" onClick={() => edit(inv)}>
                    編集
                  </button>
                  <button type="button" className="del" aria-label="削除" onClick={() => actions.deleteInvoice(inv)}>
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">{form.id ? '請求明細を編集' : '請求を追加'}</span>
          <span className="card-sub">明細を追加すると、単発の見込みと置き換わります</span>
        </div>
        <form className="form-grid" onSubmit={submit}>
          <label className="field">
            <span className="field-label">請求先</span>
            <input className="in" value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">請求月</span>
            <input className="in" type="month" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">種類</span>
            <select className="in" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="制作費">制作費（源泉控除の対象）</option>
              <option value="立替">立替（対象外）</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">状態</span>
            <select className="in" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="確定">受注確定</option>
              <option value="見込み">見込み</option>
            </select>
          </label>
          <label className="field wide">
            <span className="field-label">内容</span>
            <input className="in" placeholder="例：動画制作"
 value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">単価（円・税抜）</span>
            <input className="in" inputMode="numeric" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">数量</span>
            <input className="in" inputMode="numeric" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
          </label>
          <label className="field wide">
            <span className="field-label">根拠メモ</span>
            <input className="in" placeholder="例：税別30万で確定"
 value={form.basis} onChange={(e) => setForm({ ...form, basis: e.target.value })} />
          </label>
          <div className="form-actions">
            {form.id && (
              <button type="button" className="btn ghost" onClick={() => setForm(emptyForm(cycle.month))}>
                キャンセル
              </button>
            )}
            <button className="btn primary" type="submit">
              {form.id ? '更新' : '＋ 請求を追加'}
            </button>
          </div>
        </form>
        <p className="hint">
          翌月末入金：{monthLabel(cycle.month)}の売上 → {monthLabel(addMonths(cycle.month, 1))}末日。
          消費税 {(s.taxRate * 100).toFixed(0)}%、源泉 {(s.withholdingRate * 100).toFixed(2)}%（制作費のみ）、パートナーへは税抜報酬・制作費の{(s.partnerRate * 100).toFixed(0)}%＋消費税。
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">その他の入金</span>
          <span className="card-sub">{others.length} 件</span>
        </div>
        {others.map((o) => (
          <div key={o.id} className="line">
            <div className="line-main">
              <div className="line-name">{o.name}</div>
              <div className="line-meta">{monthLabel(o.month)}</div>
            </div>
            <div className="row-amt">{yen(o.amount)}</div>
            <button type="button" className="del" aria-label="削除" onClick={() => actions.deleteOtherIncome(o)}>
              ×
            </button>
          </div>
        ))}
        <OtherForm month={cycle.month} onAdd={actions.addOtherIncome} />
      </section>

      <section className="card">
        <div className="card-head">
          <span className="card-title">月ごとの入金予定</span>
          <span className="card-sub">{proj.cycles.length}サイクル</span>
        </div>
        <div className="scroll-x">
          <table className="cmp small">
            <thead>
              <tr>
                <th className="cmp-h">使用月</th>
                {proj.cycles.map((c) => (
                  <th key={c.month} className={c.month === cycle.month ? 'on' : ''}>
                    {monthShort(c.month)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>入金</th>
                {proj.cycles.map((c) => (
                  <td key={c.month} className={'num income' + (c.month === cycle.month ? ' on' : '')}>
                    {yen(c.income.net)}
                  </td>
                ))}
              </tr>
              <tr>
                <th>入金日</th>
                {proj.cycles.map((c) => (
                  <td key={c.month} className={c.month === cycle.month ? 'on' : ''}>
                    {md(c.dates.incomeDue)}
                  </td>
                ))}
              </tr>
              <tr>
                <th>パートナーへ</th>
                {proj.cycles.map((c) => (
                  <td key={c.month} className={'num minus' + (c.month === cycle.month ? ' on' : '')}>
                    −{yen(c.partner)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function OtherForm({ month, onAdd }) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const submit = (e) => {
    e.preventDefault()
    const n = Number(String(amount).replace(/[^\d]/g, ''))
    if (!name.trim() || !n) return
    onAdd({ name: name.trim(), amount: n, month })
    setName('')
    setAmount('')
  }
  return (
    <form className="add-form" onSubmit={submit}>
      <input className="in" placeholder="名称（例：立替精算）" value={name} onChange={(e) => setName(e.target.value)} aria-label="名称" />
      <input className="in" inputMode="numeric" placeholder="金額" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="金額" />
      <button className="btn" type="submit">
        ＋ 追加
      </button>
    </form>
  )
}

function Line({ label, meta, amount, strong, muted }) {
  const n = Number(amount) || 0
  return (
    <div className={'line' + (strong ? ' strong' : '')}>
      <div className="line-main">
        <div className="line-name">{label}</div>
        {meta && <div className="line-meta">{meta}</div>}
      </div>
      <div className={'row-amt' + (n < 0 ? ' minus' : '') + (muted ? ' muted' : '')}>
        {n < 0 ? '−' : ''}
        {yen(Math.abs(n))}
      </div>
    </div>
  )
}
