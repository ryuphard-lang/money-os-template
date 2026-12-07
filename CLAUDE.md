# CLAUDE.md — Claude Code 用の入口

このリポジトリの取り決め（データ構造・計算ルール・開発ルール・秘密情報）は **`AGENTS.md` に集約**している。
Claude Code は `CLAUDE.md` があると `AGENTS.md` を自動では読まないため、ここから読み込む。

@AGENTS.md

---

## Claude Code での進め方（AGENTS.md の補足）

- **作業前に `git pull`**。`main` が本番（push で Vercel が自動デプロイ）。
- 初回だけ `npm install`。開発は `npm run dev`、**提出前に必ず `npm run build`**（ミニアプリも触ったら `npm run build:mini`）。
- テスト・Lint・型チェックは無い（TypeScript ではない）。`npm run build` が通ることが最低ライン。
- **JSX + JavaScript**。`.tsx` / 型注釈 / 新しい依存（Tailwind・状態管理・UIキット）を勝手に足さない。
- 金額・請求・残高の計算は **`src/lib/money.js` に集約**（`cycleDates` / `incomeFor` / `partnerFor` / `statementFor` / `statementBreakdown` / `buildProjection`）。コンポーネント側で計算しない。式を変えたら `AGENTS.md` §3 と `README.md` の該当箇所も同じコミットで直す。
- 状態の保存は **`src/lib/store.js`**（`memos` の `__money_state_v1` に JSON）。`src/App.jsx` は `apply()` 経由で更新する。
- 口座・カードの id（`mainBank` / `subBank` / `mainCard` / `subCard` / `cash`）は計算が参照する。表示名だけを変える。
- **本番 Supabase にテスト書き込みをしない**。読み取りは anon キーで可能。書き込み系の動作確認は本人に確認してから。
- キー・パスワード・カード番号をコード・コメント・コミットメッセージに書かない。環境変数は `.env`（gitignore 済み）と Vercel の Environment Variables のみ。
- 画面は **iPhone 390px** と **PC 1280px** の両方で成立させる。表は `.scroll-x` の中だけでスクロールさせる（横はみ出し 0）。
- コミットメッセージは日本語：`fix(money): …` / `feat(cards): …` / `docs: …`。
- 完了報告に含める：変更したファイルと関数／`npm run build` の結果／390px・1280px の確認／DBへの影響の有無／`AGENTS.md` 更新の要否。
- 迷ったら `README.md`（セットアップ・画面）と `AGENTS.md`（正）を読み、それでも曖昧な点は本人に確認する。数字を推測で埋めない。
