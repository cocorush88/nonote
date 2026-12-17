-- 记一下 · 迁移：运动记录时长（分钟）
-- 在 Supabase SQL Editor 里执行一次（老项目只需要这一句）。

alter table public.items add column if not exists duration integer;
