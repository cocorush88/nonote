-- 记一下 · 迁移：记账 / 购物 / 图片
-- 在 Supabase SQL Editor 里执行一次（已建过表的老项目只需要这一段）。

alter table public.items add column if not exists amount numeric;
alter table public.items add column if not exists link text;
alter table public.items add column if not exists photo text;

-- 图片桶 photos 由 Edge Function 首次上传时自动创建（public）。
-- 如果之后想手动清空图片，到 Storage 里删 photos 桶里的文件即可。
