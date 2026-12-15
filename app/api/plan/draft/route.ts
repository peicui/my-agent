import db from "@/lib/db";
import { randomUUID } from "node:crypto";
import { generateStructured } from "@/lib/chat";
import { MorningPlanSchema, type MorningPlan } from "@/lib/schemas";
import { buildMorningPlanPrompt } from "@/lib/prompts";
import { getFacts, factsToText, getVision } from "@/lib/profile";
import { getRecentHistory, localDate } from "@/lib/history";
import { getMorningWindow } from "@/lib/morning-window";

type Task = {
  id: string;
  goal_id: string | null;
  goal_title: string;
  task: string;
  done: boolean;
};

// 生成「计划草稿」：不落库。用户可以评估它，确认后才会成为今天的正式计划。
export async function POST() {
  const today = localDate(0);

  const existingPlan = db
    .prepare("SELECT id FROM plans WHERE date = ? AND type = 'day' LIMIT 1")
    .get(today) as { id: string } | undefined;
  const window = getMorningWindow(Boolean(existingPlan));
  if (!window.canGenerate) {
    return Response.json(
      { error: window.message, reason: window.reason, window },
      { status: 403 }
    );
  }

  const goals = db
    .prepare("SELECT * FROM goals WHERE status = 'active'")
    .all() as Array<{ id: string; title: string; why: string }>;
  if (!goals.length) {
    return Response.json(
      { error: "还没有活跃目标，先去「目标管理」新增一个再生成计划。", window },
      { status: 400 }
    );
  }

  const yesterdayLog = db
    .prepare("SELECT * FROM daily_log WHERE date = ?")
    .get(localDate(-1)) as {
    energy: number | null;
    free_text: string | null;
    goal_metrics: string | null;
  } | undefined;

  // 区分「第一天使用」和「昨天只是没提交」：只要有过日记或更早的计划，就不是第一天
  const hasAnyHistory = Boolean(
    db.prepare("SELECT 1 FROM daily_log LIMIT 1").get() ||
      db.prepare("SELECT 1 FROM plans WHERE date < ? LIMIT 1").get(today)
  );

  const prompt = buildMorningPlanPrompt({
    date: today,
    goals,
    yesterday: yesterdayLog,
    hasAnyHistory,
    profileFacts: factsToText(getFacts()),
    vision: getVision(),
    history: getRecentHistory(7),
  });

  let plan: MorningPlan;
  try {
    plan = await generateStructured(MorningPlanSchema, prompt, { name: "morning_plan" });
  } catch (e) {
    // 原始错误可能是一长串 JSON 解析细节和文档链接，不适合直接展示
    console.error("[plan/draft] AI 生成计划失败：", e);
    return Response.json(
      {
        error: "AI 这次没有生成出可用的计划，请点「生成计划草稿」再试一次。",
        window,
      },
      { status: 502 }
    );
  }

  const items: Task[] = (plan.tasks ?? [])
    .filter((t) => t && t.task)
    .map((t) => ({
      id: randomUUID(),
      goal_id: goals.find((g) => g.title === t.goal_title)?.id ?? null,
      goal_title: t.goal_title ?? "未分类",
      task: t.task,
      done: false,
    }));

  if (!items.length) {
    return Response.json({ error: "AI 没有返回任何任务，请重试。", window }, { status: 502 });
  }

  return Response.json({
    draft: { suggestion: plan.suggestion ?? "", items },
    window,
  });
}
