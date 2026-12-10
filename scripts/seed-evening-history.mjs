// 补齐「晚间反省」历史数据（只增不删，可重复执行）
//
// 写哪些表：
//   daily_log    缺失时补一行；已存在时只在 goal_metrics 为空时补齐，并补 submitted_at
//   reflections  每天一条 daily 小结（已有则跳过）
//   profile      facts 为空时追加几条长期模式
//
// 用法：
//   node scripts/seed-evening-history.mjs --dry-run
//   node scripts/seed-evening-history.mjs
//
// 注意：不含今天，今天留给你自己走一遍 10 分钟流程。
// 说明：原 checkins 表已合并进 daily_log.submitted_at，这里不再写问答流水。

import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import path from "node:path";

const DRY_RUN = process.argv.includes("--dry-run");
const DAYS = 30;
const db = new Database(path.join(process.cwd(), "data.db"));

function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const TODAY = localDate(0);

const ENERGY_POOL = [4, 3, 2, 4, 5, 3, 2];
const FREE_TEXT_POOL = [
  "状态不错，运动做了，学习也推进了一点。",
  "有点累，只刷了手机，啥都没做。",
  "忙工作，晚上补了 20 分钟学习。",
  "精力很好，运动学习都超额完成。",
  "起晚了，一整天没精神，有点焦虑。",
  "正常，做了运动，学习没顾上。",
  "晚上效率高，学习推进了不少。",
];
const NEXT_STEPS = [
  "明天只抓一个最小动作：先做 10 分钟。",
  "明天把最想逃避的那件事放到上午第一件做。",
  "明天睡前把手机放到客厅，只改这一件事。",
  "明天先完成最容易的那条，把惯性接上。",
];

function latestPlanItems(date) {
  const row = db
    .prepare(
      "SELECT items FROM plans WHERE date = ? AND type = 'day' ORDER BY created_at DESC LIMIT 1"
    )
    .get(date);
  if (!row) return [];
  try {
    return JSON.parse(row.items || "[]");
  } catch {
    return [];
  }
}

// 与 /api/checkin 里的算法保持一致
function goalMetrics(items) {
  const metrics = {};
  for (const t of items) {
    const key = t.goal_id ?? t.goal_title ?? "未分类";
    const m = (metrics[key] ??= { 总项: "0", 完成: "0" });
    m.总项 = String(Number(m.总项) + 1);
    const done = Number(m.完成) + (t.done ? 1 : 0);
    m.完成 = String(done);
    if (t.done && t.effort) {
      const label = t.effort === "easy" ? "轻松" : t.effort === "hard" ? "吃力" : "适中";
      m.费力 = m.费力 ? `${m.费力}、${label}` : label;
    }
  }
  return metrics;
}

// 生成一段「回放 → gap → 下一步」格式的小结，不调用 LLM
function buildSummary({ energy, freeText, items, dayIndex }) {
  const total = items.length;
  const done = items.filter((t) => t.done);
  const undone = items.filter((t) => !t.done);
  const doneText = done.slice(0, 2).map((t) => t.task).join("、");
  const undoneText = undone[0]?.task;
  const next = NEXT_STEPS[dayIndex % NEXT_STEPS.length];
  const rate = total ? done.length / total : 0;

  if (rate >= 0.8) {
    return `今天完成 ${done.length}/${total} 项，精力 ${energy}/5。${
      doneText ? `做完了${doneText}，` : ""
    }整体节奏是稳的。${
      freeText && freeText.includes("累")
        ? "在有点累的情况下还能推进，说明你的执行并不依赖状态好坏。"
        : "这不是偶然，是你把动作拆得足够小。"
    }${next}`;
  }

  if (rate >= 0.4) {
    return `今天完成 ${done.length}/${total} 项，精力 ${energy}/5。${
      doneText ? `做到的是${doneText}；` : ""
    }${undoneText ? `没完成的是「${undoneText}」，` : ""}多半不是能力问题，是它被排在了精力最低的时候。${next}`;
  }

  return `今天只完成 ${done.length}/${total} 项，精力 ${energy}/5。${
    undoneText ? `「${undoneText}」没动，` : ""
  }${freeText ? "你自己也提到今天状态不太行。" : ""}断一天不算失败。${next}`;
}

const hasReflection = db.prepare(
  "SELECT 1 FROM reflections WHERE date = ? AND type = 'daily' LIMIT 1"
);
const getDaily = db.prepare(
  "SELECT id, energy, free_text, goal_metrics, submitted_at FROM daily_log WHERE date = ?"
);
const insertDaily = db.prepare(
  "INSERT INTO daily_log (id, date, energy, free_text, goal_metrics, submitted_at) VALUES (?, ?, ?, ?, ?, ?)"
);
const fillMetrics = db.prepare(
  "UPDATE daily_log SET goal_metrics = ? WHERE date = ? AND (goal_metrics = '{}' OR goal_metrics = '')"
);
const fillSubmitted = db.prepare(
  "UPDATE daily_log SET submitted_at = ? WHERE date = ? AND submitted_at IS NULL"
);
const insertReflection = db.prepare(
  "INSERT INTO reflections (id, type, date, text) VALUES (?, 'daily', ?, ?)"
);

let addedLogs = 0;
let filledMetrics = 0;
let filledSubmitted = 0;
let addedReflections = 0;
const skipped = [];

function run() {
  for (let i = DAYS; i >= 1; i--) {
    const date = localDate(-i);
    const dayIndex = DAYS - i;
    const items = latestPlanItems(date);
    const metrics = goalMetrics(items);
    // 历史数据没有真实提交时间，统一记成当晚 21:30
    const submittedAt = `${date} 21:30:00`;

    let daily = getDaily.get(date);
    let energy;
    let freeText;

    if (!daily) {
      energy = ENERGY_POOL[dayIndex % ENERGY_POOL.length];
      freeText = FREE_TEXT_POOL[dayIndex % FREE_TEXT_POOL.length];
      if (!DRY_RUN) {
        insertDaily.run(randomUUID(), date, energy, freeText, JSON.stringify(metrics), submittedAt);
      }
      addedLogs++;
      daily = { id: "new", submitted_at: submittedAt };
    } else {
      energy = daily.energy ?? 3;
      freeText = daily.free_text ?? "";
      if (!daily.goal_metrics || daily.goal_metrics === "{}") {
        if (!DRY_RUN) fillMetrics.run(JSON.stringify(metrics), date);
        filledMetrics++;
      }
      if (!daily.submitted_at) {
        if (!DRY_RUN) fillSubmitted.run(submittedAt, date);
        filledSubmitted++;
      }
    }

    if (hasReflection.get(date)) {
      skipped.push(date);
      continue;
    }
    const summary = buildSummary({ energy, freeText, items, dayIndex });
    if (!DRY_RUN) insertReflection.run(randomUUID(), date, summary);
    addedReflections++;
  }

  // profile_facts：为空时补几条长期模式
  // （旧 schema 的 profile.facts JSON 列已被 profile_facts 表取代）
  const factCount = db.prepare("SELECT COUNT(*) AS c FROM profile_facts").get()?.c ?? 0;
  let addedFacts = 0;
  if (factCount === 0) {
    const seeded = [
      {
        fact: "晚上 20:00 之后精力明显下降，晚间任务的完成率低于白天",
        confidence: 0.7,
        updated_at: TODAY,
      },
      {
        fact: "任务拆到 20 分钟以内更容易完成，超过 30 分钟的任务常被推迟",
        confidence: 0.65,
        updated_at: TODAY,
      },
      {
        fact: "运动是最稳定的一项，运动后的一两天学习状态通常更好",
        confidence: 0.55,
        updated_at: TODAY,
      },
    ];
    addedFacts = seeded.length;
    if (!DRY_RUN) {
      const insert = db.prepare(`
        INSERT INTO profile_facts
          (id, text, dimension, condition, polarity, status, first_seen, last_seen, updated_at)
        VALUES (?, ?, 'unspecified', 'unspecified', 'unknown', 'active', ?, ?, datetime('now','localtime'))
      `);
      for (const f of seeded) insert.run(randomUUID(), f.fact, TODAY, TODAY);
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: DRY_RUN ? "dry-run" : "write",
        daily_log新增: addedLogs,
        goal_metrics补齐: filledMetrics,
        submitted_at补齐: filledSubmitted,
        reflections新增: addedReflections,
        profile_facts新增: addedFacts,
        已存在跳过: skipped.length,
        跳过的日期: skipped,
      },
      null,
      2
    )
  );
}

if (DRY_RUN) {
  run();
} else {
  db.transaction(run)();
}
