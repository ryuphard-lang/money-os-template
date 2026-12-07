# Money OS

**カードの締め日・引き落とし日から、口座残高がどう減るかを先に出す**お金管理ボード。
Vite + React の1ページアプリで、データは Supabase、公開は Vercel、そのまま Pickle（AIアシスタント）のミニアプリにも入れられる。

- 個人情報・実データは一切入っていない（`src/lib/seed.js` は汎用のサンプル値）
- 口座・カード・締め日・支払日・報酬のルールは、すべて画面の「設定」から変える
- スマホ（iPhone 390px）優先。PC でも表示できる

> AI（Claude Code / Codex / Pickle）に作業を頼む場合は、先に [`AGENTS.md`](AGENTS.md) を読ませてください。設計・データ構造・計算ルール・開発ルールはそこにまとまっています。

---

## 0. 前提

| 必要なもの | 用途 | 必須 |
|---|---|---|
| Node.js 18 以上 | ビルド | 必須 |
| GitHub アカウント | コードの置き場所（Private 推奨） | 必須 |
| Supabase アカウント（無料枠で可） | データの保存先 | 必須 |
| Vercel アカウント（無料枠で可） | Web版の公開 | 任意 |
| Pickle（AIアシスタント） | ミニアプリ版 | 任意 |

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/ に本番ビルド
```

`.env`（下の手順2で作る）が無い状態でも画面は開き、サンプルデータで動く（保存はされない）。

---

## 1. このテンプレートから自分のリポジトリを作る

1. このリポジトリの右上 **「Use this template」→「Create a new repository」**。
2. Owner を自分、Repository name を好きな名前（例: `my-money-os`）にし、**Private** を選んで作成。
   - Private にする理由: 自分の口座・カード・金額を入れるため。Public にすると誰でもコードと履歴を見られる。
3. 手元に持ってくる。

```bash
git clone https://github.com/<your-account>/my-money-os.git
cd my-money-os
npm install
```

`git` の履歴はこのテンプレートの1コミットだけ。**元になった別のリポジトリの履歴は含まれていません。**

---

## 2. Supabase（データの保存先）

1. [supabase.com](https://supabase.com) で **New project** を作る（Region は自分の近く、例: Tokyo `ap-northeast-1`）。
2. 左メニューの **SQL Editor** を開き、[`supabase/schema.sql`](supabase/schema.sql) の中身を貼り付けて **Run**。
   - `memos`（状態とメモ）と `transactions`（明細・任意）の2テーブルができる。
   - 状態は `memos` の1行（`title = '__money_state_v1'`）に JSON で入る。初回起動時にアプリが自分で作る。
3. **Project Settings → API** から次の2つをコピーする。
   - `Project URL`（`https://xxxx.supabase.co`）
   - `anon` / `public` キー（**`service_role` は使わない・どこにも書かない**）
4. リポジトリ直下に `.env` を作る（`.gitignore` 済み）。

```bash
cp .env.example .env
```

```dotenv
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

5. `npm run dev` で開き、右上の設定 → 少し値を変えて保存 → リロードしても残っていれば接続成功。

> ⚠️ このアプリはログインなしで、ブラウザから anon キーで直接読み書きする構成です。
> つまり **URL と anon キーを知っている人はデータを読めます**。リポジトリを Private にし、`.env` と URL を他人に見せないでください。
> ログインを付けたい場合は `supabase/schema.sql` の RLS ポリシーを `to authenticated` に変え、`@supabase/supabase-js` の Auth を足します（アプリ側の実装が必要）。

---

## 3. Web版を Vercel に出す

1. [vercel.com](https://vercel.com) → **Add New → Project** → 上の GitHub リポジトリを Import。
2. 設定はほぼ自動で入る。確認するのはこの2つ。
   - Framework Preset: **Vite**
   - Build Command: `npm run build` ／ Output Directory: `dist`
3. **Environment Variables** に `.env` と同じ2つを入れる。
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. **Deploy**。以後は `main` に push するたびに自動で作り直される（URL は変わらない）。

スマホは Safari で開いて「ホーム画面に追加」すると、アプリのように全画面で起動する（PWA）。

---

## 4. Pickle ミニアプリ版（アプリのタブに入れる）

Pickle のミニアプリは、WebView の中で動く**外部ネットワークに出られない**ページです。そのため Web版とは保存経路だけが変わります。

- Web版: ブラウザ → Supabase へ直接
- ミニアプリ版: ページ → 同じフォルダの Flask（`miniapp/app.py`）の `api/...` → Supabase

同じ Supabase を見るので、Web版とミニアプリ版でデータは一致します。

### 作り方

```bash
npm run build:mini          # VITE_TARGET=miniapp でビルド → dist/
cp miniapp/app.py dist/     # バックエンドを同じフォルダに置く
```

`dist/` の中身（`index.html` / `assets/` / アイコン / `app.py`）がミニアプリ一式です。
これを Pickle に「このフォルダをミニアプリにして」と渡す（Pickle 側のコマンドは `mini-app create <index.html>`）。
バックエンドの環境変数に Supabase の2つを設定する。

```bash
SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
SUPABASE_ANON_KEY=your-anon-key
```

### バックエンドの API（`miniapp/app.py`）

| メソッド | パス | 役割 |
|---|---|---|
| GET | `api/load` | 起動時の初期データ（状態＋明細） |
| GET | `api/state` | タブ復帰時の再取得 |
| POST | `api/state` | 状態の保存（`expectedUpdatedAt` で競合を検知） |
| GET | `api/memos` | メモ・要確認の一覧 |
| POST | `api/memos` / `api/memos/toggle` | メモの追加・チェック |
| POST | `api/transactions/delete` | 明細の削除 |

---

## 5. 自分の口座・カードを入れる（ヒアリング項目）

初期値はすべてサンプルです。次の順で入れると、予測が自分の数字になります。**画面の「設定」から全部変えられます**（`src/lib/seed.js` を書き換える必要はありません）。

### 5-1. 口座（`state.accounts`）

設定 →「口座残高と基準日」。

| 聞くこと | 入る場所 | 例 |
|---|---|---|
| 給与・報酬が入る銀行 | `accounts[0]` の `name` / `short` | メイン銀行 / メイン |
| カード引き落とし用の銀行 | `accounts[1]` の `name` / `short` | サブ銀行 / サブ |
| 今日時点のそれぞれの残高 | `settings.anchor.balances.mainBank` / `subBank` | 800000 / 200000 |
| 基準日 | `settings.anchor.date` | 今日 |

> 口座は**2つ**を前提にしています（残高の連鎖・口座間の振替をこの2口座で計算）。1つで足りる場合も、使わない側を 0 円にしておけば動きます。

### 5-2. カード（`state.cards`）

設定 →「カードの締め日・予算」。

| 聞くこと | 入る場所 | 例 |
|---|---|---|
| カードの名前（末尾4桁などは入れない） | `cards[].name` / `short` | メインカード / メイン |
| 締め日（末日なら 31） | `cards[].closeDay` | 31 |
| 引き落とし日（翌月の何日） | `cards[].payDay` | 27 |
| どの口座から引かれるか | `cards[].accountId` | `mainBank` |
| 月の予算（使い切らなくても請求として見込む額。0 なら積み上げ） | `cards[].budgetMonthly` | 50000 |

```js
cards: [
  { id: 'mainCard', name: 'メインカード', short: 'メイン', closeDay: 31, payDay: 27, accountId: 'mainBank', budgetMonthly: 0 },
  { id: 'subCard',  name: 'サブカード',  short: 'サブ',  closeDay: 10, payDay: 4,  accountId: 'subBank',  budgetMonthly: 50000 },
  { id: 'cash', name: '現金', short: '現金', kind: 'cash' },
]
```

`id`（`mainCard` / `subCard` / `cash`）は計算が参照するので**変えない**でください。表示名だけ変えます。

### 5-3. 収入と支払いのルール（`state.settings`）

設定 →「収入のルール」。

| 聞くこと | 入る場所 | 初期値 |
|---|---|---|
| 毎月の固定報酬（税抜） | `fixedMonthly` | 300000 |
| 単発案件の月あたり見込み（税抜） | `oneOffMonthly` | 0 |
| 請求先の名前 | `client` | クライアントA |
| 消費税 | `taxRate` | 0.1 |
| 源泉徴収（制作費のみ） | `withholdingRate` | 0.1021 |
| パートナーへの分配（税抜＋消費税の◯%・無ければ 0） | `partnerRate` | 0 |
| 現金（財布）の月あたり利用 | `cashPlan` | 30000 |
| 最低キープ残高 | `minKeep` | 100000 |

### 5-4. 毎月の固定費・分割・請求

- **固定費**（サブスク）: 「カード明細 → 毎月の予定」で追加。`state.fixedCosts`
- **分割**: 「分割・終了予定」で、購入総額と回数から月額を登録。`state.installments`
- **カードの請求額**: 「カード明細 → 請求の照合」で、カード会社のサイトに出ている請求額を支払月ごとに登録。登録した月は内訳の積み上げより請求額を優先する（二重計上しない）。`state.statements`
- **売上・請求**: 「売上・請求」で請求明細を追加。`state.invoices`

### 5-5. 確定済みの月を実績にする（任意）

過去の月を「締め済みの実績」として固定したいときは `state.locked` にその月を入れます。

```js
locked: {
  '2026-10': {
    closed: true,
    opening: { date: '2026-11-04', balances: { mainBank: 0, subBank: 0 } },
    income: 0, partner: 0, cash: 0, other: 0,
    // withdrawals: [{ date: '2026-11-06', amount: 10000, label: '現金引出' }],
    // transfers:   [{ date: '2026-12-01', from: 'mainBank', to: 'subBank', amount: 50000, label: '口座間移動' }],
  },
}
```

### 5-6. バックアップ

設定 →「バックアップを書き出す（JSON）」。読み込みは全置換なので、まず書き出してから試す。
アプリを消しても、`state` の JSON と `supabase/schema.sql` があれば同じ状態に戻せる。

---

## 画面の構成

| タブ | 中身 |
|---|---|
| サマリー | その使用月の「カード支払い後の2口座合計」、前月比、内訳、5サイクルの残高見通し、確認事項 |
| 月別の収支 | 入金の内訳（固定報酬・請求・税・源泉）、カードごとの支出、サイクル比較表、口座の日付順タイムライン |
| カード明細 | 利用の一覧・検索、支払月ごとの請求内訳、固定費、請求額の照合 |
| 分割・終了予定 | 12か月のガントで、毎月の分割額と終わる月 |
| 売上・請求 | 請求明細の追加・編集、その他の入金、月ごとの入金予定 |
| メモ・確認 | 要確認（`check`）とメモ（`memo`） |

---

## ファイル構成

```
src/
  App.jsx             状態・保存・タブ・モーダル
  lib/money.js        お金の計算（全部ここ）: サイクル / 請求 / 収入 / 残高の連鎖
  lib/seed.js         初期データ（サンプル）と card 文字列の対応表
  lib/store.js        Supabase の読み書き・競合ガード・バックアップ
  lib/confirm.js      ミニアプリ用の確認シート
  supabase.js         Supabase クライアント・日付/金額の表示補助・請求枠
  components/         Summary / Monthly / Cards / Installments / Income / UsageForm / StatementForm / Settings / Memos / ui
supabase/schema.sql   テーブルと RLS
miniapp/app.py        ミニアプリ用の Flask 中継
```

### 保存のしくみ

`memos` の1行（`title = '__money_state_v1'`, `sub` に JSON）に状態を保存します。
保存の直前にサーバー側の `updatedAt`（版）と比べ、違えば書き込まずに「別のタブが先に保存した」と判断して読み直します（古いタブが新しいデータを消さないため）。同じタブ内の保存は直列に処理します。

### 計算の考え方（要約）

- **サイクル** = 使用月。入金は翌月末、メインカードは翌月の支払日、サブカードは翌々月の支払日で締める。
- 口座は2つ。引落口座が足りなければ、もう一方から**前営業日**に振替を入れて計算する。
- 「不足」は**サイクル終了後の合計がマイナス**のときだけ警告。途中の一時的なマイナスは参考表示。
- カード請求は「固定費＋分割＋登録した利用＋手数料」。公式の請求額を登録した月は、その額を優先。
- 詳細は [`AGENTS.md`](AGENTS.md) の「計算ルール」。
