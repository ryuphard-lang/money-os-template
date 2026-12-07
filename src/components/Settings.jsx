import { useRef, useState } from 'react'
import { yen } from '../supabase.js'
import { monthLabel, addMonths } from '../lib/money.js'
import { Modal } from './ui.jsx'
import { exportJson, parseBackup } from '../lib/store.js'

export default function Settings({ state, onClose, onSave, onImport, lastSaved }) {
  const [form, setForm] = useState(() => ({
    ...state.settings,
    anchor: { ...state.settings.anchor, balances: { ...state.settings.anchor.balances } },
  }))
  const [cards, setCards] = useState(() => state.cards.map((c) => ({ ...c })))
  const [importError, setImportError] = useState(null)
  const fileRef = useRef(null)

  const setS = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const setRate = (k, v) => setForm((f) => ({ ...f, [k]: Number(String(v).replace(/[^\d.]/g, '')) / 100 }))
  const setBal = (id, v) => setForm((f) => ({ ...f, anchor: { ...f.anchor, balances: { ...f.anchor.balances, [id]: Number(String(v).replace(/[^\d-]/g, '')) || 0 } } }))
  const setNum = (k, v) => setS(k, Number(String(v).replace(/[^\d-]/g, '')) || 0)
  const setCard = (id, k, v) => setCards((list) => list.map((c) => (c.id === id ? { ...c, [k]: v } : c)))

  const save = () => {
    onSave({ settings: form, cards })
    onClose()
  }

  const doImport = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const next = parseBackup(text)
      setImportError(null)
      onImport(next)
      onClose()
    } catch (err) {
      setImportError(err.message || '読み込めませんでした')
    }
  }

  const settings = state.settings
  const months = Array.from({ length: 8 }, (_, i) => addMonths(settings.startMonth, i - 2))

  return (
    <Modal
      title="設定とデータ"
      subtitle="お金予測の前提は、すべてここ"
      onClose={onClose}
      wide
      footer={
        <div className="sheet-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            閉じる
          </button>
          <button type="button" className="btn primary" onClick={save}>
            保存
          </button>
        </div>
      }
    >
      <div className="settings">
        <section>
          <h3>収入のルール</h3>
          <div className="form-grid two">
            <label className="field">
              <span className="field-label">固定報酬（月・税抜）</span>
              <input className="in" inputMode="numeric" value={form.fixedMonthly} onChange={(e) => setNum('fixedMonthly', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">単発案件の見込み（税抜）</span>
              <input className="in" inputMode="numeric" value={form.oneOffMonthly} onChange={(e) => setNum('oneOffMonthly', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">請求先</span>
              <input className="in" value={form.client} onChange={(e) => setS('client', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">消費税（%）</span>
              <input className="in" inputMode="decimal" value={Math.round(form.taxRate * 1000) / 10} onChange={(e) => setRate('taxRate', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">源泉徴収（%・制作費のみ）</span>
              <input className="in" inputMode="decimal" value={Math.round(form.withholdingRate * 10000) / 100} onChange={(e) => setRate('withholdingRate', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">パートナーへ（%・税抜＋消費税）</span>
              <input className="in" inputMode="decimal" value={Math.round(form.partnerRate * 1000) / 10} onChange={(e) => setRate('partnerRate', e.target.value)} />
            </label>
          </div>
        </section>

        <section>
          <h3>口座残高と基準日</h3>
          <p className="hint">
            基準日の2口座の実残高を入れてください。基準日より後の入出金は、下のサイクルで自動で足し引きされます（今日の残高を入れるなら、基準日までに終わった12/5の引出なども含めてください）。
          </p>
          <div className="form-grid two">
            <label className="field">
              <span className="field-label">基準日（前回の支払い後）</span>
              <input className="in" type="date" value={form.anchor.date} onChange={(e) => setForm((f) => ({ ...f, anchor: { ...f.anchor, date: e.target.value } }))} />
            </label>
            {state.accounts.map((a) => (
              <label className="field" key={a.id}>
                <span className="field-label">{a.name} の残高</span>
                <input className="in" inputMode="numeric" value={form.anchor.balances[a.id] ?? 0} onChange={(e) => setBal(a.id, e.target.value)} />
              </label>
            ))}
            <label className="field">
              <span className="field-label">最低キープ残高</span>
              <input className="in" inputMode="numeric" value={form.minKeep} onChange={(e) => setNum('minKeep', e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">現金（財布）の月あたり利用</span>
              <input className="in" inputMode="numeric" value={form.cashPlan} onChange={(e) => setNum('cashPlan', e.target.value)} />
              <span className="field-hint">「自分の利用分」に表示（口座残高の連鎖には入れない）</span>
            </label>
          </div>
          <div className="sum-note">
            2口座の合計：<b>{yen((form.anchor.balances.mainBank || 0) + (form.anchor.balances.subBank || 0))}</b>
          </div>
        </section>

        <section>
          <h3>表示する月</h3>
          <div className="form-grid two">
            <label className="field">
              <span className="field-label">見通しの開始月（先頭のサイクル）</span>
              <select className="in" value={form.startMonth} onChange={(e) => setS('startMonth', e.target.value)}>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">いま見ている使用月</span>
              <select className="in" value={form.usageMonth} onChange={(e) => setS('usageMonth', e.target.value)}>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">見通すサイクル数</span>
              <input className="in" inputMode="numeric" value={form.cycleCount} onChange={(e) => setNum('cycleCount', e.target.value)} />
            </label>
          </div>
        </section>

        <section>
          <h3>カードの締め日・予算</h3>
          {cards
            .filter((c) => c.kind !== 'cash')
            .map((c) => (
              <div key={c.id} className="card-block">
                <div className="cb-head">
                  <span className={'cb-card ' + (c.tone || '')}>{c.name}</span>
                  <span className="cb-meta">
                    {Number(c.closeDay) >= 31 ? '末日' : `${c.closeDay}日`}締め → 翌月{c.payDay}日
                  </span>
                </div>
                <div className="form-grid four">
                  <label className="field">
                    <span className="field-label">締め日</span>
                    <input className="in" inputMode="numeric" value={c.closeDay} onChange={(e) => setCard(c.id, 'closeDay', Number(e.target.value) || 31)} />
                  </label>
                  <label className="field">
                    <span className="field-label">支払日</span>
                    <input className="in" inputMode="numeric" value={c.payDay} onChange={(e) => setCard(c.id, 'payDay', Number(e.target.value) || 4)} />
                  </label>
                  <label className="field">
                    <span className="field-label">引落口座</span>
                    <select className="in" value={c.accountId} onChange={(e) => setCard(c.id, 'accountId', e.target.value)}>
                      {state.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">月の予算（0で積み上げ）</span>
                    <input
                      className="in"
                      inputMode="numeric"
                      value={c.budgetMonthly || 0}
                      onChange={(e) => setCard(c.id, 'budgetMonthly', Number(String(e.target.value).replace(/[^\d]/g, '')) || 0)}
                    />
                  </label>
                </div>
              </div>
            ))}
        </section>

        <section>
          <h3>保存とバックアップ</h3>
          <div className="sum-note">最終保存：{new Date(lastSaved || state.updatedAt).toLocaleString('ja-JP')}　／　アプリ版 v2（お金管理）</div>
          <div className="hero-actions tight">
            <button type="button" className="btn ghost" onClick={() => exportJson(state)}>
              バックアップを書き出す（JSON）
            </button>
            <button type="button" className="btn ghost" onClick={() => fileRef.current?.click()}>
              バックアップを読み込む（全置換）
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" onChange={doImport} hidden />
          </div>
          {importError && <p className="warn-text">{importError}</p>}
          <p className="hint">
            データは Supabase の memos テーブル（__money_state_v1）に保存しています。メール同期で入った transactions は別に残ります。
          </p>
        </section>
      </div>
    </Modal>
  )
}
