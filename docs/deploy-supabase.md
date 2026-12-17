# 部署 Supabase 后端

一共四件事：建项目、建表、部署 `api` 函数、开定时任务。

## 1. 建项目

1. 打开 https://supabase.com 注册并新建项目，区域选 **Southeast Asia (Singapore)**（国内访问相对稳）。
2. 建好后在 **Project Settings → API** 记录两个值：
   - `Project URL`，形如 `https://abcdefgh.supabase.co` —— 填到 App 设置里的「项目地址」
   - `service_role` key —— **不要**填进 App，只用于部署和函数密钥

## 2. 建表

打开 **SQL Editor**，把 `supabase/sql/schema.sql` 整段粘贴执行。它会创建 `items`、`settings` 两张表，开启 RLS，并启用 `pg_cron` / `pg_net`（定时提醒要用）。

老项目升级只需要执行对应的迁移文件（按时间先后，执行一次即可）：

- 记账 / 购物 / 图片：`supabase/sql/migrations/2026-12-12-expense-shop-photo.sql`（给 `items` 加 `amount`、`link`、`photo`）
- 运动记录：`supabase/sql/migrations/2026-12-13-workout-duration.sql`（给 `items` 加 `duration`）
- 健身动作明细：`supabase/sql/migrations/2026-12-13-exercises.sql`（给 `items` 加 `exercises`）
- 运动距离：`supabase/sql/migrations/2026-12-14-workout-distance.sql`（给 `items` 加 `distance`，存米数；梦境 `kind='dream'`、科研 `kind='research'`、收入 / 存款 `kind='income'` 都不用改表，`kind` 是普通文本、`amount` 列已存在）
- 之后新增的功能（称呼 / 预算 / 晨报城市与模块开关 / 科研小结缓存 / 离线补记 / 稍后提醒 / 按原文重新解析 / 首页天气）都只复用现有 `items` 与 `settings` 表，**不需要任何新的 SQL 迁移**，重新部署 `api` 函数即可

## 3. 部署 Edge Function

### 方式 A：Dashboard 上传（不用装 CLI）

1. 左侧 **Edge Functions → Deploy a new function**（或 Create function），名字必须叫 **`api`**。
2. 把 `supabase/functions/api/index.ts` 的全部内容粘贴进去，Deploy。
3. **关键**：在该函数的设置里把 **Verify JWT** 关掉（我们用自己的 `API_TOKEN` 鉴权，不是 Supabase 的 JWT）。函数详情页 → Settings 里可以切换。
4. 打开 **Project Settings → Edge Functions → Secrets**，添加：
   - `DEEPSEEK_API_KEY` = 你在 https://platform.deepseek.com 创建的 key（充 10 元能用很久）。**必须用你自己的 DeepSeek API key**（或通过下面的 `DEEPSEEK_BASE_URL` 换成其他 OpenAI 兼容服务），解析、晨报、科研小结、科研速报翻译都走它；没配 key 时解析退化为简单规则，速报退化为英文原题 + 摘要截断
   - `API_TOKEN` = 自己起一个长随机串，例如 `jot_` 加 32 位十六进制。**这就是 App 设置里要填的「访问令牌」**
   - （可选）`DEEPSEEK_BASE_URL` = 想换用其他 OpenAI 兼容服务时填它的地址（默认 `https://api.deepseek.com`，一般不用改）
   - （可选）`OPENALEX_API_KEY` = https://openalex.org 免费申请的 key。科研速报抓期刊论文走 OpenAlex，匿名调用偶尔会被限流（429），配一个 key 更稳；不配也能用（arXiv 或其余关键词成功就行）
   - （识图不需要额外配置）发照片时会自动用 `DEEPSEEK_API_KEY` 调 DeepSeek 视觉模型 `deepseek-flash`，文字和图片一起分析，单图最多按约 384 tokens 计费；可用 `DEEPSEEK_VISION_MODEL` 覆盖模型名，`DEEPSEEK_MODEL` 覆盖纯文字模型名（默认 `deepseek-chat`）
   - （可选兜底）`VISION_API_KEY` = 一个 OpenAI 兼容的视觉模型 key。DeepSeek 视觉调用失败时会用它再试一次。推荐 [硅基流动 SiliconFlow](https://cloud.siliconflow.cn)，它家 `Qwen/Qwen2.5-VL-72B-Instruct` 按量计费，一张图大约几厘钱。可选再配 `VISION_MODEL`（默认 `Qwen/Qwen2.5-VL-72B-Instruct`）和 `VISION_BASE_URL`（默认 `https://api.siliconflow.cn/v1`）
   - 不配 `VISION_*` 也能用：识图走 DeepSeek 即可，照片照常上传保存
   - （语音输入）`ASR_API_KEY` = 语音转文字的 key，推荐直接用 [硅基流动 SiliconFlow](https://cloud.siliconflow.cn) 的 Key（和 `VISION_API_KEY` 是同一把，配过就不用再填），默认模型 `FunAudioLLM/SenseVoiceSmall` 免费。不配 `ASR_API_KEY` 时会自动复用 `VISION_API_KEY`；两者都没配时，App 里点语音按钮会提示「还没配置语音识别」
   - （可选）`ASR_BASE_URL` = 语音识别服务地址（默认复用 `VISION_BASE_URL`，即 `https://api.siliconflow.cn/v1`）；`ASR_MODEL` = 模型名（默认 `FunAudioLLM/SenseVoiceSmall`，可换成 `TeleAI/TeleSpeechASR` 或其他兼容 OpenAI `/audio/transcriptions` 的模型）

### 方式 B：本地 CLI（一次性）

```bash
npm i -g supabase
supabase login
cd supabase
supabase link --project-ref <你的项目ref>
supabase secrets set DEEPSEEK_API_KEY=sk-xxxx API_TOKEN=jot_xxxx
supabase functions deploy api --no-verify-jwt
```

### 方式 C：GitHub Actions 自动部署（推荐，配一次以后不用管）

仓库里已经放好了 [`.github/workflows/deploy-api.yml`](../.github/workflows/deploy-api.yml)：以后只要改动 `supabase/functions/api/` 或 `supabase/config.toml` 并推到 `main`，GitHub 就会自动调用 Supabase CLI 把最新的 `api` 函数部署上线（`--no-verify-jwt`，和手动部署等价），不用再复制粘贴 `index.ts`。也可以到仓库 **Actions → Deploy Supabase API → Run workflow** 手动触发。

只需要一次性在 GitHub 仓库里配两个 Secrets（**Settings → Secrets and variables → Actions → New repository secret**）：

1. `SUPABASE_ACCESS_TOKEN`：打开 https://supabase.com/dashboard/account/tokens → **Generate new token**，起个名字（如 `jot-deploy`），复制生成的令牌（只显示一次）。
2. `SUPABASE_PROJECT_ID`：Supabase 项目的 ref，即 Project Settings → API 里 Project URL `https://<ref>.supabase.co` 中间那段（浏览器地址栏 `/dashboard/project/<ref>` 里也是它）。

配好后到 **Actions → Deploy Supabase API → Run workflow** 跑一次，看到绿色对勾就说明自动部署已经打通。函数运行时用的 `DEEPSEEK_API_KEY`、`API_TOKEN` 等仍然只放在 Supabase 的 Secrets 里，不用挪到 GitHub；这个工作流只部署代码，不改密钥，也不动数据库。配好之后，下面 FAQ 里所有「把最新的 `index.ts` 重新粘贴部署」都变成自动的：把代码推到 `main` 等 Actions 跑完即可。

部署完成后可以直接测一下：

```bash
curl -X POST "https://<项目ref>.supabase.co/functions/v1/api/capture" \
  -H "Authorization: Bearer jot_xxxx" \
  -H "Content-Type: application/json" \
  -d '{"text":"明天下午3点前把报告发给老王 #工作"}'
```

返回里应该能看到整理好的条目和一句回执。

## 4. 定时提醒（每分钟扫一次）

在 **SQL Editor** 执行，把里面对应的值换成你的真实值：

- **项目 ref ≠ 项目名称**。它是 Project Settings → API 里 Project URL 的域名段（类似 `abcdefghijklmnop` 的全小写随机串），浏览器地址栏 `/dashboard/project/<ref>` 里也是它。
- token 就是你在 Secrets 里设置的 `API_TOKEN` 原文；`Bearer` 后跟**一个空格**再接 token，不要再带尖括号之类的符号。

```sql
select cron.schedule(
  'jot-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://你的项目ref.supabase.co/functions/v1/api/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer jot_你的token'
    ),
    body := '{}'::jsonb
  );
  $$
);
```

上面两处「你的项目ref」「你的token」直接替换成真实值（不要保留中文占位，也不要加 `< >`）。如果之前建过同名任务，先 `select cron.unschedule('jot-tick');` 再执行。

每分钟的 tick 会做四件事：

1. 扫到期提醒（`remind_at`），推 Bark / 企业微信群机器人；
2. **每日晨报**：到了 App 设置里的「每日简报」时间（默认 07:30，存 `settings.daily_briefing_time`；`daily_briefing_enabled='0'` 可关），开头用 `settings.user_name` 里的称呼打招呼，抓 Open-Meteo 的所选城市（`settings.briefing_city`，默认北京）逐时天气（每 2 小时一格：气温、天气小图标、降水概率，外加体感、带伞提醒、风力、空气质量、明天，做成天气小组件的样子）、三组 RSS 新闻（AI：雷锋网 / 爱范儿 / Ars Technica AI；科研：phys.org / ScienceDaily / MIT News Research；社会：中新网社会新闻，配了 DeepSeek 会翻译并压缩成每类 3 条短句，没配 key 时直接取原始标题）、**今日科研速报**（`settings.research_field` 手动方向，留空则按最近 30 条 `kind='research'` 记录由 DeepSeek 归纳方向与英文检索词；从 arXiv 与 OpenAlex 近 30 天期刊里打分挑出最多 6 篇，DeepSeek 写中文速览和推荐理由，晨报正文里放前 3 篇，完整图文版在「科研」页顶部），再带上当天到期的任务，一起推送。`settings.briefing_weather_on` / `briefing_news_on` / `briefing_plan_on` / `briefing_research_on` 设为 `'0'` 可以分别关掉天气 / 今日关注 / 今日安排 / 科研速报；靠 `last_briefing` 去重；速报按「日期 + 方向」缓存在 `settings` 的 `research_daily_*` 键里（不会通过 `GET /settings` 返回），`research_daily_seen` 记录近 21 天推过的论文用于去重；新闻源、分组和可选城市在 `index.ts` 的 `BRIEFING_CITIES` / `BRIEFING_NEWS_FEEDS` 里改；
3. **每日提醒**：到了 App 设置里的「每日提醒时间」（默认 21:30，存 `settings.daily_nudge_time`），如果当天还没记账或没记运动，就催一句；都记了就发一句总结。靠 `last_nudge_date` 去重，一天一条；
4. **周报**：周日 21:00 后，用 DeepSeek 生成一段本周回顾并推送到手机。靠 `last_weekly` 去重。

另外几个按需调用的接口不会改动 `settings` 里的推送配置，但同样需要重新部署函数才会生效：

- `GET /functions/v1/api/weather`（可带 `?fresh=1`）：返回 `{ city, weather }`，给首页「今日天气」和设置页预览用，服务端缓存约 20 分钟；
- `GET /functions/v1/api/research-summary`（可带 `?force=1`）：按当前科研记录生成小结和简历素材，并把结果缓存到 `settings` 的 `research_cache_sig` / `research_cache_summary` / `research_cache_resume`（这些 `research_cache_*`、`research_daily_*` 和 `last_*` 键不会通过 `GET /settings` 返回给客户端）；内容没变时直接命中缓存，不重复消耗 DeepSeek 额度，`?force=1` 强制重算；
- `GET /functions/v1/api/research-digest`（可带 `?force=1`）：返回今天的科研速报 `{ date, field, keywords, intro, items }`。每篇 `items[i]` 含 `source`（`arxiv` / `journal`）、中英文标题、中文速览 `summary`、推荐理由 `why`、标签、作者、期刊或 arXiv 分类、日期、原文链接和配图 `figure`。同一「日期 + 方向」当天只生成一次；`?force=1` 换一批（今天已出现过的论文会降权跳过，最多重复 1 篇）；arXiv 论文的配图会从 `https://arxiv.org/html/<id>` 抓取并上传到 Storage 的 `photos/research/<日期>/` 下（首次自动建桶），上传失败回退原图热链；
- `POST /functions/v1/api/research-digest/push`：把今天的科研速报（最多 6 篇）通过 Bark / 企业微信群机器人推送出去；没配渠道返回 400，今天没检索到论文也返回 400；企业微信单条消息超过 1800 字节会自动拆成多条发送；
- `POST /functions/v1/api/items/:id/reparse`：按条目的 `raw_input` 重新解析并更新该条目；
- `POST /functions/v1/api/capture` 支持 `{ text, images: [...] }`（最多 4 张 `data:image/...`），返回里新增 `created`（本次新建条目的 id，前端撤销回执时用）。
- `POST /functions/v1/api/transcribe`：接收 `{ audio: "data:audio/...;base64,..." }`（支持 webm / ogg / mp4 / m4a / aac / mp3 / wav / flac，解码后最大约 8 MB），用 `ASR_KEY` 以 multipart（`file` + `model`）转发到 `${ASR_BASE}/audio/transcriptions`，返回 `{ text }`。没配 key 返回 400，上游失败返回 502 并带上中文原因（密钥无效 / 服务繁忙 / 没听清等）。手机端按住说话录的音频约 48 kbps（Chrome / Edge / Electron 为 webm+opus，Safari / iOS 为 mp4），60 秒约 300–400 KB。

客户端设置里保存的 `user_name`、`monthly_budget`、`briefing_city`、`briefing_weather_on`、`briefing_news_on`、`briefing_plan_on`、`briefing_research_on`、`research_field` 都会通过 `PUT /settings` 写进 `settings` 表，服务端会对称呼去空格截断、预算四舍五入到两位小数、城市只接受 `BRIEFING_CITIES` 里的值、科研方向折叠空白并截到 80 字（允许空串表示自动判断）。

推送通道读 `settings` 表里的 `bark_url` 和 `wecom_url`，在 App 设置里填好并点「保存」即可，不需要重启函数。Bark 地址填 `https://api.day.app/你的Key` 或带 `/title/body` 的长链接都可以（后端会自动只取 Key）。

验证：

```sql
select jobname, schedule from cron.job;   -- 应看到 jot-tick 每分钟
select status_code, content from net._http_response order by created desc limit 3;  -- 一分钟内应出现 200
```

想暂停：`select cron.unschedule('jot-tick');`

## 5. 把 Web 端发布出去

```bash
cd app
npm run build
```

把 `app/dist` 整个目录上传到任意静态托管：

- **Cloudflare Pages**（免费）：dash.cloudflare.com → Workers & Pages → Create → Pages → Upload assets → 拖入 `dist`
- 或者 Vercel / Netlify / 腾讯云静态托管都可以

手机用 Safari 打开这个地址 → 分享 → **添加到主屏幕**。以后点开就是全屏 App。
（国内访问 `*.pages.dev` 偶尔波动，介意的话绑一个自己的域名。）

> 注意：PWA 的离线缓存需要 HTTPS，正式域名部署后自动生效；本地预览无所谓。

## 6. 回到 App 里连接

打开 App → 设置：
- 项目地址：`https://<项目ref>.supabase.co`
- 访问令牌：`API_TOKEN` 的值
- 保存后状态点变绿（云端同步），多台设备填同一组值即可共享数据

然后按需接 Bark 推送（docs/bark.md）、企业微信群机器人（设置里填 webhook）和 iOS 快捷指令（docs/ios-shortcut.md）。设置里的「每日提醒」保存后会写进 `settings` 表，由 tick 读取生效。

## 常见问题

- **接口返回 500，内容是 `42501 permission denied for table items`**：`service_role` 缺表权限（新项目不再自动授予）。在 SQL Editor 执行：
  ```sql
  grant usage on schema public to service_role;
  grant all on all tables in schema public to service_role;
  grant all on all sequences in schema public to service_role;
  grant all on all routines in schema public to service_role;
  alter default privileges in schema public grant all on tables to service_role;
  alter default privileges in schema public grant all on sequences to service_role;
  alter default privileges in schema public grant all on routines to service_role;
  ```
- **设置里保存后一直「演示模式」**：地址或令牌填错；注意地址不带 `/` 结尾、令牌就是自己设的 `API_TOKEN`，不是 Supabase 的 key。
- **capture 返回 401**：请求头缺 `Authorization: Bearer <API_TOKEN>`，或两端不一致。
- **capture 返回「服务端未设置 API_TOKEN 密钥」**：Secrets 没保存成功，重新加一次并等函数重启。
- **提醒不推手机**：检查 tick 任务是否存在、Bark 地址是否已保存在设置里（App 设置 → 发一条测试推送）、Bark App 是否允许通知。
- **解析很笨**：`DEEPSEEK_API_KEY` 没配或余额不足时会退化为简单规则解析，补上 key 即可。
- **发图片后没有自动归类**：默认识图走 DeepSeek 的 `deepseek-flash`（用你的 `DEEPSEEK_API_KEY`）。如果它报错（比如账号暂时没有该模型权限），可以在 Secrets 里配 `VISION_*` 作为兜底通道；图片本身总会存进 Storage 的 `photos` 桶（首次上传自动创建）。
- **升级后提交条目报 `column "amount" does not exist`**：数据库还没跑迁移，执行 `supabase/sql/migrations/2026-12-12-expense-shop-photo.sql` 并重新部署函数。
- **记运动时报 `column "duration" does not exist`**：执行 `supabase/sql/migrations/2026-12-13-workout-duration.sql`。
- **记健身动作时报 `column "exercises" does not exist`**：执行 `supabase/sql/migrations/2026-12-13-exercises.sql`。
- **记运动时报 `column "distance" does not exist`**：执行 `supabase/sql/migrations/2026-12-14-workout-distance.sql` 并重新部署函数。
- **每日提醒 / 周报 / 晨报没有收到**：先确认 tick 在跑（上面的验证 SQL）和函数已重新部署，再确认 App 设置里 Bark 地址是点过「保存」的（只填不点保存不会同步到后端），且至少配了 Bark 或企业微信群机器人；可在设置里点「发一条测试推送」或「现在发一条看看」立刻验证。`last_nudge_date` / `last_weekly` / `last_briefing` 记录在 `settings` 表里，删掉对应行可以让它今天再发一次；晨报只在设定时间后的 15 分钟内触发。
- **升级到新版晨报 / 科研模块 / 收入记账后要做什么**：只需要把最新的 `supabase/functions/api/index.ts` 重新粘贴部署到 `api` 函数即可，不需要跑任何 SQL 迁移（`income`、`research` 用的都是现有列）。老版本 App 缓存了旧前端时，强制刷新一次（或等 PWA 自动更新）就能看到「科研」页和新的记账汇总。
- **升级到本版（记账预算 / 晨报称呼与模块开关 / 首页天气 / 科研素材编辑与导出 / 稍后提醒 / 按原文重新解析 / 离线补记 / 撤销删除 / 新导航）后要做什么**：同样**不需要任何 SQL 迁移**，只需把最新的 `supabase/functions/api/index.ts` 重新粘贴部署到 `api` 函数（Dashboard → Edge Functions → `api` → 编辑代码 → 全选替换 → Deploy，保持 Verify JWT 关闭）；然后在手机 / 电脑上强制刷新一次 PWA（或等 Service Worker 自动更新）让新前端生效。部署后可以顺手验证：设置里改称呼和「天气城市」并点「保存简报设置」→ 点「仅预览」应能看到带称呼的晨报预览；首页应出现「今日天气」卡片。
- **升级后首页没有天气 / 提示「天气暂时没取到」**：确认已重新部署 `api` 函数（旧函数没有 `/weather` 路由会返回 404），且设置里的天气城市在可选列表内；也可以在设置 → 每日简报里点「仅预览」看服务端能否取到天气。
- **晨报里少了某一块 / 没有称呼**：检查设置 → 每日简报里的「称呼」、四个模块开关（天气 / 今日关注 / 今日安排 / 科研速报）以及城市、科研方向，改完点「保存简报设置」；称呼、开关和方向会同步到 `settings` 表（`user_name`、`briefing_city`、`briefing_weather_on` / `briefing_news_on` / `briefing_plan_on` / `briefing_research_on`、`research_field`），`tick` 下一次生成晨报时读取。
- **升级到本版（每日科研速报）后要做什么**：同样**不需要任何 SQL 迁移**，只需把最新的 `supabase/functions/api/index.ts` 重新粘贴部署到 `api` 函数（保持 Verify JWT 关闭；用到了现有 `settings` 表和 Storage 的 `photos` 桶，首次抓图会自动建桶），然后在手机 / 电脑上强制刷新一次 PWA 让新前端生效。部署后打开「科研」页就能看到顶部的「每日科研速报」；想手动验证部署成功可以访问 `GET /functions/v1/api/research-digest`（带 `Authorization: Bearer <API_TOKEN>`），第一次会生成当天的速报，再访问一次应直接命中缓存。
- **科研速报没图 / 篇数少**：速报只收近 30 天的论文——arXiv（预印本，能抓配图）和 OpenAlex（期刊论文，无配图）。如果某个方向最近在 arXiv 上本来就少，卡片会自动用按期刊色系生成的渐变封面代替配图（arXiv HTML 里有些图是内嵌 SVG 也不会抓取）。没配 `DEEPSEEK_API_KEY` 时不会翻译，只展示英文原题 + 摘要截断。
- **提示「论文源暂时连不上」/ 换一批后没变化**：arXiv 与 OpenAlex 偶发限流（429，匿名调用 OpenAlex 较常见）或网络波动，稍等片刻点「重试」或「换一批」即可；代码里已对 429 做了一次退避重试，OpenAlex 五个关键词逐个请求、部分失败也能出结果，两个源都失败时才报错并保留上次的速报。给项目配一个免费的 `OPENALEX_API_KEY` 会更稳。另外点「换一批」会跳过今天已经推过的论文，如果当天候选本来就不多，可能只换出一两篇或提示没有新的。
- **想强制刷新科研小结**：科研页右上角「重新生成」会带 `?force=1` 让服务端重新计算；平时搜索、切换筛选不会触发重算，直接使用缓存。
- **语音输入点麦克风提示「还没配置语音识别」**：Supabase Secrets 里没有 `ASR_API_KEY`，也没有可复用的 `VISION_API_KEY`。加一个硅基流动 SiliconFlow 的 Key（`ASR_API_KEY`，和 `VISION_API_KEY` 可以填同一把）等函数重启即可。
- **语音输入提示「后端还没有语音接口」/ 404**：`api` 函数还是旧代码，把最新的 `supabase/functions/api/index.ts` 重新粘贴部署一次（保持 Verify JWT 关闭）。
- **语音输入提示「语音识别密钥无效」/「语音识别有点忙」/「没听清」**：分别是上游返回 401·403（检查 `ASR_API_KEY` 是否填对、有没有多余空格）、429（限流，稍后再说一次）和转写结果为空（靠近麦克风说清楚一点，或重录一次）；录音太短（不到半秒左右）会直接提示「说话时间太短了」，不会发给后端。如果上游返回 400 且提示格式不支持，先确认 `ASR_MODEL` 是硅基流动的语音模型（默认 `FunAudioLLM/SenseVoiceSmall`），并确认部署的 `api` 是最新版。
- **麦克风权限被拒 / 点语音没反应**：需要浏览器或系统允许该站点使用麦克风；iPhone 必须用 HTTPS 打开（正式域名没问题），Safari 添加到主屏幕后第一次按住说话会弹权限询问。桌面端（Windows 浮窗）如果提示权限被拒，到 Windows「设置 → 隐私和安全性 → 麦克风」里允许桌面应用访问麦克风。
- **升级到本版（按住说话语音输入）后要做什么**：同样**不需要任何 SQL 迁移**。先把最新的 `supabase/functions/api/index.ts` 重新粘贴部署到 `api` 函数（保持 Verify JWT 关闭），再到 **Project Settings → Edge Functions → Secrets** 加 `ASR_API_KEY`（推荐硅基流动的 Key，也可直接复用已有的 `VISION_API_KEY`；可选 `ASR_BASE_URL`、`ASR_MODEL`），最后在手机 / 电脑上强制刷新一次 PWA。验证：首页输入框右侧会出现麦克风按钮，点一下切到「按住 说话」，按住说一句再松手，会自动转成文字记下并弹出回执；按住时上滑再松手则取消不发。
- **离线时记的东西去哪了**：断网时提交的记录会先存进本机队列（`localStorage` 的 `jot.pending.captures`），回执会提示「已存在本机，联网后会自动补记」，顶部同步按钮显示「离线 · 待补 N」；恢复联网后会自动补记并提示「已自动补记 N 条离线记录」，也可以点同步按钮手动触发。语音输入需要联网（转写依赖后端），断网时按住说话会提示连不上后端；录音不会进离线队列。
