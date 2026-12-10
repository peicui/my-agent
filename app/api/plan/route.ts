import db from "@/lib/db";
import { randomUUID } from "node:crypto";
import { localDate } from "@/lib/history";
import { nowLocal } from "@/lib/time";
import { getMorningWindow } from "@/lib/morning-window";

type Task = {
  id: string;
  goal_id: string | null;
  goal_title: string;
  task: string;
  done: boolean;
};

// 返回某天的计划（默认今天），含生成时存档的 AI 评估
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date") ?? localDate(0);

  const plan = db
    .prepare("SELECT * FROM plans WHERE date = ? AND type = 'day' ORDER BY created_at DESC LIMIT 1")
    .get(date) as
    | { id: string; items: string; suggestion: string; evaluation: string }
    | undefined;

  if (!plan) return Response.json({ plan: null, window: getMorningWindow(false) });

  return Response.json({
    plan: {
      id: plan.id,
      items: JSON.parse(plan.items || "[]"),
      suggestion: plan.suggestion || "",
      evaluation: plan.evaluation || "",
    },
    window: getMorningWindow(true),
  });
}

// 确认生成计划：把草稿 + AI 评估写成今天的正式计划。
// 规则：必须在 6:00–9:00 内、当天还没有计划、且已经做过 AI 评估。
export async function POST(request: Request) {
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

  let body: {
    suggestion?: unknown;
    evaluation?: unknown;
    items?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "请求格式错误", window }, { status: 400 });
  }

  const evaluation = String(body.evaluation ?? "").trim();
  if (!evaluation) {
    return Response.json(
      { error: "还没有 AI 评估。请先让 AI 评估计划，再生成。", window },
      { status: 400 }
    );
  }

  const suggestion = String(body.suggestion ?? "");
  const rawItems = Array.isArray(body.items)
    ? (body.items as Array<{ goal_title?: unknown; task?: unknown }>)
    : [];

  const goals = db
    .prepare("SELECT id, title FROM goals WHERE status = 'active'")
    .all() as Array<{ id: string; title: string }>;

  // 服务端重新组装任务，不直接信任客户端传来的 id
  const items: Task[] = rawItems
    .map((t) => ({
      goal_title: String(t?.goal_title ?? "").trim(),
      task: String(t?.task ?? "").trim(),
    }))
    .filter((t) => t.task)
    .map((t) => ({
      id: randomUUID(),
      goal_id: goals.find((g) => g.title === t.goal_title)?.id ?? null,
      goal_title: t.goal_title || "未分类",
      task: t.task,
      done: false,
    }));

  if (!items.length) {
    return Response.json({ error: "计划里没有任何任务，不能生成。", window }, { status: 400 });
  }

  const capacity = goals.length;
  const planId = randomUUID();
  db.prepare(
    "INSERT INTO plans (id, date, type, items, suggestion, evaluation, capacity_limit, completion, created_at) VALUES (?, ?, 'day', ?, ?, ?, ?, '{}', ?)"
  ).run(planId, today, JSON.stringify(items), suggestion, evaluation, capacity, nowLocal());

  return Response.json({
    plan: { id: planId, items, suggestion, evaluation },
    capacity,
    date: today,
    window: getMorningWindow(true),
  });
}
