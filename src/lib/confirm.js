/* ============================================================================
 * 確認ダイアログ
 *  - Vercel 本番・ローカルでは今まで通り window.confirm
 *  - Pickle ミニアプリでは confirm() が常に「いいえ」になるため、ページ内の
 *    確認シート（App が描画）で答える。呼び出し側は await で真偽を受け取る。
 * ========================================================================== */
import { isMiniApp } from '../supabase.js'

let handler = null

/** ミニアプリ用の確認シートを差し込む（App が登録する） */
export function setConfirmHandler(fn) {
  handler = fn
}

export function confirmAction(message) {
  if (isMiniApp && handler) return handler(message)
  try {
    return Promise.resolve(window.confirm(message))
  } catch (e) {
    return Promise.resolve(false)
  }
}
