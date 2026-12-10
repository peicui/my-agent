# 个人成长教练 Agent

一个单用户、本地优先的个人成长教练：把每天的想法和目标完成情况记下来，由 AI 回放给你看，并基于记录给出相对公正的反馈。

核心不是聊天机器人，而是**外置记忆 + 公正镜像**：

- **外置记忆** —— 做过的事、想过的念头不会因为忘记而消失，随时可以回看。
- **公正镜像** —— AI 拿着你过去的真实记录来评价今天，而不是陪着你自我感觉良好。

## 功能

- **晨间计划**：根据精力、目标和近期状态生成当日计划，带 `if-then` 触发器。
- **晚间采集**：一个精力分 + 一段自由记录 + 各目标的关键指标，一次提交完成。
- **三级反思**：日小结 / 周复盘 / 月复盘，全部只追加、不覆盖。
- **动态目标层**：目标可增删改、暂停、归档、调优先级；所有页面由「当前活跃目标」运行时派生。
- **用户画像**：每晚由 LLM 从记录中抽取长期模式，增量合并，不推翻已有结论。
- **精力容量建模**：根据历史完成率估算每天能承载多少任务，给计划设上限。
- **教练对话**：多轮 ReAct 的陪伴型 Agent，可主动调用工具读取你的真实数据。

## 技术栈

| 层 | 选型 |
|---|---|
| 框架 | Next.js 16（App Router）+ React 19 |
| 语言 | TypeScript |
| 样式 | Tailwind CSS 4 |
| 数据 | SQLite（better-sqlite3），单文件、无独立数据库服务 |
| LLM | DeepSeek（经 `@langchain/deepseek`），结构化输出用 zod 约束 |
| Agent | LangChain / LangGraph |

## 快速开始

> **需要 Node 22。** 仓库根目录有 `.nvmrc`。Node 20 下 `next build` 会 SIGSEGV。

```bash
nvm use                 # 或自行安装 Node 22
pnpm install

cp .env.example .env.local
# 编辑 .env.local，填入 DEEPSEEK_API_KEY

pnpm dev
```

打开 <http://localhost:3000>。

首次启动会自动建表并写入种子数据；数据库文件是根目录下的 `data.db`。

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 是 | DeepSeek 的 API Key，缺失时只有 LLM 相关功能不可用 |
| `DEEPSEEK_BASE_URL` | 否 | 自定义 DeepSeek 兼容接口地址 |

## 目录结构

```
app/               页面 + API Routes（即后端）
  morning/         晨间计划
  evening/         晚间采集
  goals/           目标管理
  profile/         用户画像
  api/             REST 接口
components/        前端组件
lib/
  chat.ts          唯一的 LLM 出口（单轮 / 结构化）
  agents/          多轮 ReAct Agent
  db.ts            SQLite 连接与建表
  prompts.ts       提示词
scripts/           数据脚本（含演示数据生成）
```

## 文档

- [ARCHITECTURE.md](ARCHITECTURE.md) —— 为什么这么做：设计判断、数据模型、演进路径
- [IMPLEMENTATION.md](IMPLEMENTATION.md) —— 怎么落地：技术选型、实现顺序、验收标准

## 数据与隐私

本项目是单用户、本地优先的：数据全部存在 `data.db`，不上传任何服务器（LLM 调用除外）。

`data.db`、`data.db-wal`、`data.db-shm`、`.env.local` 都已加入 `.gitignore`。**提交前请确认它们没有进入暂存区**，真实日记内容不要推到公开仓库。需要演示数据时用 `scripts/seed-demo.mjs` 生成。
