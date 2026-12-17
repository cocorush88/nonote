# 后端接口一览

所有请求需带 `Authorization: Bearer <API_TOKEN>`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/functions/v1/api/items` | 列出全部条目（服务端自动分页拉全量） |
| POST | `/functions/v1/api/items` | 新建条目 |
| PATCH | `/functions/v1/api/items/:id` | 更新（总会刷新 `updated_at`） |
| DELETE | `/functions/v1/api/items/:id` | 删除 |
| POST | `/functions/v1/api/items/:id/reparse` | 按该条目的 `raw_input` 重新解析并更新 |
| POST | `/functions/v1/api/capture` | `{ "text": "...", "images": ["data:image/..."] }`（最多 4 张图）解析并入库，返回 `{ reply, items, created }`，`created` 是本次新建条目的 id |
| POST | `/functions/v1/api/transcribe` | `{ "audio": "data:audio/...;base64,..." }` 语音转文字（代理 OpenAI 兼容的 `/audio/transcriptions`，默认硅基流动 `FunAudioLLM/SenseVoiceSmall`），返回 `{ text }` |
| GET | `/functions/v1/api/weather` | 晨报同款逐时天气 `{ city, weather }`，服务端缓存约 20 分钟；`?fresh=1` 强制刷新 |
| POST | `/functions/v1/api/tick` | 到期提醒 + 每日晨报 + 每日记账/运动提醒 + 周日周报（由 pg_cron 每分钟调用） |
| GET/PUT | `/functions/v1/api/settings` | 读取/保存设置（`user_name`、`monthly_budget`、`briefing_city`、`briefing_weather_on`、`briefing_news_on`、`briefing_plan_on`、`briefing_research_on`、`research_field`、`bark_url`、`wecom_url`、`daily_nudge_time`、`daily_briefing_time`、`daily_briefing_enabled`；`last_*`、`research_cache_*`、`research_daily_*` 等内部键不会返回给客户端） |
| GET | `/functions/v1/api/report` | 最近 7 天的 AI 周报文本 |
| GET | `/functions/v1/api/dream-summary` | 最近梦境记录的 AI 小结文本 |
| GET | `/functions/v1/api/research-summary` | 科研进展的 AI 小结和简历素材（`{ summary, resume }`），按内容签名缓存；`?force=1` 强制重新生成 |
| GET | `/functions/v1/api/research-digest` | 每日科研速报（`{ date, field, keywords, intro, items }`），按「日期 + 科研方向」缓存；`?force=1` 换一批（跳过今天已出现过的论文） |
| POST | `/functions/v1/api/research-digest/push` | 把今天的科研速报推送到 Bark / 企业微信（没配推送渠道或没有新论文时返回 400） |
| GET | `/functions/v1/api/briefing` | 预览今天的晨报内容（只生成不推送，含逐时天气 `weather`、`research`、`rest`、`news`、`plan`） |
| POST | `/functions/v1/api/briefing` | 生成晨报并推送到 Bark / 企业微信（没配推送渠道时返回 400） |
| POST | `/functions/v1/api/test-push` | 发一条测试推送 |
