# 个人成长教练 Agent — 技术实现步骤

> 配套文档：[ARCHITECTURE.md](ARCHITECTURE.md) 讲「为什么 / 是什么」，本文讲「怎么做」。
> 代码全部由你自己敲，本文只给技术结构、顺序和验收标准，不代写。

## 三个铁律（卡住就回来看）

1. **先纵向切片，别横向铺。** 先打通「目标管理 → 晚间一问 → 日小结」这条最小链路，再补晨间、周、月。别一上来把 7 张表和所有页面全做完美。
2. **卡点超时约 1 小时。** 某一步卡住超过约 1 小时，先用最简方案（写死、硬编码）绕过往下走，骨架跑通后再回头补。**跑通全链路 > 每步完美。**
3. **不会的先查官方文档，别啃 LangGraph。** 第一版用不上 LangGraph，学了是沉没成本。DeepSeek 一个 `fetch` 就够。

## 技术栈定案

| 项 | 选型 | 说明 |
|---|---|---|
| 框架 | Next.js (App Router) + TypeScript | 页面 + API Route 即后端，一种语言 |
| 样式 | Tailwind | 可自选 |
| 数据 | SQLite + better-sqlite3 | 单用户本地，JSON 列直接存对象；想类型安全再换 Prisma |
| LLM | DeepSeek，`fetch` 调 OpenAI 兼容接口 | `https://api.deepseek.com/v1`，key 放 `.env.local` |
| 定时 | node-cron（先手动按钮兜底） | MVP 用「固定时间打开页面」代替真推送 |

## 建议项目结构

```
app/
  page.tsx            首页 / 今日仪表盘
  onboarding/         首次问卷
  goals/              目标管理
  morning/            晨间计划
  evening/            晚间采集
  weekly/             周复盘
  monthly/            月复盘
  api/
    goals/route.ts    目标 CRUD
    checkin/route.ts  晚间提交 + 日小结（周日/月末额外生成周/月回顾并触发画像整理）
    plan/route.ts     晨间计划生成
    reflect/route.ts  周 / 月复盘
lib/
  db.ts               SQLite 连接 + 建表
  seed.ts             种子目标
  llm.ts              DeepSeek 调用封装
  prompts.ts          各场景 prompt 模板
  profile.ts          画像读写 / 检索
  profile-facts.ts    facts 周/月合并的纯逻辑（可单测）
  profile-consolidate.ts 周/月整理任务（由周/月回顾触发 + 手动按钮）
  review-day.ts       判定今天要不要做周/月回顾（月末优先）
  capacity.ts         精力容量计算
.env.local            DEEPSEEK_API_KEY（务必 .gitignore）
```

## 分阶段实现步骤

### 阶段 0 · 环境与工具

- **0.1** 学 Next.js App Router 基础：路由、Route Handler、客户端 vs 服务端组件。官方交互式教程（nextjs.org/learn）即可。
- **0.2** `create-next-app` 起脚手架（TypeScript + Tailwind），跑通 `npm run dev`。
- **0.3** 装 `better-sqlite3`，建 `lib/db.ts` 负责连接和建表。
- **0.4** 写最小脚本验证 DeepSeek 能调通：`fetch` 指向 `https://api.deepseek.com/v1/chat/completions`，key 从 `.env.local` 读，**不要硬编码**。
- ✅ 完成标志：脚手架能跑、能打印一条 DeepSeek 返回。

### 阶段 1 · 数据层（先建表）

- **1.1** 在 `lib/db.ts` 建 6 张表：`goals / goal_events / daily_log / plans / reflections / profile`，字段见 ARCHITECTURE.md「四、数据模型」。
- **1.2** 写 `lib/seed.ts`：插入 3 个种子目标（睡眠 / 运动 / 学习），每个带 `track_questions`。
- ✅ 完成标志：用 sqlite3 CLI 能查到 6 张表和 3 个种子目标。

### 阶段 2 · 目标管理页（先做最简 CRUD）

- **2.1** `app/goals/` 列表页：读 active goals 展示。
- **2.2** 新增表单：title / description / why / priority / track_questions。
- **2.3** 编辑 / 暂停 / 完成 / 归档，每次变更写一条 `goal_events`。
- **2.4** 「换目标」引导：一句「为什么换 / 旧目标学到啥」→ 存 `goal_events`（防目标漂移）。
- ✅ 完成标志：增删改归档后，页面和 DB 一致。

### 阶段 3 · onboarding

- **3.1** 首次进入判断：`profile` 无初始化标记 → 走 onboarding 问卷（目标身份 / 精力节律 / 历史成败模式）。
- **3.2** 问卷结果写 `profile`，打完成标记。
- ✅ 完成标志：走一遍 onboarding，`profile` 和 3 个种子目标都在。

### 阶段 4 · 晚间采集 + 日小结（核心闭环的一半）

- **4.1** `app/evening/`：读 active goals → 动态生成问题（各 goal 的 `track_questions` + 通用：精力分 / 今日小胜 / 卡点）。
- **4.2** 提交：写 `daily_log`（energy / free_text / `goal_metrics` JSON / `submitted_at`），一天只允许提交一次。
- **4.3** 调 DeepSeek 生成「今日小结」= **回放 → 客观 gap → 下一步**。
- **4.4** 展示小结，存 `reflections(type=daily)`。
- ✅ 完成标志：走一遍晚间 check-in，三张表都写入、小结正常生成。

### 阶段 5 · 晨间计划（核心闭环另一半）

- **5.1** `app/morning/`：读昨日 `daily_log` + active goals + 简单容量上限（先用写死值 / 简单规则）。
- **5.2** 调 DeepSeek 生成「今日计划」（每 goal 最多 1 动作）。
- **5.3** 展示；可把某条标记为「承诺任务」：`task_type=commitment` + if-then 触发器 + 自选赌注。
- ✅ 完成标志：能生成今日计划并标记承诺任务，存 `plans`。

### 阶段 6 · 画像整理（周 / 月）

- **6.1** 日回顾提交只落 `daily_log` + 一条 `reflections(type='daily')`，不触发画像整理。
- **6.2** 周日提交时额外生成周回顾；月末最后一天额外生成月回顾（月末优先于周日）。一次提交落两条 `reflections`（daily + weekly/month），周/月回顾的补充文字只进 `reflections`，不写 `daily_log`。
- **6.3** 周任务（`lib/profile-facts.ts` 的 `weeklyMerge`）：读本周（周一至今）的日小结，提炼主题（≥2 天），只增量：新增、累加计数、冲突标 `disputed`，永不删除。
- **6.4** 月任务（`monthlyMerge`）：读本月（1 号至今）日小结 + 原始 `daily_log`，做冲突裁决（次数优先，平局取最近，都只有 1 次则都退休）、覆盖（新结论 ≥3 次才能顶掉旧结论）、active 上限 15。本月没被提取到的旧条目，对照最近 3 个月的月度总结，都没提到才退休（`protectedIds` 保护）。
- **6.5** 触发：周回顾提交 → `after()` 跑 weekly；月回顾提交 → `after()` 跑 monthly；画像页也可手动「整理本周 / 本月」。
- **6.6** 生成小结 / 计划时，把 active facts 注入 prompt。
- ✅ 完成标志：提交周/月回顾后，`profile_facts` 按规则增量更新，且 prompt 里带上了画像。

### 阶段 7 · 周复盘

- **7.1** `app/weekly/`：JS 里按 goal 聚合近 7 天 `goal_metrics`。
- **7.2** 调 LLM 生成「周输出」：叙事性回放 + 产出 vs 目标 + 精力趋势 + 坚持度，附 1-2 个反思问题。
- **7.3** 生成下周计划（含容量约束）。
- **7.4** 记 `user_reaction` 校准画像。
- ✅ 完成标志：seed 7 天数据能触发周复盘。

### 阶段 8 · 精力容量建模

- **8.1** `lib/capacity.ts`：滚动算「实际完成 / 计划」比值 + energy 均值。
- **8.2** 用它自动约束计划条数。
- ✅ 完成标志：有数据后计划条数被上限压住。

### 阶段 9 · 月复盘

- **9.1** `app/monthly/`：汇总 4 周 → 月状态 + 目标调整建议。
- ✅ 完成标志：seed 4 周数据能触发月复盘。

### 阶段 10 · 打磨 + 走自测清单

- **10.1** 断档不惩罚、微小胜利、承诺任务赌注执行落地。
- **10.2** 完整走一遍 ARCHITECTURE.md「十一、自测清单」6 条。
- ✅ 完成标志：6 条验收全过。

### 阶段 11 ·（可选）M4

- 真推送（Telegram / macOS 通知）、LangGraph 多步周复盘、Apple Health 睡眠数据 —— 稳定后再做。

## 每个阶段都要做的两件事

1. **提交前先手动点一遍页面**，确认数据真的落进了 SQLite（用 sqlite3 CLI 或一个小查询页）。
2. **跑通就 commit**（如果已 `git init`），别攒一大堆改动一起提交，回滚都难。

## 学习资源（官方优先）

- Next.js：`nextjs.org/learn`（App Router 交互式教程）
- better-sqlite3：`github.com/WiseLibs/better-sqlite3`
- DeepSeek API：`platform.deepseek.com/docs`（OpenAI 兼容接口）
- Tailwind：`tailwindcss.com/docs`

## 开始前最后一件安全事

把 `setting.json` 里的明文 DeepSeek key 挪到 `.env.local`（并 `.gitignore`），别让 key 进 git。
