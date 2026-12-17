-- 记一下 · 数据库结构
-- 在 Supabase SQL Editor 里整段执行一次即可。

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'task',
  title text not null,
  note text,
  due_at timestamptz,
  remind_at timestamptz,
  status text not null default 'open',
  tags text[] not null default '{}',
  priority int not null default 0,
  amount numeric,
  duration int,
  distance int,
  exercises jsonb,
  link text,
  photo text,
  raw_input text,
  source text,
  notified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists items_status_due_idx on public.items (status, due_at);
create index if not exists items_remind_idx on public.items (remind_at) where notified = false;

create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- 只有 Edge Function 里的 service_role 能读写；公开的 anon key 什么都看不到。
alter table public.items enable row level security;
alter table public.settings enable row level security;

-- RLS 之上，service_role 还需要 SQL 层授权（新项目默认不再自动授予，缺了会报 42501 permission denied）
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on routines to service_role;
