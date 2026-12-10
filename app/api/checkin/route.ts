import db from "@/lib/db";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { generateText } from "@/lib/chat";
import {
  buildEveningSummaryPrompt,
  buildWeeklyReviewPrompt,
  buildMonthlyReviewPrompt,
  EFFORT_LABELS,
} from "@/lib/prompts";
import { getFacts, factsToText, getVision } from "@/lib/profile";
import { maybeRunProfileConsolidation } from "@/lib/profile-consolidate";
import { getRecentHistory } from "@/lib/history";
import { getReviewKind, startOfWeek, startOfMonth } from "@/lib/review-day";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function localDateTime(): string {
  const now = new Date();
  return `${localDate()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

type ReviewLog = {
  date: string;
  energy: number | null;
  free_text: string;
  goal_metrics: string;
};

/** 取 [start, end] 的每日记录（today 还没落库时由调用方补进去） */
function logsBetween(start: string, end: string): ReviewLog[] {
  return db
    .prepare(
      "SELECT date, energy, free_text, goal_metrics FROM daily_log WHERE date >= ? AND date <= ? ORDER BY date"
    )
    .all(start, end) as ReviewLog[];
}

type PlanItem = {
  id: string;
  goal_id: string | null;
  goal_title: string;
  task: string;
  done: boolean;
  effort?: string | null;
};

/** 今天是否已经提交过晚间反省：daily_log.submitted_at 有值就是提交过 */
function isSubmitted(date: string): boolean {
  const row = db.prepare("SELECT submitted_at FROM daily_log WHERE date = ?").get(date) as
    | { submitted_at: string | null }
    | undefined;
  return Boolean(row?.submitted_at);
}

// 页面进入时读状态：今天是否已完成、小结是什么、今晚是否有周/月回顾
export async function GET() {
  const date = localDate();
  const kind = getReviewKind();
  const reflection = db
    .prepare(
      "SELECT id, text, user_reaction FROM reflections WHERE date = ? AND type = 'daily' ORDER BY rowid DESC LIMIT 1"
    )
    .get(date) as { id: string; text: string; user_reaction: string | null } | undefined;
  const reviewType = kind === "weekly" ? "weekly" : kind === "monthly" ? "month" : null;
  const reviewReflection = reviewType
    ? (db
        .prepare(
          "SELECT id, text FROM reflections WHERE date = ? AND type = ? ORDER BY rowid DESC LIMIT 1"
        )
        .get(date, reviewType) as { id: string; text: string } | undefined)
    : undefined;
  const daily = db
    .prepare("SELECT energy, free_text, submitted_at FROM daily_log WHERE date = ?")
    .get(date) as { energy: number | null; free_text: string; submitted_at: string | null } | undefined;

  return Response.json({
    submitted: Boolean(daily?.submitted_at),
    summary: reflection?.text ?? "",
    reflection_id: reflection?.id ?? null,
    reaction: reflection?.user_reaction ?? null,
    energy: daily?.energy ?? null,
    free_text: daily?.free_text ?? "",
    review_kind: kind,
    review_summary: reviewReflection?.text ?? "",
    review_reflection_id: reviewReflection?.id ?? null,
  });
}

class AlreadySubmittedError extends Error {}

export async function POST(request: Request) {
  const date = localDate();

  // 一天只能提交一次
  if (isSubmitted(date)) {
    return Response.json(
      { error: "今天已经提交过晚间反省了，一天只能提交一次。", submitted: true },
      { status: 409 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const kind = getReviewKind();
  const reviewText = String(body.review_text ?? "");

  const energy = Number(body.energy);
  if (!Number.isInteger(energy) || energy < 1 || energy > 5) {
    return Response.json({ error: "精力分必须是 1–5 的整数。" }, { status: 400 });
  }
  const freeText = String(body.free_text ?? "");

  const goals = db.prepare("SELECT * FROM goals WHERE status = 'active'").all() as Array<{
    id: string;
    title: string;
    why: string;
    track_questions: string;
  }>;

  // 今天的计划（系统自动读取，用户无需在晚间页手填进展）
  const planRow = db
    .prepare("SELECT items FROM plans WHERE date = ? AND type = 'day' ORDER BY created_at DESC LIMIT 1")
    .get(date) as { items: string } | undefined;
  let todayPlan: PlanItem[] = [];
  try {
    todayPlan = planRow ? JSON.parse(planRow.items || "[]") : [];
  } catch {
    todayPlan = [];
  }

  // 由计划完成情况反推各目标进展（按 goal_id 分组）
  const goal_metrics: Record<string, Record<string, string>> = {};
  for (const t of todayPlan) {
    const key = t.goal_id ?? t.goal_title ?? "未分类";
    const m = (goal_metrics[key] ??= { 总项: "0", 完成: "0" });
    const total = Number(m.总项) + 1;
    const done = Number(m.完成) + (t.done ? 1 : 0);
    m.总项 = String(total);
    m.完成 = String(done);
    if (t.done && t.effort) {
      const label = EFFORT_LABELS[t.effort] ?? t.effort;
      m.费力 = m.费力 ? `${m.费力}、${label}` : label;
    }
  }

  // 先生成小结：失败就整体失败，不落任何数据，用户可以原样重试
  const prompt = buildEveningSummaryPrompt({
    goals,
    todayPlan,
    energy,
    freeText,
    profileFacts: factsToText(getFacts()),
    vision: getVision(),
    history: getRecentHistory(7),
  });

  let summary: string;
  try {
    summary = await generateText(prompt);
  } catch (e) {
    return Response.json(
      { error: `小结生成失败：${e instanceof Error ? e.message : "未知错误"}，数据未提交，请重试。` },
      { status: 502 }
    );
  }

  // 周日 / 月末：额外生成周回顾 / 月回顾（今天的数据还没落库，手动补进窗口）
  let reviewSummary: string | null = null;
  if (kind !== "daily") {
    const todayLog: ReviewLog = {
      date,
      energy,
      free_text: freeText,
      goal_metrics: JSON.stringify(goal_metrics),
    };
    const rangeStart = kind === "weekly" ? startOfWeek() : startOfMonth();
    const dailyLogs = [
      ...logsBetween(rangeStart, date).filter((l) => l.date !== date),
      todayLog,
    ];
    const rangeLabel = `${rangeStart} ~ ${date}`;

    let reviewPrompt: string;
    if (kind === "weekly") {
      reviewPrompt = buildWeeklyReviewPrompt({
        goals,
        dailyLogs,
        reviewText,
        rangeLabel,
        vision: getVision(),
        profileFacts: factsToText(getFacts()),
      });
    } else {
      const weeklySummaries = db
        .prepare(
          "SELECT date, text FROM reflections WHERE type = 'weekly' AND date >= ? AND date <= ? ORDER BY date"
        )
        .all(rangeStart, date) as Array<{ date: string; text: string }>;
      reviewPrompt = buildMonthlyReviewPrompt({
        goals,
        dailyLogs,
        weeklySummaries,
        reviewText,
        rangeLabel,
        vision: getVision(),
        profileFacts: factsToText(getFacts()),
      });
    }

    try {
      reviewSummary = await generateText(reviewPrompt);
    } catch (e) {
      return Response.json(
        {
          error: `${kind === "weekly" ? "周回顾" : "月回顾"}生成失败：${
            e instanceof Error ? e.message : "未知错误"
          }，数据未提交，请重试。`,
        },
        { status: 502 }
      );
    }
  }

  const submittedAt = localDateTime();
  const reflectionId = randomUUID();
  const reviewReflectionId = reviewSummary ? randomUUID() : null;

  // 写入放在一个事务里：要么全成，要么全不成
  const writeAll = db.transaction(() => {
    if (isSubmitted(date)) throw new AlreadySubmittedError();

    const existing = db.prepare("SELECT id FROM daily_log WHERE date = ?").get(date) as
      | { id: string }
      | undefined;
    const dailyLogId = existing ? existing.id : randomUUID();

    if (existing) {
      db.prepare(
        "UPDATE daily_log SET energy = ?, free_text = ?, goal_metrics = ?, submitted_at = ? WHERE id = ?"
      ).run(energy, freeText, JSON.stringify(goal_metrics), submittedAt, dailyLogId);
    } else {
      db.prepare(
        "INSERT INTO daily_log (id, date, energy, free_text, goal_metrics, submitted_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(dailyLogId, date, energy, freeText, JSON.stringify(goal_metrics), submittedAt);
    }

    db.prepare(
      "INSERT INTO reflections (id, type, date, text) VALUES (?, 'daily', ?, ?)"
    ).run(reflectionId, date, summary);

    // 周/月回顾：同一次提交落第二条 reflections（type=weekly/month），
    // 用户写的补充原文存进 input_text，不写 daily_log
    if (reviewSummary && reviewReflectionId) {
      db.prepare(
        "INSERT INTO reflections (id, type, date, text, input_text) VALUES (?, ?, ?, ?, ?)"
      ).run(
        reviewReflectionId,
        kind === "weekly" ? "weekly" : "month",
        date,
        reviewSummary,
        reviewText
      );
    }

    return dailyLogId;
  });

  let dailyLogId: string;
  try {
    dailyLogId = writeAll();
  } catch (e) {
    if (e instanceof AlreadySubmittedError) {
      return Response.json(
        { error: "今天已经提交过晚间反省了，一天只能提交一次。", submitted: true },
        { status: 409 }
      );
    }
    throw e;
  }

  // 周回顾提交 → 跑周整理；月回顾提交 → 跑月整理。
  // 日回顾不再触发画像整理。
  if (kind === "weekly" || kind === "monthly") {
    after(async () => {
      try {
        await maybeRunProfileConsolidation({ period: kind });
      } catch {
        // 失败已记录在 profile_jobs.last_error
      }
    });
  }

  return Response.json({
    summary,
    daily_log_id: dailyLogId,
    reflection_id: reflectionId,
    review_kind: kind,
    review_summary: reviewSummary,
    review_reflection_id: reviewReflectionId,
    submitted: true,
  });
}
