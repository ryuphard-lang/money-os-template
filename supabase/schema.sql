-- ============================================================================
-- Money OS — Supabase スキーマ
-- ----------------------------------------------------------------------------
-- Supabase の SQL Editor でこのファイルを丸ごと実行してください。
-- 2回実行しても壊れないように書いています（create ... if not exists / drop policy if exists）。
--
-- テーブルは2つだけです。
--   transactions … 外から入る明細（メール同期・CSV・手入力）。画面は読み取り専用で合流させる
--   memos        … アプリの状態（title = '__money_state_v1' の1行に JSON）と、メモ・要確認
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 明細（任意。使わなくてもアプリは動きます）
-- card にはカード名（例: 'メインカード'）を入れます。画面の transactions 合流で使います。
-- ----------------------------------------------------------------------------
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null default current_date,
  service text not null,
  amount_jpy bigint not null,
  raw_amount text,
  account text,
  card text not null default 'メインカード',
  -- 請求枠の区分（任意）。'sub_prev_billed' / 'sub_prev_carry' / 'sub_next_budget' / 'past'
  category text,
  source text not null default 'manual' check (source in ('manual', 'email', 'csv')),
  external_id text unique,
  description text,
  included boolean not null default true,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 状態とメモ
--   kind = 'memo' / 'check'（要確認）
--   アプリの状態は kind='memo', title='__money_state_v1', sub=JSON文字列 の1行。
--   アプリは初回起動時にこの行を自分で作るので、事前の INSERT は不要です。
-- ----------------------------------------------------------------------------
create table if not exists public.memos (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'memo' check (kind in ('memo', 'check')),
  title text not null,
  sub text,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists memos_title_idx on public.memos (title);
create index if not exists transactions_occurred_on_idx on public.transactions (occurred_on desc);

-- ----------------------------------------------------------------------------
-- RLS（行レベルセキュリティ）
--   このアプリはログインなしで、ブラウザから anon キーで直接 Supabase を読み書きします。
--   その構成を成立させるため、anon ロールに読み書きを許可しています。
--   = URL と anon キーを知っている人はデータを読める、という意味です。
--   リポジトリは Private にし、URL は他人に渡さないでください。
--   ログインを付けたい場合は、下のポリシーを to anon から to authenticated に変えます。
-- ----------------------------------------------------------------------------
alter table public.transactions enable row level security;
alter table public.memos enable row level security;

drop policy if exists "anon all transactions" on public.transactions;
create policy "anon all transactions" on public.transactions
  for all to anon using (true) with check (true);

drop policy if exists "anon all memos" on public.memos;
create policy "anon all memos" on public.memos
  for all to anon using (true) with check (true);

-- ----------------------------------------------------------------------------
-- Realtime（任意）
--   画面はメモ・明細の変更を購読して自動更新します。購読しない場合はこのブロックを消してよい。
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'memos'
  ) then
    alter publication supabase_realtime add table public.memos;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'transactions'
  ) then
    alter publication supabase_realtime add table public.transactions;
  end if;
end $$;

-- ============================================================================
-- 確認用
-- ============================================================================
-- select * from public.memos where title = '__money_state_v1';
-- select count(*) from public.transactions;
