// 「今天要不要额外做周/月回顾」的判定。
//
// 规则（已与用户确认）：
//   月末最后一天 → 日回顾 + 月回顾（即使当天是周日，也不做周回顾）
//   周日         → 日回顾 + 周回顾
//   其它日子     → 只有日回顾

export type ReviewKind = "daily" | "weekly" | "monthly";

export function isLastDayOfMonth(now: Date = new Date()): boolean {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getMonth() !== now.getMonth();
}

export function getReviewKind(now: Date = new Date()): ReviewKind {
  // 月末优先：最后一天只做日 + 月，周回顾让位
  if (isLastDayOfMonth(now)) return "monthly";
  if (now.getDay() === 0) return "weekly";
  return "daily";
}

/** 本周周一（YYYY-MM-DD），用于周回顾的数据窗口 */
export function startOfWeek(now: Date = new Date()): string {
  const day = now.getDay(); // 0=周日
  const diff = (day + 6) % 7; // 周一=0 … 周日=6
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff);
  return formatDate(monday);
}

/** 本月 1 号（YYYY-MM-DD），用于月回顾的数据窗口 */
export function startOfMonth(now: Date = new Date()): string {
  return formatDate(new Date(now.getFullYear(), now.getMonth(), 1));
}

export function formatDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
