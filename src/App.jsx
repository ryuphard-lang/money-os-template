import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, hasConfig, isMiniApp, yen, today } from './supabase.js'
import { buildProjection, monthShort, md } from './lib/money.js'
import {
  loadState,
  saveState,
  loadDbTransactions,
  deleteDbTransaction,
  isInternalMemo,
  fetchNewerState,
  loadMemoList,
  addMemoRecord,
  toggleMemoRecord,
} from './lib/store.js'
import { setConfirmHandler } from './lib/confirm.js'
import { Modal } from './components/ui.jsx'
import { CARD_TEXT_TO_ID } from './lib/seed.js'
import Summary from './components/Summary.jsx'
import Monthly from './components/Monthly.jsx'
import Cards from './components/Cards.jsx'
import Installments from './components/Installments.jsx'
import Income from './components/Income.jsx'
import UsageForm from './components/UsageForm.jsx'
import Settings from './components/Settings.jsx'
import StatementForm from './components/StatementForm.jsx'
import Memos from './components/Memos.jsx'

/* 明細の説明から、外部ツールの内部参照（vault card 等）を取り除く */
const cleanNote = (s) =>
  String(s || '')
    .replace(/vault card:\s*\S+/gi, '')
    .replace(/\s*\/\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

const WALLET_VIEWS = [
  { key: 'summary', label: 'サマリー', short: 'サマリー', icon: 'wallet' },
  { key: 'monthly', label: '月別の収支', short: '月別', icon: 'chart' },
  { key: 'cards', label: 'カード明細', short: 'カード', icon: 'card' },
  { key: 'installments', label: '分割・終了予定', short: '分割', icon: 'split' },
  { key: 'income', label: '売上・請求', short: '売上', icon: 'yen' },
]

const TABS = [
  { key: 'wallet', label: 'ウォレット', short: 'ウォレット', icon: 'wallet' },
  { key: 'memos', label: 'メモ・確認', short: 'メモ', icon: 'memo' },
]

/* ブランド（ガラスのマーク + 名前 + 状況） */
function Brand({ sub }) {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6.8 5l5.2 6.9 5.2-6.9" />
          <path d="M12 11.9v7.4" />
          <path d="M7.6 13.9h8.8M7.6 16.7h8.8" />
        </svg>
      </span>
      <span className="brand-text">
        <span className="brand-name">Money OS</span>
        <span className="brand-sub">{sub}</span>
      </span>
    </div>
  )
}

function Icon({ name, size = 22 }) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }
  if (name === 'wallet')
    return (
      <svg {...p}>
        <path d="M3.5 8.5A2.5 2.5 0 0 1 6 6h11.5a2.5 2.5 0 0 1 2.5 2.5v8A2.5 2.5 0 0 1 17.5 19H6a2.5 2.5 0 0 1-2.5-2.5z" />
        <path d="M3.5 9.5h13.2a1.8 1.8 0 0 1 0 3.6H3.5" />
        <circle cx="16.6" cy="11.3" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    )
  if (name === 'chart')
    return (
      <svg {...p}>
        <path d="M4 19.5h16" />
        <path d="M7.5 16V11M12 16V6.5M16.5 16v-7" />
      </svg>
    )
  if (name === 'card')
    return (
      <svg {...p}>
        <rect x="2.8" y="6" width="18.4" height="12.5" rx="2.6" />
        <path d="M2.8 10.5h18.4" />
        <path d="M6.4 14.8h3.2" />
      </svg>
    )
  if (name === 'split')
    return (
      <svg {...p}>
        <path d="M4 7h5M4 12h11M4 17h7" />
        <path d="M15 7h5" />
      </svg>
    )
  if (name === 'yen')
    return (
      <svg {...p}>
        <path d="M7 4.5l5 7 5-7" />
        <path d="M12 11.5V20" />
        <path d="M7.5 14h9M7.5 17h9" />
      </svg>
    )
  return (
    <svg {...p}>
      <path d="M6 3.8h8.6L19 8.2V20a1.2 1.2 0 0 1-1.2 1.2H6A1.2 1.2 0 0 1 4.8 20V5A1.2 1.2 0 0 1 6 3.8z" />
      <path d="M14.2 3.9v4.3H18.8" />
      <path d="M8 12.6h7.4M8 16.2h5" />
    </svg>
  )
}

export default function App() {
  const [state, setState] = useState(null)
  const stateRef = useRef(null)
  const [dbTxns, setDbTxns] = useState([])
  const [memos, setMemos] = useState([])
  const [tab, setTab] = useState(() => sessionStorage.getItem('tab') || 'wallet')
  const [view, setView] = useState(() => sessionStorage.getItem('wview') || 'summary')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [live, setLive] = useState(false)
  const [saving, setSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState(null)
  /* 既定は「夜のガラス」。トグルで昼のガラス（ライト）に切り替える */
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark')
  const [usage, setUsage] = useState(null) // {record, preset}
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [stmt, setStmt] = useState(null) // {cardId, month}
  const [confirmReq, setConfirmReq] = useState(null) // ミニアプリ用の確認シート

  const savingRef = useRef(false)

  /* ミニアプリでは confirm() が使えないので、ページ内の確認シートで答える */
  useEffect(() => {
    setConfirmHandler((message) => new Promise((resolve) => setConfirmReq({ message, resolve })))
    return () => setConfirmHandler(null)
  }, [])
  const answerConfirm = (ok) => {
    const req = confirmReq
    setConfirmReq(null)
    if (req) req.resolve(ok)
  }
  const apply = useCallback((fn, opts = {}) => {
    const prev = stateRef.current
    const next = typeof fn === 'function' ? fn(stateRef.current) : fn
    stateRef.current = next
    setState(next)
    setSaving(true)
    savingRef.current = true
    saveState(next, opts).then((r) => {
      savingRef.current = false
      setSaving(false)
      if (r?.ok) {
        setLastSaved(new Date().toISOString())
        return
      }
      if (r?.conflict) {
        /*
         * 別のタブ・端末で先に保存されていた：古いデータで上書きせず、
         * このタブの変更は退避してからサーバーの最新を読み直す。
         */
        try {
          localStorage.setItem(
            'money-os:unsaved-conflict',
            JSON.stringify({ at: new Date().toISOString(), state: next })
          )
        } catch (e) {
          /* 退避できなくても保存はしない */
        }
        const fresh = r.serverState || prev
        stateRef.current = fresh
        setState(fresh)
        setNotice('別のタブか端末で先に保存されていたため、このタブの古いデータは保存しませんでした。最新の内容を読み込みました。')
        return
      }
      setError(r?.error || '保存できませんでした')
    })
  }, [])

  /* タブに戻ってきたとき・通信が戻ったときに、サーバー側が新しければ読み直す */
  useEffect(() => {
    if (!hasConfig && !isMiniApp) return
    let busy = false
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || busy || savingRef.current) return
      busy = true
      try {
        const newer = await fetchNewerState(stateRef.current?.updatedAt)
        if (newer?.state && newer.state.updatedAt !== stateRef.current?.updatedAt) {
          stateRef.current = newer.state
          setState(newer.state)
          setNotice('別のタブか端末で更新された内容を読み込みました。')
        }
        if (isMiniApp) {
          /* ミニアプリはリアルタイム購読ができないので、ここで明細とメモを取り直す */
          const [txns, list] = await Promise.all([loadDbTransactions({ fresh: true }), loadMemoList()])
          setDbTxns(txns)
          if (Array.isArray(list)) setMemos(list.filter((m) => !isInternalMemo(m)))
        }
      } catch (e) {
        /* 読めないときは今の状態を保つ */
      } finally {
        busy = false
      }
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [])

  /* ---------------- load ---------------- */
  const loadMemos = useCallback(async () => {
    if (!hasConfig && !isMiniApp) return
    const list = await loadMemoList()
    if (Array.isArray(list)) setMemos(list.filter((m) => !isInternalMemo(m)))
  }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [{ state: st, warning }, txns] = await Promise.all([loadState(), loadDbTransactions()])
        if (!alive) return
        stateRef.current = st
        setState(st)
        setDbTxns(txns)
        await loadMemos()
        if (isMiniApp) setLive(true)
        if (warning) setNotice(warning)
      } catch (e) {
        setError(e.message)
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [loadMemos])

  /* ---------------- realtime（DBの明細・メモのみ） ---------------- */
  useEffect(() => {
    if (!hasConfig) return
    let timer = null
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(async () => {
        setDbTxns(await loadDbTransactions())
        await loadMemos()
        /* 別の端末・タブで保存された状態を取り込む（保存中は触らない） */
        if (savingRef.current) return
        try {
          const newer = await fetchNewerState(stateRef.current?.updatedAt)
          if (newer?.state && newer.state.updatedAt !== stateRef.current?.updatedAt) {
            stateRef.current = newer.state
            setState(newer.state)
          }
        } catch (e) {
          /* 読めないときは今の状態を保つ */
        }
      }, 400)
    }
    const channel = supabase
      .channel('money-os-money')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'memos' }, schedule)
      .subscribe((status) => setLive(status === 'SUBSCRIBED'))
    return () => {
      clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [loadMemos])

  /* ---------------- theme ---------------- */
  useEffect(() => {
    if (theme) document.documentElement.setAttribute('data-theme', theme)
    else document.documentElement.removeAttribute('data-theme')
  }, [theme])
  const isDark = useMemo(() => {
    if (typeof window === 'undefined') return false
    return theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches)
  }, [theme])
  useEffect(() => {
    const color = isDark ? '#05070d' : '#eef2f8'
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color))
    const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    if (bar) bar.setAttribute('content', isDark ? 'black-translucent' : 'default')
  }, [isDark])
  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark'
    setTheme(next)
    localStorage.setItem('theme', next)
  }

  /* ---------------- DB の明細を画面用に ---------------- */
  const dbUsage = useMemo(
    () =>
      (dbTxns || []).map((t) => ({
        id: t.id,
        fromDb: true,
        cardId: CARD_TEXT_TO_ID[t.card] || 'subCard',
        date: t.occurred_on,
        amount: Number(t.amount_jpy) || 0,
        title: t.service,
        note: cleanNote(t.description || t.raw_amount || ''),
        included: t.included !== false,
        verified: false,
        payMethod: '一括',
      })),
    [dbTxns]
  )

  /* ---------------- projection ---------------- */
  const proj = useMemo(() => {
    if (!state) return null
    const p = buildProjection(state, Number(state.settings.cycleCount) || 5, dbUsage)
    p.extraUsage = dbUsage
    return p
  }, [state, dbUsage])

  const cycle = proj?.byMonth[state?.settings.usageMonth] || proj?.cycles[1] || proj?.cycles[0]

  const selectMonth = (m) => {
    if (!state || !proj?.byMonth[m]) return
    apply((s) => ({ ...s, settings: { ...s.settings, usageMonth: m } }))
  }

  const selectTab = (key) => {
    setTab(key)
    sessionStorage.setItem('tab', key)
    window.scrollTo({ top: 0 })
  }
  const selectView = (key) => {
    setView(key)
    sessionStorage.setItem('wview', key)
    window.scrollTo({ top: 0 })
  }

  /* ---------------- actions ---------------- */
  const actions = {
    openUsage: (preset) => setUsage({ record: null, preset: preset || null }),
    editUsage: (record) => setUsage({ record, preset: null }),
    closeUsage: () => setUsage(null),
    saveUsage: (payload) =>
      apply((s) => {
        const list = s.usage || []
        const exists = list.some((u) => u.id === payload.id)
        return { ...s, usage: exists ? list.map((u) => (u.id === payload.id ? { ...u, ...payload } : u)) : [...list, payload] }
      }),
    deleteUsage: async (u) => {
      if (u.fromDb) {
        const r = await deleteDbTransaction(u.id)
        if (r.ok) setDbTxns((list) => list.filter((t) => t.id !== u.id))
        else setError(r.error)
      } else {
        apply((s) => ({ ...s, usage: (s.usage || []).filter((x) => x.id !== u.id) }))
      }
    },
    saveStatement: (st) =>
      apply((s) => {
        const list = s.statements || []
        const i = list.findIndex((x) => x.cardId === st.cardId && x.month === st.month)
        const merged = { ...(i >= 0 ? list[i] : {}), ...st }
        return { ...s, statements: i >= 0 ? list.map((x, k) => (k === i ? merged : x)) : [...list, merged] }
      }),
    deleteStatement: (st) => apply((s) => ({ ...s, statements: (s.statements || []).filter((x) => x.id !== st.id) })),
    openStatement: (cardId, month) => setStmt({ cardId, month }),
    addFixedCost: (fc) => apply((s) => ({ ...s, fixedCosts: [...(s.fixedCosts || []), { ...fc, id: `fc-${Date.now()}` }] })),
    deleteFixedCost: (fc) => apply((s) => ({ ...s, fixedCosts: (s.fixedCosts || []).filter((x) => x.id !== fc.id) })),
    addInstallment: (inst) => apply((s) => ({ ...s, installments: [...(s.installments || []), { ...inst, id: `inst-${Date.now()}` }] })),
    deleteInstallment: (inst) => apply((s) => ({ ...s, installments: (s.installments || []).filter((x) => x.id !== inst.id) })),
    saveInvoice: (inv) =>
      apply((s) => {
        const list = s.invoices || []
        const exists = list.some((x) => x.id === inv.id)
        return { ...s, invoices: exists ? list.map((x) => (x.id === inv.id ? inv : x)) : [...list, inv] }
      }),
    deleteInvoice: (inv) => apply((s) => ({ ...s, invoices: (s.invoices || []).filter((x) => x.id !== inv.id) })),
    addOtherIncome: (o) => apply((s) => ({ ...s, otherIncomes: [...(s.otherIncomes || []), { ...o, id: `oi-${Date.now()}` }] })),
    deleteOtherIncome: (o) => apply((s) => ({ ...s, otherIncomes: (s.otherIncomes || []).filter((x) => x.id !== o.id) })),
    saveSettings: ({ settings, cards }) => apply((s) => ({ ...s, settings, cards })),
    importState: (next) => apply(next, { force: true }),
  }

  /* メモ（既存テーブル） */
  const addMemo = async (payload) => {
    const r = await addMemoRecord(payload)
    if (r.error) setError(r.error)
    await loadMemos()
  }
  const toggleMemo = async (m) => {
    const r = await toggleMemoRecord(m.id, !m.done)
    if (r.error) setError(r.error)
    await loadMemos()
  }

  /* ---------------- render ---------------- */
  if (loading || !state || !proj) {
    return (
      <div className="wrap">
        <header>
          <Brand sub="読み込み中…" />
        </header>
        <div className="card loading-card">
          <div className="loader" aria-hidden="true" />
          <p className="loading-text">お金のデータを読み込んでいます…</p>
        </div>
      </div>
    )
  }

  const counts = { checks: memos.filter((m) => m.kind === 'check' && !m.done).length }
  const d = cycle?.dates

  return (
    <div className="wrap">
      <header>
        <Brand
          sub={
            cycle
              ? `支払い後 ${yen(cycle.closing)}`
              : 'お金管理'
          }
        />
        <div className="head-actions">
          <span
            className={'live-dot' + (live ? ' on' : '')}
            title={live ? (isMiniApp ? '保存と自動同期' : 'リアルタイム同期中') : '接続待ち'}
            role="img"
            aria-label="接続状態"
          />
          <a className="icon-btn date-btn" href="https://calendar.google.com/calendar/u/0/r/day" target="_blank" rel="noreferrer" aria-label="Googleカレンダーを開く">
            {Number(today().slice(5, 7))}月 {Number(today().slice(8, 10))}
          </a>
          <button type="button" className="icon-btn add-btn" onClick={() => actions.openUsage()} aria-label="利用を記録">
            ＋
          </button>
          <button type="button" className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="設定とデータ">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 11.5 4a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9 2 2 0 1 1 0 4 1.7 1.7 0 0 0-1 .1z" />
            </svg>
          </button>
          <button className="icon-btn" type="button" onClick={toggleTheme} aria-label={isDark ? 'ライトテーマに切り替え' : 'ダークテーマに切り替え'}>
            {isDark ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5L17 7M7 17l-1.5 1.5" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.3 14.2A8.4 8.4 0 0 1 9.8 3.7a8.5 8.5 0 1 0 10.5 10.5z" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {!hasConfig && !isMiniApp && (
        <div className="notice err">Supabase の環境変数（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）が未設定です。</div>
      )}
      {error && (
        <div className="notice err" role="alert">
          {error}
          <button type="button" className="notice-x" onClick={() => setError(null)} aria-label="閉じる">
            ✕
          </button>
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button type="button" className="notice-x" onClick={() => setNotice(null)} aria-label="閉じる">
            ✕
          </button>
        </div>
      )}
      {saving && <div className="saving">保存中…</div>}

      {/* サイクル切替（10月〜3月）のガラスカプセル */}
      {tab === 'wallet' && (
        <nav className="cycle-bar" aria-label="使用月を切り替え">
          {proj.cycles.map((c) => {
            const active = c.month === cycle.month
            const below = c.closing < (state.settings.minKeep || 0)
            const man = Math.round((Math.abs(c.closing) / 10000) * 10) / 10
            return (
              <button
                key={c.month}
                type="button"
                className={'cy-pill' + (active ? ' on' : '') + (below ? ' over' : '')}
                aria-pressed={active}
                onClick={() => selectMonth(c.month)}
              >
                <span className="cp-m">
                  {monthShort(c.month)}
                  {c.closed && <em>実績</em>}
                </span>
                <span className="cp-v">
                  {c.closing < 0 ? '−' : ''}
                  {man.toLocaleString('ja-JP')}万
                </span>
              </button>
            )
          })}
        </nav>
      )}

      {/* PC：上部タブ */}
      <nav className="tabs" aria-label="表示切替">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={'tab' + (tab === t.key ? ' active' : '')}
            aria-current={tab === t.key ? 'page' : undefined}
            onClick={() => selectTab(t.key)}
          >
            {t.label}
            {t.key === 'memos' && counts.checks > 0 && <em>{counts.checks}</em>}
          </button>
        ))}
      </nav>

      {tab === 'wallet' && (
        <>
          <div className="sub-tabs wallet-sub" role="tablist" aria-label="ウォレットの表示">
            {WALLET_VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                role="tab"
                aria-selected={view === v.key}
                className={'sub-tab' + (view === v.key ? ' on' : '')}
                onClick={() => selectView(v.key)}
              >
                <span className="lg">{v.label}</span>
                <span className="sm">{v.short}</span>
              </button>
            ))}
          </div>

          <div className="view" key={view}>
            {view === 'summary' && (
              <Summary
                state={state}
                proj={proj}
                cycle={cycle}
                onSelectMonth={selectMonth}
                onOpenUsage={() => actions.openUsage()}
                onOpenIncome={() => {
                  selectView('income')
                }}
                onOpenSettings={() => setSettingsOpen(true)}
                onView={selectView}
              />
            )}
            {view === 'monthly' && (
              <Monthly
                state={state}
                proj={proj}
                cycle={cycle}
                onSelectMonth={selectMonth}
                onOpenUsage={() => actions.openUsage()}
                onOpenIncome={() => selectView('income')}
                onOpenStatement={(cardId, month) => setStmt({ cardId, month })}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}
            {view === 'cards' && <Cards state={state} proj={proj} cycle={cycle} dbUsage={dbUsage} actions={actions} />}
            {view === 'installments' && <Installments state={state} proj={proj} actions={actions} />}
            {view === 'income' && <Income state={state} proj={proj} cycle={cycle} onSelectMonth={selectMonth} actions={actions} />}
          </div>
        </>
      )}

      {tab === 'memos' && <Memos memos={memos} busy={false} onToggle={toggleMemo} onAdd={addMemo} />}

      <footer className="foot">
        {monthShort(cycle.month)}使用分の支払い後 {yen(cycle.closing)} ／ 予定・未確定の金額を含む予測です
        <br />
        データは Supabase（memos / transactions）に保存 ／ 最終保存 {new Date(lastSaved || state.updatedAt).toLocaleString('ja-JP')}
      </footer>

      {/* iPhone：下部ナビ */}
      <nav className="bottom-nav" aria-label="表示切替">
        {TABS.map((t) => {
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              className={'bn-item' + (active ? ' active' : '')}
              aria-current={active ? 'page' : undefined}
              onClick={() => selectTab(t.key)}
            >
              <span className="bn-icon">
                <Icon name={t.icon} />
                {t.key === 'memos' && counts.checks > 0 && <span className="bn-badge">{counts.checks > 99 ? '99+' : counts.checks}</span>}
              </span>
              <span className="bn-label">{t.short}</span>
            </button>
          )
        })}
      </nav>

      {usage && (
        <UsageForm
          state={state}
          proj={proj}
          dbUsage={dbUsage}
          record={usage.record}
          preset={usage.preset}
          onClose={actions.closeUsage}
          onSave={actions.saveUsage}
          onDelete={actions.deleteUsage}
        />
      )}

      {settingsOpen && (
        <Settings
          state={state}
          lastSaved={lastSaved}
          onClose={() => setSettingsOpen(false)}
          onSave={actions.saveSettings}
          onImport={actions.importState}
        />
      )}

      {stmt && (
        <StatementForm
          state={state}
          cardId={stmt.cardId}
          month={stmt.month}
          onClose={() => setStmt(null)}
          onSave={actions.saveStatement}
          onDelete={actions.deleteStatement}
        />
      )}

      {confirmReq && (
        <Modal
          title="確認"
          onClose={() => answerConfirm(false)}
          footer={
            <div className="sheet-actions">
              <button type="button" className="btn ghost" onClick={() => answerConfirm(false)}>
                キャンセル
              </button>
              <button type="button" className="btn primary" onClick={() => answerConfirm(true)}>
                OK
              </button>
            </div>
          }
        >
          <p>{confirmReq.message}</p>
        </Modal>
      )}
    </div>
  )
}
