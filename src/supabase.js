import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

/*
 * どこ向けのビルドか。
 *  - 既定（Vercel 本番・ローカル）: ブラウザから Supabase へ直接アクセスする
 *  - VITE_TARGET=miniapp（Pickle ミニアプリ用）: WebView は外部通信できないため、
 *    同じフォルダの Flask（app.py）の api/... 経由で同じ Supabase を読み書きする
 */
export const isMiniApp = import.meta.env.VITE_TARGET === 'miniapp'

export const hasConfig = Boolean(url && anonKey)

export const supabase = hasConfig
  ? createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
      realtime: { params: { eventsPerSecond: 5 } },
    })
  : null

/** 数字を ¥1,234,567 形式に */
export const yen = (n) =>
  '¥' + Math.round(Number(n) || 0).toLocaleString('ja-JP')

/** 2026-12-05 -> 12/5 */
export const mmdd = (d) => {
  if (!d) return ''
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${Number(m[2])}/${Number(m[3])}` : String(d)
}

/** 今日を YYYY-MM-DD で */
export const today = () => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/* ------------------------------------------------------------------
 * サブカード（10日締め）の請求枠
 * 締め日が月内にあるカードは、締め日を過ぎた利用が翌月請求になる。
 * 10日締めなら「11日〜翌月10日」の利用が、翌々月4日の引き落とし分になる。
 * ------------------------------------------------------------------ */
export const SUB_CARD_CLOSE_DAY = 10

export const BILLING = {
  BILLED: 'sub_prev_billed', // 直近の請求に計上済み
  CARRY: 'sub_prev_carry', // 締め後〜請求確定前（次の請求へ上乗せ）
  BUDGET: 'sub_next_budget', // 次の請求の見込み予算の枠
  PAST: 'past', // 前回以前の請求に計上済み
}

export const BILLING_LABEL = {
  [BILLING.BILLED]: '請求計上済',
  [BILLING.CARRY]: '請求へ上乗せ',
  [BILLING.BUDGET]: '次回請求の予算',
  [BILLING.PAST]: '前回請求',
}

const pad2 = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`

/**
 * 次回請求の見込み予算の対象期間（前月11日〜当月10日）。
 * 引き落とし日（subCardDue）から逆算する。
 */
export function budgetWindow(cycle) {
  if (!cycle) return null
  const due = cycle.subCardDue
    ? new Date(`${cycle.subCardDue}T00:00:00Z`)
    : new Date(Date.UTC(Number(cycle.year), Number(cycle.month), 4))
  if (Number.isNaN(due.getTime())) return null
  const end = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), SUB_CARD_CLOSE_DAY))
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, SUB_CARD_CLOSE_DAY + 1))
  const prevStart = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 2, SUB_CARD_CLOSE_DAY + 1))
  return {
    start: iso(start),
    end: iso(end),
    prevStart: iso(prevStart),
    label: `${start.getUTCMonth() + 1}/${start.getUTCDate()}〜${end.getUTCMonth() + 1}/${end.getUTCDate()}`,
    short: `${start.getUTCMonth() + 1}/${start.getUTCDate()}`,
  }
}

/** 利用日とカードから請求枠を判定（新規入力時の初期値） */
export function billingFor(dateStr, card, win) {
  if (!win || !String(card || '').includes('サブカード')) return null
  const d = String(dateStr || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null
  if (d >= win.start && d <= win.end) return BILLING.BUDGET
  if (d >= win.prevStart && d < win.start) return BILLING.CARRY
  return BILLING.PAST
}

export const BUCKETS = Object.values(BILLING)

/**
 * 明細の請求枠。保存済みの区分（transactions.category）を優先し、
 * 無ければ利用日から判定する。
 */
export function bucketOf(t, win) {
  if (t.billing && BUCKETS.includes(t.billing)) return t.billing
  if (BUCKETS.includes(t.category)) return t.category
  return billingFor(t.occurred_on, t.card, win)
}
