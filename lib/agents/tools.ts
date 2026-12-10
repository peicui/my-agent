// agent 共用的 tools：模型能主动查的数据。
// coach（晨间计划）和 companion（对话教练）都从这里取，避免两套实现各查各的。

import { tool } from "langchain";
import { z } from "zod";
import db from "@/lib/db";
import { getFacts, factsToText, getVision } from "@/lib/profile";
import { getRecentHistory, localDate } from "@/lib/history";
import { getCompletionStats } from "@/lib/stats";

export const getActiveGoalsTool = tool(
  async () => {
    const goals = db
      .prepare(
        "SELECT id, title, why, track_questions, priority FROM goals WHERE status = 'active' ORDER BY priority DESC"
      )
      .all();
    if (!goals.length) return "（用户还没有设置任何活跃目标）";
    return JSON.stringify(goals);
  },
  {
    name: "get_active_goals",
    description: "获取用户当前所有活跃目标（标题、动机、跟踪问题）。",
    schema: z.object({}),
  }
);

export const getRecentHistoryTool = tool(
  async ({ days }: { days: number }) => {
    return getRecentHistory(days) || "（最近没有记录）";
  },
  {
    name: "get_recent_history",
    description: "检索用户最近 N 天的精力分和自由记录，用来判断近期状态和节奏。",
    schema: z.object({
      days: z.number().int().min(1).max(30).default(7),
    }),
  }
);

export const getGoalProgressTool = tool(
  async ({ goal_title }: { goal_title: string }) => {
    const goal = db
      .prepare("SELECT id, title, track_questions FROM goals WHERE title = ? AND status = 'active'")
      .get(goal_title) as { id: string; title: string; track_questions: string } | undefined;
    if (!goal) return `（没有名为「${goal_title}」的活跃目标）`;

    const logs = db
      .prepare(
        "SELECT date, goal_metrics FROM daily_log WHERE goal_metrics LIKE ? ORDER BY date DESC LIMIT 7"
      )
      .all(`%${goal.id}%`) as Array<{ date: string; goal_metrics: string }>;

    if (!logs.length)
      return `（「${goal.title}」还没有历史进展数据，跟踪问题是：${goal.track_questions}）`;
    return JSON.stringify({ goal: goal.title, track_questions: goal.track_questions, recent: logs });
  },
  {
    name: "get_goal_progress",
    description: "查看某个具体目标最近 7 天的进展记录。需要看单个目标细节时调用。",
    schema: z.object({
      goal_title: z.string().describe("目标的标题，必须与活跃目标列表中的名称一致"),
    }),
  }
);

export const getProfileFactsTool = tool(
  async () => factsToText(getFacts()) || "（暂无长期画像）",
  {
    name: "get_profile_facts",
    description: "获取用户的长期画像：系统观察到的稳定习惯与行为模式。",
    schema: z.object({}),
  }
);

export const getVisionTool = tool(
  async () => getVision() || "（用户还没填写长期愿景）",
  {
    name: "get_vision",
    description: "获取用户的长期愿景（我是谁、想成为什么样的人、长期愿望）。",
    schema: z.object({}),
  }
);

export const getCompletionStatsTool = tool(
  async ({ range }: { range: "week" | "month" }) => {
    const { stats } = getCompletionStats(range, 0);
    const planned = stats.filter((s) => s.total > 0);
    const totalTasks = planned.reduce((n, s) => n + s.total, 0);
    const doneTasks = planned.reduce((n, s) => n + s.done, 0);
    const today = stats[stats.length - 1];

    return JSON.stringify({
      周期: range === "month" ? "最近30天" : "最近7天",
      有计划的天数: planned.length,
      总任务数: totalTasks,
      完成任务数: doneTasks,
      整体完成率: totalTasks ? `${doneTasks}/${totalTasks}（${Math.round((doneTasks / totalTasks) * 100)}%）` : "无数据",
      今天: today ? { 日期: today.date, 完成: `${today.done}/${today.total}` } : null,
      每日明细: stats
        .filter((s) => s.total > 0)
        .map((s) => `${s.date} ${s.done}/${s.total}`),
    });
  },
  {
    name: "get_completion_stats",
    description:
      "获取用户最近 7 天或 30 天的计划完成度（总任务数、完成数、整体完成率、每日明细）。回答「最近做得怎么样」「完成度」类问题时必须调用。",
    schema: z.object({
      range: z.enum(["week", "month"]).default("week").describe("week=最近7天，month=最近30天"),
    }),
  }
);

export const getRecentReflectionsTool = tool(
  async ({ days }: { days: number }) => {
    const startDate = localDate(-(days - 1));
    const rows = db
      .prepare(
        "SELECT type, date, text FROM reflections WHERE date >= ? ORDER BY date DESC LIMIT 15"
      )
      .all(startDate) as Array<{ type: string; date: string; text: string }>;
    if (!rows.length) return "（最近没有生成过小结）";
    const label: Record<string, string> = {
      daily: "日小结",
      weekly: "周回顾",
      month: "月回顾",
      monthly: "月回顾",
    };
    return rows.map((r) => `【${r.date} ${label[r.type] ?? r.type}】${r.text}`).join("\n");
  },
  {
    name: "get_recent_reflections",
    description:
      "获取用户最近 N 天由系统生成的小结/复盘文本（每天做了什么、卡点、建议）。想了解用户近况的叙事时调用。",
    schema: z.object({
      days: z.number().int().min(1).max(30).default(7),
    }),
  }
);
