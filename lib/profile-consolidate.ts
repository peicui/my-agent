// 长期模式的周/月整理任务。
//
// 触发方式：提交「周回顾 / 月回顾」时各跑一次（见 app/api/checkin）；
// 画像页也保留手动按钮。
//   weekly  —— 读本周（周一至今）的日小结，提炼主题，只增量（不淘汰）
//   monthly —— 读本月（1 号至今）小结 + 原始 daily_log，做淘汰 / 冲突裁决 / 覆盖
//
// 月退休规则：本月没被提取到的旧条目先别急着退休，
// 对照最近 3 个月的月度总结（reflections.type='month'），都没提到才退休。
// 自我确认闭环的缓解：月度以原始记录为准，且被标记「不太准」的小结不参与。

import { randomUUID } from "node:crypto";
import db from "./db";
import { generateStructured } from "./chat";
import { FactThemesSchema, MonthlyFactThemesSchema } from "./schemas";
import { buildWeeklyFactsPrompt, buildMonthlyFactsPrompt } from "./prompts";
import { weeklyMerge, monthlyMerge, type Theme } from "./profile-facts";
import { getAllFacts, replaceFacts } from "./profile";
import { startOfWeek, startOfMonth } from "./review-day";
import { nowLocal } from "./time";
import type { FactThemes, MonthlyFactThemes } from "./schemas";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

let running = false;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** n 个自然月前的 1 号（用于「最近 3 个月月度总结」窗口） */
function startOfMonthsAgo(months: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - (months - 1));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

function getJob(name: "weekly" | "monthly"): {
  last_run_at: string | null;
  last_error: string | null;
} {
  const row = db.prepare("SELECT last_run_at, last_error FROM profile_jobs WHERE name = ?").get(
    name
  ) as { last_run_at: string | null; last_error: string | null } | undefined;
  return row ?? { last_run_at: null, last_error: null };
}

function isDue(name: "weekly" | "monthly", now = Date.now()): boolean {
  const { last_run_at } = getJob(name);
  if (!last_run_at) return true;
  const last = Date.parse(last_run_at);
  if (Number.isNaN(last)) return true;
  return now - last >= (name === "weekly" ? WEEK_MS : MONTH_MS);
}

function markJob(name: "weekly" | "monthly", error: string | null): void {
  db.prepare(`
    INSERT INTO profile_jobs (name, last_run_at, last_error) VALUES (?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET last_run_at = excluded.last_run_at, last_error = excluded.last_error
  `).run(name, nowLocal(), error);
}

/** 排除被用户标记为「不太准」的小结 */
function summariesSince(start: string): Array<{ date: string; text: string }> {
  return db
    .prepare(
      `SELECT date, text FROM reflections
       WHERE type = 'daily' AND date >= ?
         AND (user_reaction IS NULL OR user_reaction != 'inaccurate')
       ORDER BY date`
    )
    .all(start) as Array<{ date: string; text: string }>;
}

function recentDailyLogsSince(start: string) {
  return db
    .prepare(
      "SELECT date, energy, free_text, goal_metrics FROM daily_log WHERE date >= ? ORDER BY date"
    )
    .all(start) as Array<{
    date: string;
    energy: number | null;
    free_text: string;
    goal_metrics: string;
  }>;
}

/** 最近 N 个自然月的月度总结（reflections.type='month'） */
function recentMonthlySummaries(months = 3): Array<{ date: string; text: string }> {
  const start = startOfMonthsAgo(months);
  return db
    .prepare(
      `SELECT date, text FROM reflections
       WHERE type = 'month' AND date >= ?
         AND (user_reaction IS NULL OR user_reaction != 'inaccurate')
       ORDER BY date`
    )
    .all(start) as Array<{ date: string; text: string }>;
}

function toThemes(result: FactThemes): Theme[] {
  return (result.themes ?? [])
    .filter((t) => t && t.text && Number.isFinite(t.days))
    .map((t) => ({
      text: t.text,
      dimension: t.dimension,
      condition: t.condition,
      polarity: t.polarity,
      days: t.days,
    }));
}

async function runWeekly(): Promise<{ themes: number; facts: number }> {
  // 自然周：本周一 00:00 至今（周日提交时正好是完整的一周）
  const summaries = summariesSince(startOfWeek());
  if (!summaries.length) {
    markJob("weekly", null);
    return { themes: 0, facts: getAllFacts().length };
  }

  const result = await generateStructured(
    FactThemesSchema,
    buildWeeklyFactsPrompt({ summaries }),
    { name: "weekly_facts" }
  );
  const themes = toThemes(result);

  const merged = weeklyMerge(getAllFacts(), themes, localDate(0), randomUUID);
  replaceFacts(merged);
  markJob("weekly", null);
  return { themes: themes.length, facts: merged.length };
}

async function runMonthly(): Promise<{ themes: number; facts: number }> {
  // 自然月：本月 1 号至今（月末提交时就是完整一个月）
  const summaries = summariesSince(startOfMonth());
  const dailyLogs = recentDailyLogsSince(startOfMonth());
  const existingFacts = getAllFacts();
  // 只有还没退休的条目需要「保护」判断；已退休的由第 4 步按新证据决定是否复活
  const candidates = existingFacts.filter((f) => f.status !== "retired");
  const monthlySummaries = recentMonthlySummaries(3);
  if (!summaries.length && !dailyLogs.length && !monthlySummaries.length) {
    markJob("monthly", null);
    return { themes: 0, facts: existingFacts.length };
  }

  const result: MonthlyFactThemes = await generateStructured(
    MonthlyFactThemesSchema,
    buildMonthlyFactsPrompt({
      summaries,
      dailyLogs,
      existingFacts: candidates.map((f) => ({ id: f.id, text: f.text })),
      monthlySummaries,
    }),
    { name: "monthly_facts" }
  );
  const themes = toThemes(result);

  // 没有任何月度总结可对照时，无法判断旧条目是否「消失」，全部保护。
  const protectedIds = monthlySummaries.length
    ? result.still_seen_fact_ids ?? []
    : candidates.map((f) => f.id);

  const merged = monthlyMerge(existingFacts, themes, localDate(0), randomUUID, {
    protectedIds,
  });
  replaceFacts(merged);
  markJob("monthly", null);
  return { themes: themes.length, facts: merged.length };
}

/**
 * 跑一次画像整理。period 由调用方显式指定：
 *   周回顾提交 → weekly；月回顾提交 → monthly；画像页手动按钮同。
 *   auto 保留给「到期才跑」的场景。
 * 失败只记录错误，不抛给调用方。
 */
export async function maybeRunProfileConsolidation(
  opts: { period?: "weekly" | "monthly" | "auto" } = {}
): Promise<{ ran: string[]; errors: string[] }> {
  const period = opts.period ?? "auto";
  const ran: string[] = [];
  const errors: string[] = [];

  if (running) return { ran, errors: ["already-running"] };
  running = true;

  try {
    if (period === "weekly" || period === "auto") {
      if (period === "weekly" || isDue("weekly")) {
        try {
          await runWeekly();
          ran.push("weekly");
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`weekly: ${msg}`);
          markJob("weekly", msg);
        }
      }
    }

    if (period === "monthly" || period === "auto") {
      if (period === "monthly" || isDue("monthly")) {
        try {
          await runMonthly();
          ran.push("monthly");
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`monthly: ${msg}`);
          markJob("monthly", msg);
        }
      }
    }
  } finally {
    running = false;
  }

  return { ran, errors };
}

export function getJobs(): Array<{ name: string; last_run_at: string | null; last_error: string | null }> {
  return db
    .prepare("SELECT name, last_run_at, last_error FROM profile_jobs ORDER BY name")
    .all() as Array<{ name: string; last_run_at: string | null; last_error: string | null }>;
}
