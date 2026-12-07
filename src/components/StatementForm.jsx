import { useState } from 'react'
import { yen } from '../supabase.js'
import { monthLabel, md, statementFor, cardOf } from '../lib/money.js'
import { confirmAction } from '../lib/confirm.js'
import { Modal } from './ui.jsx'

export default function StatementForm({ state, cardId, month, onClose, onSave, onDelete }) {
  const card = cardOf(state, cardId)
  const current = state.statements.find((s) => s.cardId === cardId && s.month === month)
  const est = statementFor(state, cardId, month, [])
  const [amount, setAmount] = useState(String(current?.amount ?? est?.amount ?? ''))
  const [status, setStatus] = useState(current?.status || '未確定')
  const [note, setNote] = useState(current?.note || '')

  const submit = (e) => {
    e.preventDefault()
    const n = Number(String(amount).replace(/[^\d]/g, ''))
    if (!n) return
    onSave({ cardId, month, amount: n, status, note: note.trim(), id: current?.id || `st-${cardId}-${month}` , authoritative: status === '確定' || status === '実測' })
    onClose()
  }

  return (
    <Modal
      title={`${card?.name || cardId} ${monthLabel(month)}請求`}
      subtitle={`引き落とし ${md(est ? `${monthLabel(month)}` : '')}${card?.payDay ? `翌月${card.payDay}日` : ''}`}
      onClose={onClose}
      footer={
        <div className="sheet-actions">
          {current && (
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                if (await confirmAction('この請求の登録を削除しますか？')) {
                  onDelete(current)
                  onClose()
                }
              }}
            >
              削除
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onClose}>
            キャンセル
          </button>
          <button type="submit" form="stmt-form" className="btn primary">
            保存
          </button>
        </div>
      }
    >
      <form id="stmt-form" className="form-grid two" onSubmit={submit}>
        <label className="field">
          <span className="field-label">請求額（円）</span>
          <input className="in" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span className="field-label">状態</span>
          <select className="in" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="確定">確定（サイトで確認）</option>
            <option value="実測">実測</option>
            <option value="未確定">未確定</option>
            <option value="仮">仮</option>
            <option value="予算">予算</option>
          </select>
        </label>
        <label className="field wide">
          <span className="field-label">根拠メモ</span>
          <input className="in" value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：カード会社サイトの請求額（メモ）" />
        </label>
        <p className="hint wide">
          確定・実測にすると、その月は内訳の積み上げより請求額を優先します（二重計上しません）。
        </p>
      </form>
    </Modal>
  )
}
