# Money OS — AIエージェント共通の引き継ぎ書

このリポジトリで作業する AI（Claude Code / Codex / Pickle など）は、まずこのファイルを読む。
`README.md` は人間向けのセットアップ、このファイルは**設計・データ・計算・開発ルールの正**。

---

## 1. これは何か

カードの締め日・引き落とし日から、**口座残高がいつ・いくら減るか**を先に出す家計／請求管理の1ページアプリ。
個人データは入っていない。使う人が「設定」から自分の口座・カード・報酬ルールを入れて使う。

| 役割 | 場所 |
|---|---|
| コード | このリポジトリ（Private 推奨。金額を入れるため） |
| データ | Supabase（`memos` の1行に JSON ＋ `transactions`） |
| Web版 | Vercel（`main` へ push で自動デプロイ） |
| ミニアプリ版 | Pickle のミニアプリ（同じ Supabase を Flask 経由で読み書き） |

### 技術構成

- Vite 5 + React 18（**JSX / JavaScript。TypeScript ではない**）
- `@supabase/supabase-js` v2（anon キーでブラウザから直接読み書き＋Realtime 購読）
- CSS は `src/styles.css` の1ファイル（Liquid Glass。CSS 変数でライト／ダーク）
- テスト・Lint・型チェックは無い。**`npm run build` が通ることが最低ライン**

```
src/
  App.jsx             状態・保存・タブ・モーダル
  lib/money.js        計算のすべて（コンポーネントに計算を書かない）
  lib/seed.js         初期データ（サンプル）・card 文字列の対応表
  lib/store.js        Supabase 読み書き・updatedAt 競合ガード・バックアップ
  lib/confirm.js      ミニアプリ用の confirm 代替
  supabase.js         クライアント・yen/md/today・請求枠（BILLING）
  components/         Summary / Monthly / Cards / Installments / Income / UsageForm / StatementForm / Settings / Memos / ui
supabase/schema.sql   テーブル・RLS・Realtime
miniapp/app.py        ミニアプリ用 Flask（api/load, api/state, api/memos, api/transactions/delete）
```

---

## 2. データモデル（`state`）

Supabase の `memos` に **`title = '__money_state_v1'`** の1行を作り、`sub` に `state` の JSON を入れる。
`updatedAt` がそのまま「版」になる。

```jsonc
{
  "v": 2,
  "updatedAt": "2026-01-01T00:00:00.000Z",
  "settings": {
    "usageMonth": "2026-01",       // 見ている使用月
    "startMonth": "2026-01",       // 見通しの先頭
    "cycleCount": 5,
    "fixedMonthly": 300000,        // 固定報酬（税抜）
    "oneOffMonthly": 0,            // 未登録の単発案件の見込み（税抜）
    "client": "クライアントA",
    "taxRate": 0.1,
    "withholdingRate": 0.1021,     // 制作費のみ
    "partnerRate": 0,              // パートナーへの分配（税抜＋消費税の◯%）
    "cashPlan": 30000,             // 現金（財布）の月あたり利用
    "minKeep": 100000,
    "anchor": { "date": "2026-01-01", "balances": { "mainBank": 800000, "subBank": 200000 } }
  },
  "accounts": [
    { "id": "mainBank", "name": "メイン銀行", "short": "メイン" },
    { "id": "subBank",  "name": "サブ銀行",  "short": "サブ" }
  ],
  "cards": [
    { "id": "mainCard", "name": "メインカード", "short": "メイン", "closeDay": 31, "payDay": 27, "accountId": "mainBank", "budgetMonthly": 0, "tone": "gold" },
    { "id": "subCard",  "name": "サブカード",  "short": "サブ",  "closeDay": 10, "payDay": 4,  "accountId": "subBank",  "budgetMonthly": 50000, "tone": "silver" },
    { "id": "cash", "name": "現金", "short": "現金", "kind": "cash", "tone": "cash" }
  ],
  "locked":       {},   // 締め済みの実績（月ごと）
  "statements":   [],   // カード請求（支払月ごと）
  "fixedCosts":   [],   // 固定費（サブスク）
  "installments": [],   // 分割
  "invoices":     [],   // 請求明細（売上）
  "otherIncomes": [],   // その他の入金
  "usage":        [],   // 登録した利用（カード・現金）
  "plans":        []    // 残高計算に入れない支払い予定メモ
}
```

### id は計算が参照する（変えない）

- 口座: `mainBank` / `subBank`
- カード: `mainCard` / `subCard` / `cash`
  - `cards[].name` / `short` は表示名。自由に変えてよい
  - `cardId: 'subCardLocal'` は「残高計算に入れない予定」専用（`plans` の表示に使う）
- `settings.anchor.balances` のキーも口座 id

`seed.js` は初回起動時のサンプル。保存ができたら Supabase が正になり、seed は「足りない項目を埋める」ためだけに使う（`normalizeState`）。
**seed に実データを書き足さない。** 本人の数字は画面から入れる。

---

## 3. 計算ルール（`src/lib/money.js`）

### 3-1. カードの請求月と引き落とし

- `billingOf(card, 利用日)`: `利用日 <= closeDay` ならその月請求、過ぎたら翌月請求。引き落としは**請求月の翌月 `payDay`**（土日なら翌営業日）。
- `closeDay: 31` は末日締め扱い。
- `statementWindow(card, 請求月)`: 明細の突合範囲。末日締めは請求月の1日〜末日、月内締めは前月11日〜請求月の締め日。

### 3-2. 使用月サイクル（`cycleDates(month, state)`）

「使用月」に対する入金・引き落としの日付。

| 項目 | 意味 |
|---|---|
| `mainCardStatement` | メインカードの請求月（末日締めなら使用月と同じ） |
| `mainCardDue` | その引き落とし日（請求月の翌月 `payDay`） |
| `subCardStatement` | サブカードの請求月（月内締めなら翌月） |
| `subCardDue` | その引き落とし日（請求月の翌月 `payDay`） |
| `incomeDue` | 入金日 = **翌月末（名目日）**。銀行休業日でも動かさない |

締め日・支払日は `state.cards` から読む。28日以上の締め日を「末締め」とみなす。

### 3-3. 収入（`incomeFor`）

```
基本 = fixedMonthly + 制作費の請求合計（無ければ oneOffMonthly）
消費税 = 基本 × taxRate
源泉   = 制作費 × withholdingRate
入金   = 基本 + 消費税 − 源泉 + 立替 + その他の入金
```

- `kind: '立替'` の請求は税・源泉の対象外
- その月の請求明細が1件でもあれば、単発の見込み（`oneOffMonthly`）は使わない
- `locked[month].income` があれば実績としてその額を使う

### 3-4. パートナーへの支払い（`partnerFor`）

`(fixedMonthly + 制作費) × partnerRate × (1 + taxRate)`。`partnerRate` が 0 なら 0。

### 3-5. カード請求（`statementFor` / `statementBreakdown`）

```
請求額 = 固定費 ＋ 分割 ＋ 登録した利用 ＋ 手数料（＋ 移行分 enteredAdjust）
```

- `statements` に登録があり `authoritative`（状態が 確定 / 実測）なら**その額を優先**し、利用明細を足さない（二重計上しない）
- 登録が無い月は、`budgetMonthly > 0` なら `max(予算, 積み上げ)` を「見込み」とする
- `rest` = 請求額 − 積み上げ（未入力枠）

### 3-6. 残高の連鎖（`buildProjection`）

2口座の残高を、日付順のイベントで動かす。

1. `anchor`（基準日の実残高）から始める
2. 各サイクルで「入金 → パートナー → カード引き落とし → その他出金」を日付順に適用
3. 引き落とし口座が足りなければ、もう一方の口座から**前営業日**に振替（`kind: 'transfer'`）を入れる
4. 入金日には、マイナスになった口座を入金口座から同じ日に補填（`kind: 'cover'`）

**「不足」はサイクル終了後の2口座合計が実際にマイナスになったときだけ。**
途中の一時的なマイナス（引き落としが入金より先に来る月など）は `cycle.dips` に入れて参考表示にとどめる。
`locked[m].closed` の月は、`locked[m].opening` から独立して組み立て、「実績」として先頭に並べる。

---

## 4. 保存と競合（`src/lib/store.js`）

- 読み込み: `memos` から `title = '__money_state_v1'` の1行。無ければ seed で作る
- 保存: `state` 全体を JSON にして `sub` へ。`updatedAt` を新しい時刻にして書き込む
- **競合ガード**: 保存の直前にサーバーの `updatedAt` と、このタブが読んだ版（`baseStamp`）を比べる。違えば書かずに `{ conflict: true }` を返し、`App.jsx` が退避して最新を読み直す。同じタブ内は `saveChain` で直列化
- ミニアプリ: 同じ考え方で `api/state` に `expectedUpdatedAt` を送る
- バックアップ: `exportJson` / `parseBackup`（全置換、`force: true`）

> `state` を増やすときは、`normalizeState` のデフォルトと `seedState` の両方に足す（古いデータを壊さない）。

---

## 5. 開発ルール

- 作業前に `git pull`。`main` が本番。
- 初回だけ `npm install`。**提出前に必ず `npm run build`**（`npm run build:mini` も通す）
- **JSX + JavaScript**。`.tsx`・型注釈・新しい依存（Tailwind・状態管理・UIキット）を勝手に足さない
- 金額・請求・残高の計算は `src/lib/money.js` に集約。コンポーネントで式を書かない。ルールを変えたら**同じコミットで**このファイルの §3 も直す
- 状態の更新は `App.jsx` の `apply()` を通す（直接 `setState` しない）
- テーブル・列を増やすときは `supabase/schema.sql` に追記し、SQL Editor で流す前提で書く（マイグレーション履歴は無し）
- スタイルは `src/styles.css` に追記。既存のクラス名と CSS 変数に合わせる
- 画面は **iPhone 390px** と **PC 1280px** の両方で成立させる。表は `.scroll-x` の中だけ横スクロールさせ、ページ全体をはみ出させない
- キー・パスワード・カード番号をコード・コメント・コミットメッセージに書かない。環境変数は `.env`（gitignore 済み）と Vercel の Environment Variables のみ
- **本番 Supabase にテスト書き込みをしない**。読み取りは anon キーで可能。書き込みの動作確認は本人に確認してから
- コミットメッセージは日本語: `fix(money): …` / `feat(cards): …` / `docs: …`
- 完了報告に含める: 変更したファイルと関数／`npm run build` の結果／390px・1280px の確認／DBへの影響の有無／このファイルの更新要否
- 数字を推測で埋めない。曖昧な点は本人に確認する

---

## 6. セキュリティ

- この構成は**ログインなし**。anon キーでブラウザから直接読み書きするため、URL と anon キーを知っている人はデータを読める
- だからリポジトリは **Private**、URL は共有しない
- `service_role` キーは絶対にフロント・リポジトリ・ミニアプリの env に置かない（RLS を無視できる）
- ログインを足す場合は、`schema.sql` の RLS ポリシーを `to authenticated` に変え、Supabase Auth とアプリ側のセッション処理を実装する

---

## 7. UI の方針

- **Liquid Glass**: 深いミッドナイトの背景に控えめなオーロラ、多層ガラスのカード。ライト（昼のガラス）に切替可
- 数字は `font-variant-numeric: tabular-nums`。金額は `yen()` で `¥1,234,567`
- 情報の順番: まず「支払い後いくら残るか」、次に内訳、次に前提
- 危険（マイナス・最低キープ割れ・請求超過）は色と文言の両方で示す
- 入力は iPhone で 16px 以上・タップ領域 44px 以上
