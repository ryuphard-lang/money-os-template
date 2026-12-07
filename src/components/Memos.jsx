import { useState } from 'react'

function CheckItem({ m, busy, onToggle }) {
  return (
    <li>
      <label className={'check' + (m.done ? ' done' : '')}>
        <input type="checkbox" checked={m.done} disabled={busy} onChange={() => onToggle(m)} />
        <span>
          <b>{m.title}</b>
          {m.sub && <em>{m.sub}</em>}
        </span>
      </label>
    </li>
  )
}

export default function Memos({ memos, busy, onToggle, onAdd }) {
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('memo')

  const checks = memos.filter((m) => m.kind === 'check')
  const notes = memos.filter((m) => m.kind !== 'check')

  const submit = (e) => {
    e.preventDefault()
    if (!title.trim()) return
    onAdd({ title: title.trim(), kind, sub: null })
    setTitle('')
  }

  return (
    <div className="view-grid memos-grid">
      <div className="card">
        <div className="card-head">
          <span className="card-title">今週の要確認</span>
          <span className="card-sub">{checks.filter((m) => !m.done).length} 件 未処理</span>
        </div>
        <ul className="checks">
          {checks.length === 0 && <li className="empty">ありません。</li>}
          {checks.map((m) => (
            <CheckItem key={m.id} m={m} busy={busy} onToggle={onToggle} />
          ))}
        </ul>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="card-title">メモ</span>
          <span className="card-sub">{notes.length} 件</span>
        </div>
        <ul className="checks">
          {notes.length === 0 && <li className="empty">ありません。</li>}
          {notes.map((m) => (
            <CheckItem key={m.id} m={m} busy={busy} onToggle={onToggle} />
          ))}
        </ul>

        <form className="add-form" onSubmit={submit}>
          <input
            className="in in-service"
            placeholder="メモを追加"
            aria-label="メモ"
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select className="in in-sel" value={kind} aria-label="種類" onChange={(e) => setKind(e.target.value)}>
            <option value="memo">メモ</option>
            <option value="check">要確認</option>
          </select>
          <button className="btn primary" type="submit" disabled={busy}>＋ 追加</button>
        </form>
      </div>
    </div>
  )
}
