# AI Commercial Generator（精品工具页面 V2.0 · 15–120s 自定义时长商品广告生成器）实施与验收计划

- **基准分支**：`origin/main` (`5973918`)
- **开发分支**：`feat/ai-commercial-generator`
- **研发执行**：`core-coder`
- **独立复核与验收**：`agy-neon-high`（如发现问题打回 `core-coder` 修改，直到 P0/P1 清零后再汇报群内验收，禁止直接合并 `main` 或部署生产）

---

## 一、核心产品与架构约束（不可违反）

1. **自定义任意时长（15s–120s），不写死三档**
   - 用户可通过滑杆 + 数字输入框自由选择 **15 秒到 120 秒之间的任意整数秒**（快捷按钮如 `15s / 30s / 45s / 60s / 90s / 120s` 仅为便捷填充，绝不限制输入只能选固定档位）。
   - **Omni 1.2 自动拆镜引擎**：
     - Gemini Omni 1.2 Flash 单段原生支持 **3–15 秒**整数时长（首尾帧模式 3–10 秒）以及单段内多镜节奏编排（multi-shot beats）。
     - 系统按用户所选总时长 `T ∈ [15, 120]`（减去可选的 `0–4s` 品牌片尾 `E`）自动规划 `N` 段 Omni 1.2 分镜，保证：
       - 每段时长 `d_i` 严格满足 `3 <= d_i <= 15`（若选首尾帧模式则 `3 <= d_i <= 10`）；
       - 精确守恒：`sum(d_i) + E === T`；
       - 在 360p / 720p 等小数费率档位下，自动规划器优先分配偶数秒以减少 `Math.ceil` 向上取整带来的积分损耗，同时保证总时长精确等于 `T`；
       - 每段超过 8 秒的片段支持输出内部多镜节拍（`beats`: 如 `0–4s / 4–8s / 8–12s`），充分利用 Omni 1.2 原生多镜能力，并允许用户在分镜工作台中自由增删、排序、微调每段时长和画面/字幕提示词（变更后实时重算总时长与所需积分）。
2. **客户不多送积分**
   - **严禁**修改 `config/credits.ts` 中的 `WELCOME_BONUS_CREDITS`（保持现有 `25`，不增加任何额外免费赠送积分或首单白嫖额度）。
   - 视频/图片真实生成均严格按 `calculateVideoCredits` / `calculateImageCredits` 实时汇总计算，不足时引导前往 `/pricing` 充值/订阅；仅零上游大额成本的脚本规划（受严格每用户频控保护）与 Remotion 浏览器实时预览为 0 积分。
3. **不强制依赖 Vercel（对齐 `crowluya/nexty.dev` 架构）**
   - 定时对账接口 `app/api/cron/reconcile-ads/route.ts` 严格采用 `nexty.dev` `app/api/cron/credits/route.ts` 模式：
     - `GET /api/cron/reconcile-ads`：免鉴权健康检查，返回 `{ ok: true, status: "healthy" }`；
     - `POST /api/cron/reconcile-ads`：校验 `Authorization: Bearer $CRON_SECRET`，无状态、单批上限（`BATCH_SIZE = 20`）、数据库行级锁 `FOR UPDATE SKIP LOCKED` 幂等收敛；
     - 兼容 Coolify Scheduled Task (`wget`/`curl http://localhost:3000/api/cron/reconcile-ads`)、Cloudflare Worker Cron、Upstash QStash、Linux crontab 或 Vercel，无平台绑定。
   - **禁止**依赖 Vercel 专属 `after()` 承载核心落库/计费状态流转；所有任务终态均由 **DB 状态机 + Provider Webhook 回调（HMAC 验签）+ 客户端轮询 + `/api/cron/reconcile-ads`** 四重幂等收敛。
   - 媒体持久化统一落 **Cloudflare R2**（`ad-studio/{userId}/{projectId}/...`），合成层封装独立 Provider 接口（默认 Fal `fal-ai/ffmpeg-api/compose`，可平滑替换，不锁死平台）。
4. **哥飞 SEO Agent「精品工具页面 V2.0」（即「超级工具页 2.0」）规范**
   - 来源：已通过哥飞 SEO Agent（会话 `https://seo.web.cafe/chat/c/00a3230e1312498cb5556281105dc291`）实测核验哥飞知识库原文（2025-03-07 五公式 & 2025-04-08 V1.0→V2.0）与美国 Google 词盘面：
     - `ai commercial generator`：月搜 590，哥飞版 KD **48.2**，存在 DR 25–35 弱位；
     - `ai product video generator`：月搜 590，KD **57.9**，前 9 名均为 DR 68+ 大站内页，留作二期。
   - **首期唯一主词 & 扁平 URL**：`/ai-commercial-generator`（主词 `ai commercial generator`）。
   - **不修改**现有 `/nano-banana-video-generator` 的主词和 Title，仅补充双向内链。
   - **V2.0 三合一硬指标（工具功能 + SSR 落地页图文 + 精选结果列表，全部在同一 URL）**：
     1. **H1 + 一句话副标题**（紧凑置顶于表单上方，不占满整屏）：
        - `Title`（≤60 字符）：`AI Commercial Generator – Product Ad Videos in 15–120s`
        - `H1`（全页唯一）：`AI Commercial Generator`
        - 副标题：明确写出 15–120 秒自定义时长、Omni 1.2 自动拆镜、多镜合成商用广告。
     2. **第一屏可交互工具表单（代替跳转 CTA 按钮）**：商品图上传（1–6 张）、商品名称/卖点/品牌/CTA/语言、**15–120 秒自由时长滑杆 + 精确数字输入**、画面比例（9:16 / 16:9）、清晰度（360p / 720p / 1080p）、实时积分预估与主按钮（一屏只有一个主按钮：「生成分镜 / 开始制作」而非「注册」）。
     3. **同页结果与分镜工作台区**：脚本规划 → 自动拆镜展示（每镜时长、多镜节拍、画面/字幕提示词可编辑）→ 单镜试跑 / 批量生成（服务端并发上限 3）/ 单镜重做 / 版本切换 → Remotion 实时预览（含 9:16 投放安全区参考线）→ 一键云端合成 MP4 与下载 → 同商品变体派生（换开头 / 改价重导）。
     4. **前后台同一 URL（Pollo.ai 模式）**：未登录或爬虫访问 `/ai-commercial-generator` 默认展示工具表单 + 完整 SSR 落地页模块；已登录用户进入项目工作台（支持 `?project=<id>` 同 URL 承载，并默认折叠/可展开下方营销图文区）。**绝不为每个 UGC 生成结果创建可索引独立 URL**（若存在分享/预览视图必须 `noindex`）。
     5. **SSR 强制要求**：`curl` / `view-source` 必须直接包含全部核心文案（H1、H2、精选示例描述、步骤、对照表、场景用例、对比表、FAQ），不得仅靠客户端 JS 渲染。
     6. **完整 10 大模块顺序**：
        1. H1 + 一句话副标题
        2. 第一屏可交互工具表单
        3. 同页结果与分镜工作台区
        4. 精选示例画廊（精选 6–8 条按品类/时长分组的官方示例，作为 `VideoObject` 数据源，不生成海量 UGC 子页）
        5. 怎么用（4 步：`HowTo` 数据源）
        6. **15–120 秒时长 × 分镜数 × 投放场景对照表**（核心差异化 + 长尾词承接）
        7. 5 大电商场景用例（家居/3C/美妆/服饰/食品饮料）
        8. 与传统拍摄 / UGC 达人视频对比表（成本、周期、改稿可控性、变体复用）
        9. FAQ（8–10 问，`FAQPage` 数据源，覆盖商用版权、15–120s 时长拆分、积分计费、失败退款、9:16 导出格式等）
        10. 双向内链 + 定价转化区（链向 `/nano-banana-video-generator`、`/nano-banana-image-to-video`、`/nano-banana-text-to-video`、`/nano-banana-video-prompts`、`/nano-banana-video-pricing-limits`、`/video-generation`、`/prompt-generator`；同时从首页、Header 导航、`/nano-banana-video-generator`、`/video-generation` 各链回 `/ai-commercial-generator`）。
     7. **SEO 元数据与结构化数据**：
        - 加入 `lib/seo/locales.ts` 的 `editorialPaths`（`en` + `zh` 完整索引、其余 10 语种沿用站点既有 `noindex` + canonical 指向英文主版本规则，同步更新 `tests/seo.test.ts` 与 `app/sitemap.ts` 验证）；
        - 输出零报错 JSON-LD：`WebApplication` + `HowTo` + `FAQPage` + `VideoObject`（仅当存在真实可播放精选示例视频 URL 时输出 `VideoObject`，绝不伪造死链或假评分）。
        - 遵守 `tests/i18n-consistency.test.ts` 约束：新增文案放在独立模块/命名空间，不向 `common.json` / `NanoBananaVideo.json` 引入禁词。

---

## 二、技术设计与代码落点

### 1. 数据模型（Drizzle Schema + Migration）
在 `lib/db/schema.ts` 新增（或新建 `lib/db/ad-studio-schema.ts` 并在 `lib/db/schema.ts` 导出）两张表，并生成 Drizzle migration SQL：

- **`ad_projects`**：
  - `id` (uuid PK), `userId` (uuid FK → `user.id`, indexed), `title` (text), `status` (`draft | planning | generating | ready | exporting | completed | failed`),
  - `targetDurationSeconds` (integer, check `15..120`), `endCardSeconds` (integer, default 4, `0..4`), `aspectRatio` (`9:16 | 16:9`), `resolution` (`360p | 720p | 1080p`), `language` (varchar),
  - `productProfileJson` (jsonb：商品图 R2 URLs、已确认卖点、品牌名、价格/促销、CTA、视觉识别摘要，严格区分已确认事实与未填写项),
  - `storyboardJson` (jsonb：分镜列表，每项含 `shotId`, `order`, `durationSeconds (3..15)`, `generationType`, `prompt`, `beats[]`, `subtitleText`, `referenceImageUrls[]`, `fingerprint`, `selectedAssetId`, `versions[]`, `stale`),
  - `timelineConfigJson` (jsonb：BGM 预置轨、字幕样式与 9:16 安全区配置、片尾配置),
  - `exportCount` (integer default 0), `latestExportUrl` (text), `parentProjectId` (uuid nullable，用于变体派生),
  - `createdAt`, `updatedAt`。
- **`ad_jobs`**：
  - `id` (uuid PK), `projectId` (uuid FK → `ad_projects.id`), `userId` (uuid FK → `user.id`),
  - `kind` (`shot_video | scene_image | export_compose`), `targetKey` (text，如 `shot:<shotId>` / `export:<hash>`),
  - `provider` (`kie | apimart | fal`), `providerModel` (text), `providerTaskId` (text nullable, unique where not null),
  - `status` (`queued | submitting | running | persisting | succeeded | failed | canceled`),
  - `idempotencyKey` (text unique not null — 永久防重复扣费/重复提交，突破 5 分钟窗口),
  - `creditsCharged` (integer default 0), `creditLogId` (uuid nullable FK → `credit_logs.id`), `refunded` (boolean default false),
  - `inputJson` (jsonb), `resultJson` (jsonb：R2 URL、时长、分辨率、错误信息),
  - `attemptCount` (integer default 0), `lastError` (text), `startedAt`, `completedAt`, `createdAt`, `updatedAt`。
  - 索引：`(userId, createdAt)`, `(projectId, kind, targetKey)`, `(status, updatedAt)`（供 Cron 快速扫描）、活动任务局部唯一索引（防同一 `(projectId, kind, targetKey)` 并发重复提交）。

### 2. 核心领域模块（`lib/ad-studio/`）
- `lib/ad-studio/duration.ts`：**15–120s 自由时长拆镜与规范化算法**（纯函数，全量单测覆盖所有边界：15, 16, 17, 23, 30, 45, 60, 75, 90, 119, 120 秒；支持 `endCardSeconds = 0..4`、Omni 1.2 `3..15s` 与首尾帧 `3..10s` 约束、积分汇总 `estimateAdCredits()`）。
- `lib/ad-studio/planner.ts`：基于 `lib/ai-model-factory.ts`（**禁止**再使用 `:free` 模型，默认 `google/gemini-2.5-flash` via OpenRouter，支持 `GOOGLE_GENERATIVE_AI_API_KEY` 备选）+ Vercel AI SDK `generateObject` + Zod 严格输出商品识别与分镜剧本；内建事实护栏（禁止编造价格/折扣/认证）与时长规范化兜底。
- `lib/ad-studio/credits.ts`：基于现有 `usage` 行锁与 `credit_logs`（保留原 `sub` / `oneTime` 扣款桶记录与精确原桶退回），增加基于 `ad_jobs.idempotencyKey` 的永久幂等保护，确保并发双击只扣一次、失败自动原桶退回且永不重复退款。
- `lib/ad-studio/providers/`：
  - `kie-video.ts`：复用 `lib/kie/client.ts` + `lib/kie/omni.ts`（放宽 `validImage` 允许 `ad-studio/{userId}/` R2 路径；显式传 `generationType`，避免 2 张参考图误判为首尾帧）；
  - `fal-compose.ts`：封装 Fal Queue API（`fal-ai/ffmpeg-api/compose`），支持分段视频拼接、去除原声、统一预置 BGM、透明 PNG 字幕/品牌片尾合成（基于仓库已装的 `sharp` 生成 9:16/16:9 清晰片尾与字幕叠层 PNG），结果自动持久化转存 R2；
  - `r2-persist.ts`：服务端拉取上游临时结果并流式上传至 R2（`ad-studio/{userId}/{projectId}/...`），不依赖过期临时 URL。
- `lib/ad-studio/reconcile.ts`：状态机推进与对账引擎（Webhook 回调、轮询 GET、Cron POST 共用同一套幂等收敛函数；严格遵守 `docs/kie-omni.md` 纪律：已拿到上游 `providerTaskId` 绝不自动重发，超时未拿到 `providerTaskId` 立刻退款，超时已提交状态走对账查询）。
- `lib/ad-studio/variants.ts`：同项目变体派生（深度克隆项目结构、复用已完成分镜 R2 资产，支持「换开头 1 镜」或「改价格/CTA 零视频积分重导」）。

### 3. API 路由（`app/api/ad-studio/` & `app/api/cron/reconcile-ads/`）
- `POST /api/ad-studio/upload-url`：预签名 R2 直传（限制图片格式/大小，前缀 `ad-studio/{userId}/`）
- `GET / POST /api/ad-studio/projects`：列出 / 新建广告项目
- `GET / PATCH / DELETE /api/ad-studio/projects/[id]`：读取 / 编辑分镜与时间轴配置（含 `fingerprint` 变更检测：改字幕/片尾/BGM 不标视频 `stale`；改单镜 prompt 只标该镜 `stale`）
- `POST /api/ad-studio/projects/[id]/plan`：AI 识图 + 按 `targetDurationSeconds (15–120)` 自动拆镜生成剧本（受用户频控保护）
- `POST /api/ad-studio/projects/[id]/shots/[shotId]/generate`：单镜生成 / 重做（强校验 `Idempotency-Key`、余额、并发、权限）
- `POST /api/ad-studio/projects/[id]/generate-batch`：批量生成未完成分镜（服务端并发上限 3、逐镜事务扣费、余额不足时优雅截断且账目平齐）
- `POST /api/ad-studio/projects/[id]/export`：发起云端 MP4 合成（Fal `compose` + 透明 PNG 字幕/片尾 + 预置 BGM，完成后持久化 R2）
- `POST /api/ad-studio/projects/[id]/variant`：一键派生变体项目（复用已完成分镜）
- `GET /api/ad-studio/jobs/[id]`：查询并实时收敛单任务状态
- `POST /api/ad-studio/jobs/[id]/callback`：接收上游 Webhook（HMAC token 验签，始终反查上游权威状态再结算）
- `GET / POST /api/cron/reconcile-ads`：平台无关定时对账入口（仿 `nexty.dev` `app/api/cron/credits/route.ts`）

### 4. 前端页面与组件（超级工具页 V2.0）
- 路由：`app/[locale]/(basic-layout)/ai-commercial-generator/page.tsx`（Server Component，保证 100% SSR 渲染核心文案、SEO Meta、JSON-LD、`editorialPaths` 注册）
- 组件（`components/ad-studio/`）：
  - `AdStudioWorkspace.tsx`（客户端交互工作台：第一屏工具表单 + 15–120s 自由时长滑杆/数字框 + 自动拆镜列表 + 单镜试跑/批量生成/重做/版本切换 + Remotion 实时预览与 9:16 安全区参考线 + 导出下载 + 变体派生；登录后可收起下方营销图文保持同 URL）
  - `DurationSlider.tsx`（15–120s 无级整数滑杆 + 数字输入 + 快捷填充 + 实时展示预计分镜数与积分拆分）
  - `CommercialPreviewPlayer.tsx`（复用 `components/remotion/VideoComposition.tsx` & `PreviewPlayer.tsx`，新增品牌片尾卡 + 9:16 TikTok/Reels 安全区参考线开关）
  - `CommercialLandingSections.tsx`（SSR 静态营销与知识区块：精选示例画廊、4 步怎么用、15–120s 时长×分镜对照表、5 大电商场景、UGC 对比表、8–10 问 FAQ、双向内链与定价引导）
- 设计与可用性规范：遵循 `frontend-design` / `design-taste-frontend` / `impeccable` / `web-design-guidelines`，保证 1440px 桌面端与 390px 移动端零横向滚动、表单与状态反馈清晰、去通用 AI 模板味。

---

## 三、测试环境与凭据指引（严禁泄漏或提交密钥）

以下凭据路径均已登记于 Multica 工具库，测试时仅在进程内存加载，**严禁**写入代码、日志、Git 提交、Issue 或聊天输出：
- `FAL_KEY`：`/Users/jing/web/fa/.env.ml`（纯密钥 bare key，不可 `source`，见 SID-843）
- `KIE_API_KEY`：`/Users/jing/web/kai/.env`（纯密钥 bare key，见 SID-677）
- `OPENROUTER_API_KEY`：`/Users/jing/web/op/.env.op`（见 SID-848）
- `APIMART_API_KEY`（备选）：`/Users/jing/web/apimark/.env`（参考 `aifruit`）
- `GH_TOKEN`：`/Users/jing/.config/multica/github.env`（见 SID-638）
- **测试数据库**：使用本机独立空 PostgreSQL 库（库名 `omni_*` 或 `test_*`，参考 `docs/kie-omni.md`），通过 `DATABASE_URL` & `VIDEO_TEST_DATABASE_URL` 运行 `drizzle-kit push` 和测试；**严禁连接或写入生产数据库**。
- **真实上游联调预算控制**：自动化单测/集成测试必须 100% Mock 外部 API；在全部自动化测试通过后，仅执行 **1 组小额真实端到端冒烟**（使用 1 张无版权商品图 + 360p/720p 短时长如 15–18s，验证真实 OpenRouter 分镜 + Kie Omni 1.2 出片 + Fal `compose` 合成输出可播放 MP4），记录 `ffprobe` 参数、真实耗时与估算上游花费，**严禁批量刷付费接口**。

---

## 四、分步执行里程碑

1. **M1 · 数据层 + 15–120s 拆镜引擎 + 计费状态机**：Schema & Migration、`duration.ts`、`credits.ts`、`reconcile.ts`、`app/api/cron/reconcile-ads/route.ts` 及对应单测/DB 测试。
2. **M2 · 剧本规划 + Provider 适配 + 全套 API**：`planner.ts`、`kie-video.ts`、`fal-compose.ts`、`r2-persist.ts`、`variants.ts` 及 `app/api/ad-studio/**`。
3. **M3 · 超级工具页 V2.0 前端 + Remotion 预览 + 双向内链与 SEO**：`/ai-commercial-generator` SSR 页面、工作台、时长滑杆、精选画廊/对照表/FAQ/JSON-LD、内链、Sitemap 与 `tests/seo.test.ts` 更新。
4. **M4 · 全量测试 + 真实冒烟 + 浏览器可视化验证**：跑通全部测试 Case、`tsc --noEmit`、`pnpm build`，并在本地开发服务中用浏览器验证 1440px 与 390px 渲染、SSR 源码与真实成片结果。

---

## 五、完整测试用例矩阵（Test Cases — 交付前须逐项执行并回报实测结果）

### A. 时长拆分与积分计算单测（`tests/ad-studio-duration.test.ts`）
- **TC-01**：遍历 `15..120` 每一个整数总时长（含 `endCardSeconds = 0` 与 `4`），断言每段 `3 <= d_i <= 15` 且 `sum(d_i) + endCardSeconds === totalSeconds`。
- **TC-02**：首尾帧模式约束下，断言每段严格 `3 <= d_i <= 10` 且总时长守恒。
- **TC-03**：非法时长（`<15`、`>120`、小数、`NaN`）全部被 Zod 与领域函数拒绝（返回 400）。
- **TC-04**：积分估算函数与 `calculateVideoCredits` 完全一致；确认 `WELCOME_BONUS_CREDITS` 仍为 `25`，无任何额外赠送逻辑。
- **TC-05**：变更感知（`fingerprint`）：仅修改字幕/BGM/片尾价格时，已有分镜视频不标记 `stale`；修改单镜 prompt 时仅该镜标 `stale`。

### B. 数据库、计费幂等与对账集成测试（`tests/ad-studio-reconcile.test.ts`，独立测试 PG 库 + Mock Provider）
- **TC-06（并发防重扣）**：对同一 `(projectId, shotId)` 使用相同/并发请求触发 10 次生成 → 仅创建 1 条 `ad_jobs`，`credit_logs` 仅扣费 1 次。
- **TC-07（跨窗口永久幂等）**：突破 5 分钟窗口后重复携带同一 `idempotencyKey` 提交 → 拒绝重复扣费。
- **TC-08（精确原桶退款）**：用户同时拥有订阅积分与一次性积分，任务扣款跨两个桶后上游失败 → 退款精确按原比例退回两桶，且重复触发失败回调/对账不会二次退款。
- **TC-09（乱序/过期回调保护）**：已成功任务后到达失败回调、或旧版本回调到达 → 不覆盖用户已选版本、不触发误退款。
- **TC-10（批量生成余额不足）**：批量生成 5 镜但余额仅够 2 镜 → 前 2 镜正常扣费入队，后 3 镜明确返回余额不足，账本总和严格平齐。
- **TC-11（跨用户隔离）**：用户 B 访问/修改/触发/导出用户 A 的项目或任务 → 全部返回 403/404。
- **TC-12（非 Vercel Cron 鉴权与收敛）**：
  - `GET /api/cron/reconcile-ads` 返回 200 `{ ok: true, status: "healthy" }`；
  - `POST /api/cron/reconcile-ads` 无 Token / 错 Token 返回 401；
  - 携带正确 `Bearer CRON_SECRET` 返回 200 并推进卡住的 `running` 任务至终态（成功入 R2 或失败原桶退款）。

### C. Provider 适配与合成逻辑测试（`tests/ad-studio-providers.test.ts`）
- **TC-13**：传入 2 张商品参考图调用 Omni 1.2 适配层时，显式传递 `generationType: "REFERENCE_2_VIDEO"`，不被误判为首尾帧。
- **TC-14**：Fal `compose` 请求构造校验：多段视频时间轴拼接顺序、`muted` 去原声、BGM 铺轨、片尾 PNG 与字幕叠层时间对齐。
- **TC-15**：LLM 输出异常（如返回某镜时长为 `20s` 或总和不等于用户目标时长）时，`planner.ts` 自动规范化修复为合法 Omni 1.2 分镜，不向 Kie 发非法参数。

### D. 超级工具页 V2.0 SEO & 既有回归测试（`tests/seo.test.ts` & `tests/i18n-consistency.test.ts`）
- **TC-16（SSR 源码核验）**：`curl` 获取 `/ai-commercial-generator` 与 `/zh/ai-commercial-generator` HTML，源码直接包含唯一 `<h1>AI Commercial Generator</h1>`、表单文案、时长对照表、场景用例、对比表、FAQ 原文及合法 JSON-LD（`WebApplication`、`HowTo`、`FAQPage`）。
- **TC-17（Metadata & Sitemap & 内链）**：Title ≤ 60 字符含主词、canonical 自指、`index, follow`、已进入 `sitemap.xml`；其他 10 语种 `noindex` + canonical 指向英文主版本；`/nano-banana-video-generator` 主词与 Title 保持不变；双向内链存在；无 UGC 结果独立可索引页。
- **TC-18（全站回归）**：`pnpm test:video`、`pnpm test:credits`、`npx tsc --noEmit`、`pnpm build` 全部通过，零回归。

### E. 浏览器可视化与真实端到端冒烟验收
- **TC-19（桌面 1440px & 移动 390px）**：首屏直接可见完整工具表单（非跳转 CTA），390px 移动端 15–120s 时长滑杆可顺畅拖动、无横向滚动条、无布局遮挡，保留桌面端与移动端截图。
- **TC-20（前后台同 URL）**：未登录展示完整图文 + 表单；登录后保持同一 `/ai-commercial-generator` URL 进入工作台且支持收起下方图文。
- **TC-21（真实小额端到端冒烟）**：使用本地工具库凭据加载测试环境，上传商品图 → 选自定义时长（如 16s 或 18s，验证非固定三档）→ 真实调用 OpenRouter 生成分镜 → 真实调用 Kie Omni 1.2 生成分镜视频 → 真实调用 Fal `compose` 合成输出完整 MP4 → 使用 `ffprobe` 校验编码（H.264 + AAC）、分辨率、时长误差 ≤ ±0.5s，并保留真实成片供群内验收。
