// 全项目唯一的时间来源。
//
// 约定：写进数据库的时间戳一律是**本地时间**字符串，格式固定为
//   YYYY-MM-DD HH:MM:SS
//
// 为什么用本地时间而不是 UTC：
//   1. 这是单用户的本地应用，用户看到的时间要和自己手表一致；
//   2. daily_log.date / plans.date / reflections.date 存的都是本地日期字符串，
//      时间戳也用本地口径，才能和日期直接比较、排序；
//   3. 与 SQLite 的 datetime('now','localtime') 输出格式完全一致。
//
// 不要再用的写法：
//   new Date().toISOString()   → UTC，带 Z，格式还不一样
//   SQL 里的 datetime('now')    → UTC
// 需要写库时用 nowLocal()，SQL 默认值用 datetime('now','localtime')。

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Date 对象 → 本地日期 YYYY-MM-DD */
export function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 本地日期 YYYY-MM-DD，可偏移天数（负数=过去） */
export function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return formatLocalDate(d);
}

/** 本地时间戳 YYYY-MM-DD HH:MM:SS */
export function nowLocal(): string {
  const d = new Date();
  return `${formatLocalDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
