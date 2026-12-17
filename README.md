<h1 align="center">记一下 · Jot</h1>

<p align="center">
  <b>说人话，帮你记。</b><br />
  任务、ddl、想法、记账（支出 / 收入 / 存款）、想买的东西、运动、梦境和科研进展随手丢进去，<br />
  AI 自动整理成清单、日历和提醒，多端同步。
</p>

<p align="center">
  <b>打开即用 · 演示模式无需注册</b><br />
  <sub>首次打开自带一组虚构示例数据，所有数据只存在本机浏览器，不上传、不推送 · 源码公开，可自托管</sub>
</p>

<p align="center"><sub>源码仓库：github.com/cocorush88/nonote · 欢迎 Star、提 Issue、自托管</sub></p>

<p align="center">
  <b><a href="https://cocorush88.github.io/nonote/">在线体验（零配置演示）</a></b> ·
  <b><a href="https://github.com/cocorush88/nonote/releases/download/v0.1.0/Jot-Setup-0.1.0.exe">桌面安装版下载</a></b> ·
  <b><a href="https://cocorush88.github.io/nonote/app/">直接打开演示</a></b>
</p>

## 功能

- **一句话记录**：说人话就行 ——「明天下午3点前把报告发给老王 #工作」「拿铁 18 元 #餐饮」「跑步 30 分钟 5 公里」「科研：整理了本周的实验记录」「记个梦，昨晚梦见…」。AI 自动拆出时间、金额、标签和提醒并归类；一句话里有多个事项会自动拆开；没配 AI Key 时退化为规则解析，演示模式也能用。
- **语音 & 图片**：输入框右侧切到语音，按住说话、松手自动转文字并记下，上滑取消，最长 60 秒；支持粘贴 / 拖拽最多 4 张图。
- **任务 & 日历**：今天 / 近期 / 全部 / 已完成四个子标签；到点提醒，支持「提前 10 分钟 / 1 小时 / 1 天」和「稍后提醒」；月历里每个事项是一张按标签分色的彩色小卡片，超过 3 条折叠为 +N。
- **记账**：「拿铁 18 元」「收到工资 8500」「我目前的存款有 30000」自动归类为支出 / 收入 / 存款，分类环形图、按月切换、月预算进度和日均还能花多少；当前存款按「最近一次存款快照 + 之后的收入 − 之后的支出」估算；想买的东西单独收在「购物」。
- **运动**：跑步、游泳、骑行、健身等按项目配图标，时长 / 距离 / 动作数汇总进周柱状图；健身分几次说「高位下拉 31.5kg 四组」会自动合并成当天同一条记录，点开看动作明细。
- **科研**：进展自动按天 / 按月归档并打上方向标签；AI 生成科研小结和可勾选、可改字的「简历素材」（复制 / 导出 Markdown），也能一键导出全部科研进展；每日科研速报从 arXiv 和近 30 天期刊里挑新论文，写成中文速览并配图。
- **梦境 & 备忘**：梦境按天收好原文，由 AI 总结反复出现的场景、人物和情绪；开头写「想法：…」的内容归到备忘，不占日程。
- **每日晨报 & 推送**：每天定时把晨报推到手机（称呼、城市、时间、模块都可改）：逐时天气、今日关注、科研速报和当天安排；还会每天定时催记账 / 记运动、周日自动生成周报。手机走 Bark 或企业微信群机器人，Windows 走系统通知；首页有今日天气小组件。
- **多端**：Windows 桌面透明浮窗（`Ctrl+Alt+Space` 呼出 / 收起、托盘常驻、开机自启）+ iPhone 网页 App（添加到主屏）+ iOS 快捷指令（轻点背面 / Siri 一句话记下）。
- **离线也顺手**：条目在本机留一份缓存，打开先显示；断网时记的条目进本机队列，联网后自动补记。

## 截图

<p align="center">
  <img src="docs/screenshots/mobile-home.png" width="190" alt="首页" />
  &nbsp;
  <img src="docs/screenshots/mobile-expenses.png" width="190" alt="记账" />
  &nbsp;
  <img src="docs/screenshots/mobile-workout.png" width="190" alt="运动" />
  &nbsp;
  <img src="docs/screenshots/mobile-calendar.png" width="190" alt="日历" />
</p>
<p align="center"><sub>首页 · 记账 · 运动 · 日历（图中人物与数据均为虚构演示数据）</sub></p>

<p align="center">
  <img src="docs/screenshots/desktop-home.png" width="640" alt="桌面端首页" />
</p>

## 5 分钟本地体验

```bash
cd app
npm install
npm run dev
```

打开 <http://localhost:5173>，试试输入「明天下午3点前把报告发给老王 #工作」。不配置 Supabase 时默认演示模式，首次打开会自带一组虚构示例数据（人物、科研、梦境等均为演示内容），方便直接浏览各模块；数据只存在本机浏览器。

## 部署成你自己的私人实例

| 步骤 | 做什么 | 说明 |
| --- | --- | --- |
| 1. 后端 | 建 Supabase 项目、执行 `supabase/sql/schema.sql`、部署 `api` 函数、配置 Secrets 和每分钟定时提醒 | [docs/deploy-supabase.md](docs/deploy-supabase.md) |
| 2. 前端 | `cd app && npm run build`，把 `app/dist` 上传到 Cloudflare Pages / Vercel / 任意静态托管；iPhone 用 Safari 打开后「分享 → 添加到主屏幕」 | 同上 |
| 3. 连接 | 打开 App → 设置 → 填 Supabase 项目地址和 `API_TOKEN` → 保存 | 同上 |
| 4. 手机推送 | 安装 Bark，把推送地址填到「设置 → 推送」 | [docs/bark.md](docs/bark.md) |
| 5. 随时记 | 建一个「记一下」iOS 快捷指令，绑定轻点背面或 Siri | [docs/ios-shortcut.md](docs/ios-shortcut.md) |
| 6. Windows 桌面端 | `cd desktop && npm install && npm run start`（本地运行）/ `npm run dist`（打包安装程序，产物在 `desktop/release/`） | — |

> 推送到 `main` 后如果改动了 `supabase/functions/api/**`，GitHub Actions 会自动部署后端（需在仓库 Secrets 配好 `SUPABASE_ACCESS_TOKEN` 和 `SUPABASE_PROJECT_ID`，见部署文档「方式 C」）。

## 项目结构

```
app/        Web 应用（PWA，三端共用的 UI）
desktop/    Electron 桌面外壳（浮窗 + 托盘 + 全局快捷键 + 通知）
supabase/   Edge Function（解析 / 存储 / 定时提醒）与数据库 schema
docs/       部署与使用文档、截图、宣传图
scripts/    图标生成等小工具
```

## 技术栈

- **前端**：React 19 + Vite 6 + TypeScript，PWA（`manifest.webmanifest` + `sw.js`）
- **桌面**：Electron 33 + electron-builder（透明浮窗、托盘、全局快捷键、系统通知）
- **后端**：Supabase Edge Function（Deno）+ Postgres（开启 RLS 且不开放策略）+ pg_cron；DeepSeek 做自然语言解析、科研小结与速报，硅基流动提供语音识别（SenseVoiceSmall）和图片识别
- **推送**：Bark、企业微信群机器人、Windows 系统通知
- **部署**：Cloudflare（`wrangler.toml`）+ GitHub Actions

## 安全

- 数据库开启 RLS 且不开放任何策略：公开的 anon key 读不到数据，只有 Edge Function 里的 service_role 能访问
- 仓库不落任何密钥，全部放在 Supabase Secrets 和本机设置里；导出 JSON 不含密钥
- `API_TOKEN` 是访问后端的总钥匙，`DEEPSEEK_API_KEY`、`service_role key`、Bark 地址都不要发到群里或提交进仓库

## 文档

- [docs/deploy-supabase.md](docs/deploy-supabase.md)：后端部署、Secrets、GitHub Actions 自动部署、定时提醒
- [docs/api.md](docs/api.md)：后端接口一览
- [docs/bark.md](docs/bark.md)：Bark 手机推送配置
- [docs/ios-shortcut.md](docs/ios-shortcut.md)：iOS 快捷指令（轻点背面 / Siri）
- [docs/promo/](docs/promo)：社交媒体宣传图（4 张，1080×1350）

## 路线图

- [ ] Web Push（PWA 原生推送，免装 Bark）
- [ ] 微信小程序入口（个人主体可注册，提醒走订阅消息）
- [x] 离线缓存与断网补记队列（联网自动补记）
- [ ] 重复任务（每天 / 每周）
- [ ] 桌面浮窗的「专注模式」（只显示当前最紧急的一件）
