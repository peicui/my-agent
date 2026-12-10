import db from "./db";

export function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// 检索最近 N 天的表现（精力分 + 自由记录），拼成 prompt 用的文本
// 这是「LLM 记住你」的工程落地：不是让 LLM 自己记，而是检索历史喂给它
export function getRecentHistory(days = 7): string {
  const startDate = localDate(-(days - 1));
  const logs = db
    .prepare(
      "SELECT date, energy, free_text FROM daily_log WHERE date >= ? ORDER BY date DESC"
    )
    .all(startDate) as Array<{ date: string; energy: number | null; free_text: string }>;

  if (!logs.length) return "";

  return logs
    .map((log) => {
      const record = log.free_text ? `记录：${log.free_text.slice(0, 120)}` : "";
      return `- ${log.date.slice(5)} 精力${log.energy ?? "?"}/5 ${record}`.trim();
    })
    .join("\n");
}
