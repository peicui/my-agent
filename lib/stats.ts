import db from "./db";

export type DayStat = {
  date: string;
  total: number;
  done: number;
  rate: number | null;
};

export type BucketRange = "day" | "week" | "month";

export type CompletionBucket = {
  key: string;
  /** 图表 x 轴标签 */
  label: string;
  /** 详情/tooltip：具体日期范围 */
  rangeLabel: string;
  /** 起止日期（YYYY-MM-DD），用来显示整页窗口 */
  start: string;
  end: string;
  total: number;
  done: number;
  rate: number | null;
};

/* ---------- 本地日期工具（不依赖时区库） ---------- */

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function fmt(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** 所在周的周一（周一为一周开始） */
function mondayOf(d: Date): Date {
  const day = d.getDay(); // 0=周日
  const diff = (day + 6) % 7; // 周一=0 … 周日=6
  return addDays(d, -diff);
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function localDate(offsetDays = 0): string {
  return fmt(addDays(new Date(), offsetDays));
}

/* ---------- 取数 ---------- */

type DayAgg = { total: number; done: number };

/** 区间内每天的计划完成情况，同一天多次生成以最新一条为准 */
function plansByDate(start: string, end: string): Map<string, DayAgg> {
  const plans = db
    .prepare(
      "SELECT date, items FROM plans WHERE type = 'day' AND date >= ? AND date <= ? ORDER BY created_at DESC"
    )
    .all(start, end) as Array<{ date: string; items: string }>;

  const result = new Map<string, DayAgg>();
  for (const p of plans) {
    if (result.has(p.date)) continue; // 已取到这一天最新的一条
    let items: Array<{ done: boolean }> = [];
    try {
      items = JSON.parse(p.items || "[]");
    } catch {
      items = [];
    }
    result.set(p.date, {
      total: items.length,
      done: items.filter((t) => t.done).length,
    });
  }
  return result;
}

/* ---------- 首页趋势：日 / 周 / 月，每页 7 个单位 ---------- */

const PAGE_SIZE = 7;

/**
 * 完成率趋势的分桶数据。
 * day   = 每页最近 7 天
 * week  = 每页最近 7 周（周一–周日）
 * month = 每页最近 7 个月
 * offset = 往前翻几页（0 为当前页）。
 */
export function getCompletionBuckets(
  range: BucketRange,
  offset: number
): { buckets: CompletionBucket[]; hasOlder: boolean } {
  const today = startOfDay(new Date());
  const safeOffset = Math.max(0, Math.floor(offset));

  type Slot = { key: string; label: string; rangeLabel: string; start: Date; end: Date };
  const slots: Slot[] = [];

  if (range === "week") {
    const lastMonday = addDays(mondayOf(today), -safeOffset * PAGE_SIZE * 7);
    for (let i = PAGE_SIZE - 1; i >= 0; i--) {
      const mon = addDays(lastMonday, -i * 7);
      const sun = addDays(mon, 6);
      slots.push({
        key: fmt(mon),
        label: fmt(mon).slice(5),
        rangeLabel: `${fmt(mon)} ~ ${fmt(sun)}`,
        start: mon,
        end: sun,
      });
    }
  } else if (range === "month") {
    const lastMonth = addMonths(startOfMonth(today), -safeOffset * PAGE_SIZE);
    for (let i = PAGE_SIZE - 1; i >= 0; i--) {
      const m = addMonths(lastMonth, -i);
      const start = m;
      const end = endOfMonth(m);
      slots.push({
        key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`,
        label: `${m.getMonth() + 1}月`,
        rangeLabel: `${fmt(start)} ~ ${fmt(end)}`,
        start,
        end,
      });
    }
  } else {
    const lastDay = addDays(today, -safeOffset * PAGE_SIZE);
    for (let i = PAGE_SIZE - 1; i >= 0; i--) {
      const d = addDays(lastDay, -i);
      slots.push({
        key: fmt(d),
        label: fmt(d).slice(5),
        rangeLabel: fmt(d),
        start: d,
        end: d,
      });
    }
  }

  const windowStart = fmt(slots[0].start);
  const windowEnd = fmt(slots[slots.length - 1].end);
  const byDate = plansByDate(windowStart, windowEnd);

  const buckets: CompletionBucket[] = slots.map((slot) => {
    const startText = fmt(slot.start);
    const endText = fmt(slot.end);
    let total = 0;
    let done = 0;
    for (const [date, agg] of byDate) {
      if (date >= startText && date <= endText) {
        total += agg.total;
        done += agg.done;
      }
    }
    return {
      key: slot.key,
      label: slot.label,
      rangeLabel: slot.rangeLabel,
      start: startText,
      end: endText,
      total,
      done,
      rate: total > 0 ? done / total : null,
    };
  });

  const older = db
    .prepare("SELECT COUNT(*) AS c FROM plans WHERE type = 'day' AND date < ?")
    .get(windowStart) as { c: number };

  return { buckets, hasOlder: older.c > 0 };
}

/* ---------- 教练对话用的滚动 7/30 天统计 ---------- */

/**
 * 最近 7 天（week）或 30 天（month）的逐日完成情况。
 * 和首页分桶不同：这里不按周/月对齐，就是「从今天往回数」。
 */
export function getCompletionStats(
  range: string,
  offset: number
): { stats: DayStat[]; hasOlder: boolean } {
  const days = range === "month" ? 30 : 7;

  const startOffset = (offset + 1) * days - 1;
  const endOffset = offset * days;
  const startDate = localDate(-startOffset);
  const endDate = localDate(-endOffset);

  const byDate = plansByDate(startDate, endDate);

  const stats: DayStat[] = [];
  for (let i = startOffset; i >= endOffset; i--) {
    const date = localDate(-i);
    const agg = byDate.get(date) ?? { total: 0, done: 0 };
    stats.push({
      date,
      total: agg.total,
      done: agg.done,
      rate: agg.total > 0 ? agg.done / agg.total : null,
    });
  }

  const olderBoundary = localDate(-((offset + 2) * days - 1));
  const older = db
    .prepare("SELECT COUNT(*) AS c FROM plans WHERE type = 'day' AND date < ?")
    .get(olderBoundary) as { c: number };

  return { stats, hasOlder: older.c > 0 };
}
