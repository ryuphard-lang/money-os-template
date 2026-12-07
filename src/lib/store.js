/* ============================================================================
 * 状態の保存（Supabase）
 *  - この環境からは DDL（CREATE TABLE / ALTER TABLE）を実行できないため、
 *    お金の状態は `memos` の1行（title = __money_state_v1）に JSON で保存する。
 *  - 既存の `cycles` / `transactions` はそのまま残し、`transactions` に
 *    入っているメール同期分は「DBの明細」として読み取り専用で合流させる。
 *  - 正規化したテーブル定義は supabase/schema.sql の §MIGRATION に用意済み
 *    （将来 SQL Editor で流せば、この JSON から移行できる）。
 * ========================================================================== */
import { supabase, hasConfig, isMiniApp } from '../supabase.js'
import { seedState, STATE_KEY, STATE_VERSION } from './seed.js'

let rowId = null
/*
 * サーバー側の「版」。sub の JSON に入れている updatedAt を版として使う。
 *  - 読み込んだ時点／保存に成功した時点の版を覚えておき、
 *  - 保存の直前にサーバーの版と比べる。違えば「別のタブ・端末が先に保存した」と判断して
 *    書き込まない（古いタブが新しいデータを消す事故を防ぐ）。
 */
let baseStamp = null
/* 同じタブ内の保存は直列に処理する（連続保存で自分の書き込みを競合と誤検知しないため） */
let saveChain = Promise.resolve()

const clone = (o) => JSON.parse(JSON.stringify(o))

/* ============================================================================
 * Pickle ミニアプリ用の保存経路（同じフォルダの Flask app.py ⇒ api/...）
 *  - ミニアプリの WebView は外部ネットワークに出られないので、Supabase へは
 *    バックエンド経由で読み書きする。Vercel 本番では今まで通り Supabase へ直接。
 *  - 競合ガード（updatedAt）の考え方は本番と同じ：読み込んだ版を expectedUpdatedAt
 *    として送り、サーバー側が先に進んでいれば conflict を返して書き込まない。
 * ========================================================================== */
const apiUrl = (path) => `api/${path}`

async function apiRequest(path, init) {
  let res
  try {
    res = await fetch(apiUrl(path), init)
  } catch (e) {
    throw new Error('保存先に接続できませんでした')
  }
  const text = await res.text()
  let doc = null
  try {
    doc = text ? JSON.parse(text) : null
  } catch (e) {
    doc = null
  }
  if (!res.ok || !doc) throw new Error((doc && doc.error) || `保存先の応答が不正です (${res.status})`)
  if (doc.ok === false && !doc.conflict) throw new Error(doc.error || '保存先でエラーが発生しました')
  return doc
}

const apiGet = (path) => apiRequest(path, { cache: 'no-store', headers: { Accept: 'application/json' } })

const apiPost = (path, payload) =>
  apiRequest(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  })

/* ミニアプリを開いた時点でアプリが渡してくる load の答え（無ければ api/load を1回だけ叩く） */
let loadDoc = null
function loadDocOnce() {
  if (!loadDoc) {
    const init = typeof window !== 'undefined' ? window.initialData : null
    loadDoc =
      init && typeof init === 'object' && !Array.isArray(init)
        ? Promise.resolve(init)
        : apiGet('load')
  }
  return loadDoc
}

function stateOf(doc) {
  const raw = doc && doc.state
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)
    } catch (e) {
      return null
    }
  }
  return raw
}

const stampOfSub = (sub) => {
  try {
    const parsed = typeof sub === 'string' ? JSON.parse(sub) : sub
    return parsed && typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null
  } catch (e) {
    return null
  }
}

/** 古い保存データに無い項目を seed で埋める */
export function normalizeState(input) {
  const base = seedState()
  if (!input || typeof input !== 'object') return base
  const state = { ...base, ...input }
  state.settings = { ...base.settings, ...(input.settings || {}) }
  state.settings.anchor = { ...base.settings.anchor, ...(input.settings?.anchor || {}) }
  state.settings.anchor.balances = { ...base.settings.anchor.balances, ...(input.settings?.anchor?.balances || {}) }
  for (const k of ['accounts', 'cards', 'statements', 'fixedCosts', 'installments', 'invoices', 'otherIncomes', 'plans', 'usage']) {
    if (!Array.isArray(state[k])) state[k] = base[k] || []
  }
  if (!state.locked || typeof state.locked !== 'object') state.locked = base.locked
  state.v = STATE_VERSION
  return state
}

export async function loadState() {
  if (isMiniApp) {
    try {
      const doc = await loadDocOnce()
      const raw = stateOf(doc)
      if (!raw) return { state: seedState(), source: 'seed' }
      baseStamp = raw.updatedAt || doc.stamp || null
      rowId = 'api'
      return { state: normalizeState(raw), source: 'cloud' }
    } catch (e) {
      return { state: seedState(), source: 'seed', warning: `保存データを読めなかったため初期値で開きました（${e.message}）` }
    }
  }
  if (!hasConfig) return { state: seedState(), source: 'seed' }
  baseStamp = null
  const { data, error } = await supabase.from('memos').select('id,title,sub').eq('title', STATE_KEY).limit(1)
  if (error) throw new Error(`保存データを読めませんでした: ${error.message}`)
  if (data && data.length && data[0].sub) {
    rowId = data[0].id
    try {
      const parsed = JSON.parse(data[0].sub)
      baseStamp = parsed?.updatedAt || null
      return { state: normalizeState(parsed), source: 'cloud' }
    } catch (e) {
      return { state: seedState(), source: 'seed', warning: '保存データの形式が読めなかったため初期値で開きました' }
    }
  }
  const state = seedState()
  await saveState(state)
  return { state, source: 'seed' }
}

/* このタブが基準にしているサーバー側の版 */
export const loadedStamp = () => baseStamp

/**
 * サーバー側が手元より新しいときだけ、その状態を返す（起動時・タブ復帰時の取り込み用）。
 * 同じか古ければ null。読み込みに失敗しても今の状態を壊さない。
 */
export async function fetchNewerState(localStamp) {
  if (isMiniApp) {
    try {
      const doc = await apiGet('state')
      const raw = stateOf(doc)
      if (!raw) return null
      const stamp = raw.updatedAt || doc.stamp || null
      if (!stamp) return null
      if (localStamp && stamp <= localStamp) {
        if (stamp >= (baseStamp || '')) baseStamp = stamp
        return null
      }
      baseStamp = stamp
      return { state: normalizeState(raw), stamp, source: 'cloud' }
    } catch (e) {
      return null
    }
  }
  if (!hasConfig) return null
  const { data, error } = await supabase.from('memos').select('id,sub').eq('title', STATE_KEY).limit(1)
  if (error || !data || !data.length) return null
  const row = data[0]
  const stamp = stampOfSub(row.sub)
  if (!stamp) return null
  const isNewer = !localStamp || stamp > localStamp
  rowId = row.id
  if (!isNewer) {
    /* サーバーが同じ版なら、こちらが基準にしている版をサーバーに合わせる */
    if (stamp >= (baseStamp || '')) baseStamp = stamp
    return null
  }
  baseStamp = stamp
  try {
    return { state: normalizeState(JSON.parse(row.sub)), stamp, source: 'cloud' }
  } catch (e) {
    return null
  }
}

/**
 * 保存。古い版のまま保存しようとしたときは書き込まずに { conflict: true } を返す。
 *  opts.force = true … ユーザーが明示的に上書きしたとき（バックアップの読み込みなど）
 */
export function saveState(state, opts = {}) {
  const run = () => saveStateNow(state, opts)
  saveChain = saveChain.then(run, run)
  return saveChain
}

async function saveStateNow(state, opts = {}) {
  const payload = { ...clone(state), updatedAt: new Date().toISOString() }
  if (isMiniApp) {
    let doc
    try {
      doc = await apiPost('state', {
        state: payload,
        expectedUpdatedAt: baseStamp,
        force: !!opts.force,
      })
    } catch (e) {
      return { ok: false, error: e.message }
    }
    if (doc.conflict || doc.ok === false) {
      return {
        ok: false,
        conflict: true,
        serverStamp: doc.serverStamp || null,
        serverState: doc.serverState ? normalizeState(doc.serverState) : null,
      }
    }
    baseStamp = doc.stamp || payload.updatedAt
    return { ok: true, stamp: baseStamp }
  }
  if (!hasConfig) return { ok: true, offline: true }
  const body = { kind: 'memo', title: STATE_KEY, sub: JSON.stringify(payload), done: true }
  if (!rowId) {
    const { data, error } = await supabase.from('memos').select('id').eq('title', STATE_KEY).limit(1)
    if (error) return { ok: false, error: error.message }
    rowId = data?.[0]?.id || null
  }
  if (rowId) {
    /* 1) 保存の直前に、サーバー側の版がこのタブの基準と同じかを確かめる */
    if (!opts.force) {
      const { data: cur, error: curErr } = await supabase.from('memos').select('id,sub').eq('id', rowId).limit(1)
      if (curErr) return { ok: false, error: curErr.message }
      const serverStamp = stampOfSub(cur?.[0]?.sub)
      if (serverStamp && baseStamp && serverStamp !== baseStamp) {
        return { ok: false, conflict: true, serverStamp, serverState: safeParse(cur[0].sub) }
      }
      if (serverStamp) baseStamp = serverStamp
    }
    /* 2) 版を条件にした更新（確認した直後に別のタブが書いた場合も弾く） */
    let q = supabase.from('memos').update(body).eq('id', rowId)
    if (!opts.force && baseStamp) q = q.like('sub', `*${baseStamp}*`)
    const { data: updated, error } = await q.select('id')
    if (error) return { ok: false, error: error.message }
    if (!opts.force && Array.isArray(updated) && updated.length === 0) {
      return { ok: false, conflict: true }
    }
    baseStamp = payload.updatedAt
    return { ok: true, stamp: payload.updatedAt }
  }
  const { data, error } = await supabase.from('memos').insert(body).select('id').limit(1)
  if (error) return { ok: false, error: error.message }
  rowId = data?.[0]?.id || null
  baseStamp = payload.updatedAt
  return { ok: true, stamp: payload.updatedAt }
}

const safeParse = (sub) => {
  try {
    return normalizeState(JSON.parse(sub))
  } catch (e) {
    return null
  }
}

/** メール同期で入った DB の明細（読み取り専用で画面に合流させる） */
export async function loadDbTransactions(opts = {}) {
  if (isMiniApp) {
    try {
      /* 起動時は load の答え（initialData）から、タブ復帰時は最新を api/state から */
      const doc = opts.fresh ? await apiGet('state') : await loadDocOnce()
      return Array.isArray(doc.transactions) ? doc.transactions : []
    } catch (e) {
      return []
    }
  }
  if (!hasConfig) return []
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .order('occurred_on', { ascending: false })
  if (error) return []
  return data || []
}

export async function deleteDbTransaction(id) {
  if (isMiniApp) {
    try {
      await apiPost('transactions/delete', { id })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }
  if (!hasConfig) return { ok: false }
  const { error } = await supabase.from('transactions').delete().eq('id', id)
  return error ? { ok: false, error: error.message } : { ok: true }
}

export const isInternalMemo = (m) => String(m?.title || '').startsWith('__')

/* ------------------------------- メモ・確認 ------------------------------- */
export async function loadMemoList() {
  /* 読めなかったときは null（画面の一覧を空で上書きしない） */
  if (isMiniApp) {
    try {
      const doc = await apiGet('memos')
      return Array.isArray(doc.memos) ? doc.memos : []
    } catch (e) {
      return null
    }
  }
  if (!hasConfig) return []
  const { data } = await supabase.from('memos').select('*').order('created_at')
  return data || []
}

export async function addMemoRecord(payload) {
  if (isMiniApp) {
    try {
      await apiPost('memos', payload)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }
  if (!hasConfig) return { ok: false, error: '保存先が設定されていません' }
  const { error } = await supabase.from('memos').insert(payload)
  return error ? { ok: false, error: error.message } : { ok: true }
}

export async function toggleMemoRecord(id, done) {
  if (isMiniApp) {
    try {
      await apiPost('memos/toggle', { id, done })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }
  if (!hasConfig) return { ok: false, error: '保存先が設定されていません' }
  const { error } = await supabase.from('memos').update({ done }).eq('id', id)
  return error ? { ok: false, error: error.message } : { ok: true }
}

/* ------------------------------ バックアップ ------------------------------ */
export function exportJson(state) {
  const payload = {
    app: 'money-os',
    kind: 'money-backup',
    version: STATE_VERSION,
    exportedAt: new Date().toISOString(),
    state,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
  a.href = url
  a.download = `money-os-money-${stamp}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function parseBackup(text) {
  const parsed = JSON.parse(text)
  const state = parsed?.state && parsed.state.settings ? parsed.state : parsed?.settings ? parsed : null
  if (!state) throw new Error('このファイルはバックアップとして読めませんでした')
  return normalizeState(state)
}
