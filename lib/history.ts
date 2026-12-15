import db from "./db";
import { localDate } from "./time";

// 保持原有导入路径可用：其他文件仍在 `@/lib/history` 里取 localDate
export { localDate };

/** 两个 YYYY-MM-DD 之间相差的天数（to - from），用 UTC 计算避免夏令时影响 */
function daysBetween(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

/** 给历史记录加上相对日期标签，避免模型把更早的记录说成「昨天」 */
function relativeDayLabel(date: string, today: string): string {
  const diff = daysBetween(date, today);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  if (diff === 2) return "前天";
  return `${diff} 天前`;
}

// 检索最近 N 天的表现（精力分 + 自由记录），拼成 prompt 用的文本
// 这是「LLM 记住你」的工程落地：不是让 LLM 自己记，而是检索历史喂给它
export function getRecentHistory(days = 7): string {
  const today = localDate(0);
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
      const label = relativeDayLabel(log.date, today);
      return `- ${log.date.slice(5)}（${label}）精力${log.energy ?? "?"}/5 ${record}`.trim();
    })
    .join("\n");
}
