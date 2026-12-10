// 演示数据：清空并生成 30 天模拟计划 + 每日记录（用于看 dashboard 和历史记忆效果）
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import path from "node:path";

const db = new Database(path.join(process.cwd(), "data.db"));

function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// 与 lib/time.ts 的 nowLocal() 保持一致：本地时间 YYYY-MM-DD HH:MM:SS
function nowLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${localDate(0)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// 1. 清空记录表（保留 goals）
db.exec(`
  DELETE FROM daily_log;
  DELETE FROM plans;
  DELETE FROM reflections;
  DELETE FROM profile;
`);

// 2. 删掉之前测试建的「测试目标」，保留 3 个种子目标
db.prepare("DELETE FROM goals WHERE title = '测试目标'").run();
const goals = db.prepare("SELECT id, title FROM goals WHERE status = 'active'").all();

const taskPool = {
  睡眠: ["23:30 前上床", "睡前不刷手机 30 分钟", "记录睡眠时长"],
  运动: ["快走 20 分钟", "拉伸 10 分钟", "爬 5 层楼梯"],
  技术学习: ["看教程 20 分钟", "写 1 段代码", "记 1 个知识点"],
};

// 每日记录模板（有起伏，让历史记忆有内容）
const dailyPool = [
  { energy: 4, text: "状态不错，运动做了，学习也推进了一点。" },
  { energy: 2, text: "有点累，只刷了手机，啥都没做。" },
  { energy: 3, text: "忙工作，晚上补了 20 分钟学习。" },
  { energy: 5, text: "精力很好，运动学习都超额完成。" },
  { energy: 2, text: "起晚了，一整天没精神，有点焦虑。" },
  { energy: 3, text: "正常，做了运动，学习没顾上。" },
  { energy: 4, text: "晚上效率高，学习推进了不少。" },
];

const insertDaily = db.prepare(
  "INSERT INTO daily_log (id, date, energy, free_text, goal_metrics) VALUES (?, ?, ?, ?, '{}')"
);
const insertPlan = db.prepare(
  "INSERT INTO plans (id, date, type, items, capacity_limit, completion, created_at) VALUES (?, ?, 'day', ?, 3, '{}', ?)"
);

// 3. 生成 30 天数据
for (let i = 29; i >= 0; i--) {
  const date = localDate(-i);
  const dayIndex = 29 - i;

  // 每日记录
  const d = dailyPool[dayIndex % dailyPool.length];
  insertDaily.run(randomUUID(), date, d.energy, d.text);

  // 计划 + 完成数有起伏
  let doneCount;
  if (i === 0) doneCount = 1; // 今天完成 1 个
  else if (dayIndex % 7 === 3) doneCount = 0; // 每 7 天断档 1 天
  else doneCount = 1 + (dayIndex % 3); // 其余 1/2/3 循环

  const items = goals.map((g, idx) => {
    const pool = taskPool[g.title] ?? ["完成一个动作"];
    return {
      id: randomUUID(),
      goal_id: g.id,
      goal_title: g.title,
      task: pool[idx % pool.length],
      done: idx < doneCount,
    };
  });

  insertPlan.run(randomUUID(), date, JSON.stringify(items), nowLocal());
}

console.log(`✅ 已生成 30 天演示数据（${goals.length} 个目标：${goals.map((g) => g.title).join("、")}，含每日记录）`);
