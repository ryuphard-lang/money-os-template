import { useMemo, useState } from 'react'
import { yen, today } from '../supabase.js'
import { addMonths, billingOf, cardOf, buildProjection, statementFor, statementBreakdown, monthLabel, md, cycleDates, monthShort } from '../lib/money.js'
import { confirmAction } from '../lib/confirm.js'
import { Modal, Seg } from './ui.jsx'

export default function UsageForm({ state, proj, dbUsage, record, preset, onClose, onSave, onDelete }) {
  const cards = state.cards.filter((c) => c.kind !== 'cash')
  const start = record || preset || {}
  const [method, setMethod] = useState(record?.cardId === 'cash' ? 'cash' : 'card')
  const [amount, setAmount] = useState(record ? String(record.amount) : '')
  const [title, setTitle] = useState(record?.title || '')
  const [date, setDate] = useState(record?.date || start.date || today())
  const [cardId, setCardId] = useState(start.cardId && start.cardId !== 'cash' ? start.cardId : 'subCard')
  const [payMethod, setPayMethod] = useState(record?.payMethod || '一括')
  const [firstMonth, setFirstMonth] = useState(record?.statement || '')
  const [verified, setVerified] = useState(Boolean(record?.verified))
  const [note, setNote] = useState(record?.note || '')
  const [touchedMonth, setTouchedMonth] = useState(Boolean(record?.statement))

  const card = cardOf(state, cardId)
  const billed = useMemo(() => (card ? billingOf(card, date) : null), [card, date])
  const autoMonth = billed?.statement || ''
  const statement = touchedMonth && firstMonth ? firstMonth : autoMonth

  const num = Number(String(amount).replace(/[^\d-]/g, '')) || 0

  /* プレビュー：この1件を入れた状態で計算し直す */
  const preview = useMemo(() => {
    if (!num) return null
    if (method === 'cash') return { cash: true }
    if (!statement) return null
    const draft = {
      id: record?.id || '__draft',
      cardId,
      date,
      amount: num,
      title: title || '利用',
      verified,
      payMethod,
      statement,
      note,
      included: true,
    }
    const tmp = { ...state, usage: [...(state.usage || []).filter((u) => u.id !== draft.id), draft] }
    const p2 = buildProjection(tmp, state.settings.cycleCount || 5, dbUsage || [])
    const usageMonth = Number(card?.closeDay) >= 31 ? statement : addMonths(statement, -1)
    const after = p2.byMonth[usageMonth]
    const before = proj.byMonth[usageMonth]
    const stAfter = statementFor(tmp, cardId, statement, dbUsage || [])
    const stBefore = statementFor(state, cardId, statement, dbUsage || [])
    return {
      usageMonth,
      due: billed?.due,
      account: state.accounts.find((a) => a.id === card?.accountId),
      closingBefore: before?.closing,
      closingAfter: after?.closing,
      restBefore: stBefore ? statementBreakdown(state, stBefore, dbUsage || []).rest : null,
      restAfter: stAfter ? statementBreakdown(tmp, stAfter, dbUsage || []).rest : null,
      official: stBefore && !stBefore.estimated ? stBefore.status : null,
      cycleDates: cycleDates(usageMonth, state),
    }
  }, [num, method, statement, cardId, date, title, verified, payMethod, note, state, proj, dbUsage, card, billed, record])

  const submit = (e) => {
    e.preventDefault()
    if (!num || !title.trim()) return
    const payload = {
      id: record?.id || `u-${Date.now()}`,
      cardId: method === 'cash' ? 'cash' : cardId,
      date,
      amount: num,
      title: title.trim(),
      payMethod,
      statement: method === 'cash' ? null : statement || null,
      verified,
      note: note.trim(),
      included: true,
      state: method === 'cash' ? '現金' : undefined,
    }
    onSave(payload)
    onClose()
  }

  const closeHint = card ? (Number(card.closeDay) >= 31 ? '月末締め → 翌月27日引き落とし' : `${card.closeDay}日締め → 翌月4日引き落とし`) : ''

  return (
    <Modal
      title={record ? '利用を編集' : '利用を記録'}
      subtitle={closeHint}
      onClose={onClose}
      footer={
        <div className="sheet-actions">
          {record && (
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                if (await confirmAction(`「${record.title} ${yen(record.amount)}」を削除しますか？`)) {
                  onDelete(record)
                  onClose()
                }
              }}
            >
              記録を削除
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onClose}>
            キャンセル
          </button>
          <button type="submit" form="usage-form" className="btn primary" disabled={!num || !title.trim()}>
            {record ? '保存して反映' : '記録して反映'}
          </button>
        </div>
      }
    >
      <form id="usage-form" onSubmit={submit} className="usage-form">
        <Seg
          items={[
            { value: 'card', label: 'カードで支払う' },
            { value: 'cash', label: '現金で支払う' },
          ]}
          value={method}
          onChange={setMethod}
          label="支払い方法"
        />

        <label className="field">
          <span className="field-label">利用金額（円）</span>
          <div className="amount-row">
            <span className="yen-mark">¥</span>
            <input
              className="in amount-in"
              inputMode="numeric"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus={!record}
            />
          </div>
          <span className="field-hint">返品・取消はマイナスで記録</span>
        </label>

        <div className="form-grid two">
          <label className="field">
            <span className="field-label">何に使った？</span>
            <input className="in" placeholder="お店、サービス、購入したもの" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">使った日</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        {method === 'card' && (
          <>
            <div className="field">
              <span className="field-label">使ったカード</span>
              <div className="card-pick">
                {cards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={'pick' + (cardId === c.id ? ' on' : '')}
                    aria-pressed={cardId === c.id}
                    onClick={() => {
                      setCardId(c.id)
                      setTouchedMonth(false)
                    }}
                  >
                    <span className={'cb-card tiny ' + (c.tone || '')}>{c.short}</span>
                    <span className="pick-name">{c.name}</span>
                    <span className="pick-sub">
                      {state.accounts.find((a) => a.id === c.accountId)?.name} から引き落とし
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid two">
              <label className="field">
                <span className="field-label">支払い方</span>
                <select className="in" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="一括">一括で払う</option>
                  <option value="あとから分割">あとから分割</option>
                  <option value="分割払い">分割払いで購入・変更済み</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">最初に支払う月</span>
                <input
                  className="in"
                  type="month"
                  value={statement}
                  onChange={(e) => {
                    setFirstMonth(e.target.value)
                    setTouchedMonth(true)
                  }}
                />
                <span className="field-hint">締め日から自動入力。明細に合わせて直せます</span>
              </label>
            </div>

            {payMethod !== '一括' && <p className="hint">分割は「分割・終了予定」で登録すると、毎月の請求に反映されます。</p>}

            <label className="check-line">
              <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
              <span>カード明細でこの支払月を確認した</span>
            </label>

            <label className="field">
              <span className="field-label">メモ（任意）</span>
              <input className="in" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：確認会の交通費" />
            </label>
          </>
        )}

        {/* プレビュー */}
        <div className="preview">
          <div className="preview-title">支払いと残高への反映</div>
          {method === 'cash' ? (
            <p className="preview-sub">現金の記録です。口座残高とカード請求には影響しません（財布の記録として残ります）。</p>
          ) : !preview || preview.cash ? (
            <p className="preview-sub">金額とカードを入れると、支払月・引落口座・サイクル後の残高をここに出します。</p>
          ) : (
            <>
              <div className="pv-grid">
                <div>
                  <div className="pv-k">支払月</div>
                  <div className="pv-v">
                    {monthLabel(statement)} ・ {preview.account?.name}
                  </div>
                </div>
                <div>
                  <div className="pv-k">引落予定日</div>
                  <div className="pv-v">{md(preview.due)}</div>
                </div>
                <div>
                  <div className="pv-k">支払いサイクル</div>
                  <div className="pv-v">{monthShort(preview.usageMonth)}使用分</div>
                </div>
                <div>
                  <div className="pv-k">サイクル後の2口座残高</div>
                  <div className="pv-v strong">{preview.closingAfter != null ? yen(preview.closingAfter) : '—'}</div>
                </div>
              </div>
              <p className="preview-note">
                利用日 {date ? date.replace(/-/g, '/') : '—'} ・ 支払月 {monthLabel(statement)}
                {preview.official
                  ? `／${preview.official}の請求額を優先しているため、サイクル後の残高は変わりません`
                  : preview.closingBefore != null && preview.closingAfter != null && preview.closingBefore !== preview.closingAfter
                  ? `／サイクル後の残高 ${yen(preview.closingBefore)} → ${yen(preview.closingAfter)}`
                  : ''}
                {preview.restBefore != null && preview.restAfter != null && preview.restBefore !== preview.restAfter
                  ? `／通常利用枠 ${yen(preview.restBefore)} → ${yen(preview.restAfter)}`
                  : ''}
              </p>
              <p className="preview-note muted">{closeHint}。{md(preview.cycleDates?.mainCardDue)}のメインカード・{md(preview.cycleDates?.subCardDue)}のサブカードで締めます。</p>
            </>
          )}
        </div>
      </form>
    </Modal>
  )
}
