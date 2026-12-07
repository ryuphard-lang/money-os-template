/* ============================================================================
 * 初期データ（サンプル）
 *  - はじめて開いたとき（Supabase にまだ保存が無いとき）に使う、汎用のダミー値
 *  - 名前・金額・締め日・支払日は、すべて画面の「設定」から本人のものに変える
 *  - 一度でも保存すると、以後は Supabase の `memos`（__money_state_v1）が正になる
 * ========================================================================== */

export const STATE_KEY = '__money_state_v1'
export const STATE_VERSION = 2

const pad2 = (n) => String(n).padStart(2, '0')
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
const thisMonth = () => todayStr().slice(0, 7)
const addMonths = (m, n) => {
  const y = Number(m.slice(0, 4))
  const mo = Number(m.slice(5, 7))
  const d = new Date(Date.UTC(y, mo - 1 + n, 1))
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`
}

/* カードの締め日・支払日・引落口座。ここを変えると請求月と引落日の計算が変わる */
export function seedState() {
  const month = thisMonth()
  return {
    v: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    settings: {
      usageMonth: month, // いま見ている使用月
      startMonth: month, // 見通しの先頭
      cycleCount: 5,
      fixedMonthly: 300000, // 毎月の固定報酬（税抜）
      oneOffMonthly: 0, // 未登録の単発案件の見込み（税抜）
      client: 'クライアントA',
      taxRate: 0.1,
      withholdingRate: 0.1021,
      partnerRate: 0, // パートナーへの分配（税抜＋消費税の◯%）。0 で無効
      cashPlan: 30000, // 現金（財布）の月あたり利用見込み
      minKeep: 100000,
      /* 実残高の起点。今日の銀行残高（2口座）を入れる */
      anchor: { date: todayStr(), balances: { mainBank: 800000, subBank: 200000 } },
    },
    accounts: [
      { id: 'mainBank', name: 'メイン銀行', short: 'メイン' },
      { id: 'subBank', name: 'サブ銀行', short: 'サブ' },
    ],
    /* closeDay: 締め日（31 = 末日）／payDay: 翌月の支払日／budgetMonthly: 月の予算（0 で積み上げ） */
    cards: [
      { id: 'mainCard', name: 'メインカード', short: 'メイン', closeDay: 31, payDay: 27, accountId: 'mainBank', budgetMonthly: 0, tone: 'gold' },
      { id: 'subCard', name: 'サブカード', short: 'サブ', closeDay: 10, payDay: 4, accountId: 'subBank', budgetMonthly: 50000, tone: 'silver' },
      { id: 'cash', name: '現金', short: '現金', kind: 'cash', tone: 'cash' },
    ],
    /* 締め済みサイクル（実績）。空のままでも動く。例:
     * '2026-10': { closed: true, opening: { date: '2026-11-04', balances: { mainBank: 0, subBank: 0 } },
     *              income: 0, partner: 0, cash: 0, other: 0 }
     */
    locked: {},
    /* カード請求（支払月ごと）。登録が無い月は固定費・分割・入力済みから見込みを出す */
    statements: [],
    /* 固定費（サブスク）。毎月の請求に必ず乗る分 */
    fixedCosts: [
      { id: 'fc-sample-1', name: 'サブスクA', cardId: 'subCard', amount: 1500, monthly: true, note: 'サンプル（設定で編集できます）' },
      { id: 'fc-sample-2', name: 'サブスクB', cardId: 'mainCard', amount: 3000, monthly: true, note: 'サンプル（設定で編集できます）' },
    ],
    /* 分割（購入総額は足さず、毎月の分割額だけを積む） */
    installments: [
      {
        id: 'inst-sample',
        cardId: 'mainCard',
        name: '分割のサンプル',
        count: 6,
        total: 60000,
        monthly: 10000,
        firstMonth: month,
        lastMonth: addMonths(month, 5),
        note: 'サンプル（分割・終了予定で削除できます）',
      },
    ],
    /* 請求明細（売上）。空なら「単発の見込み」で計算する */
    invoices: [],
    otherIncomes: [],
    /* 登録した利用（カード・現金） */
    usage: [],
    /* 残高計算に入れないメモ（現地決済の予定など）。cardId は 'subCardLocal' で表示される */
    plans: [],
  }
}

/* DB の transactions.card 文字列 → cardId */
export const CARD_TEXT_TO_ID = {
  メインカード: 'mainCard',
  メイン: 'mainCard',
  サブカード: 'subCard',
  サブ: 'subCard',
  現金: 'cash',
}

export const CARD_ID_TO_TEXT = {
  mainCard: 'メインカード',
  subCard: 'サブカード',
  cash: '現金',
}
