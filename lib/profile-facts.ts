// 长期模式的纯合并逻辑（不碰数据库，方便单测）。
//
// 规则（已与用户确认）：
//   周任务：只增量——发现新主题、累积证据、标记冲突；永远不淘汰。
//   月任务：淘汰 / 覆盖 / 退休。
//   冲突：次数优先；两边都只有 1 次 → 都退休；次数相等且 >1 → 取最近出现的。
//   覆盖：新主题在本月出现 ≥3 次，才允许顶掉旧的相反结论。

export type FactStatus = "active" | "disputed" | "retired";

export type FactRow = {
  id: string;
  text: string;
  dimension: string;
  condition: string;
  polarity: string;
  status: FactStatus;
  count_7d: number;
  count_30d: number;
  first_seen: string | null;
  last_seen: string | null;
};

export type Theme = {
  text: string;
  dimension: string;
  condition: string;
  polarity: string;
  /** 该主题在多少「不同日期」出现过 */
  days: number;
};

export const MAX_ACTIVE_FACTS = 15;

function clone(facts: FactRow[]): FactRow[] {
  return facts.map((f) => ({ ...f }));
}

function sameSlot(a: { dimension: string; condition: string }, b: { dimension: string; condition: string }) {
  return a.dimension === b.dimension && a.condition === b.condition;
}

function makeRow(theme: Theme, status: FactStatus, today: string, id: string): FactRow {
  return {
    id,
    text: theme.text,
    dimension: theme.dimension,
    condition: theme.condition,
    polarity: theme.polarity,
    status,
    count_7d: theme.days,
    count_30d: 0,
    first_seen: today,
    last_seen: today,
  };
}

/* ---------------- 周任务：只增量 ---------------- */

export function weeklyMerge(
  existing: FactRow[],
  themes: Theme[],
  today: string,
  newId: () => string
): FactRow[] {
  const facts = clone(existing);

  // 本周没被提到的，count_7d 归零（不淘汰，淘汰交给月任务）
  for (const f of facts) f.count_7d = 0;

  for (const theme of themes) {
    if (theme.days < 2) continue;

    const samePolarity = facts.find(
      (f) => sameSlot(f, theme) && f.polarity === theme.polarity
    );
    const opposite = facts.find(
      (f) => sameSlot(f, theme) && f.polarity !== theme.polarity && f.status !== "retired"
    );

    if (samePolarity) {
      samePolarity.text = theme.text;
      samePolarity.count_7d = theme.days;
      samePolarity.last_seen = today;
      if (samePolarity.status === "retired") samePolarity.status = "active";
      // 本周出现了相反结论 → 两条都标记争议，等月度裁决
      if (opposite) {
        samePolarity.status = "disputed";
        opposite.status = "disputed";
      }
      continue;
    }

    if (opposite) {
      opposite.status = "disputed";
      facts.push(makeRow(theme, "disputed", today, newId()));
      continue;
    }

    facts.push(makeRow(theme, "active", today, newId()));
  }

  return facts;
}

/* ---------------- 月任务：淘汰 / 冲突裁决 / 覆盖 ---------------- */

export type MonthlyMergeOptions = {
  /**
   * 最近 3 个月月度总结里仍然被提到的已有 fact id。
   * 本月提取漏掉的条目，只要还在这里面，就不能退休。
   */
  protectedIds?: Iterable<string>;
};

export function monthlyMerge(
  existing: FactRow[],
  themes: Theme[],
  today: string,
  newId: () => string,
  opts: MonthlyMergeOptions = {}
): FactRow[] {
  const facts = clone(existing);
  const protectedIds = new Set(opts.protectedIds ?? []);

  // 冲突平局要比「谁更近」——必须先记下更新前的 last_seen，
  // 否则下面把两边都刷成今天，平局永远分不出来。
  const previousLastSeen = new Map(facts.map((f) => [f.id, f.last_seen]));

  for (const f of facts) f.count_30d = 0;

  // 1. 用月度主题更新计数
  for (const theme of themes) {
    const same = facts.find((f) => sameSlot(f, theme) && f.polarity === theme.polarity);
    if (same) {
      same.text = theme.text;
      same.count_30d = theme.days;
      same.last_seen = today;
    }
  }

  // 2. 本月一次都没被提取到 → 默认退休；
  //    但最近 3 个月的月度总结仍提到它 → 保留，避免「AI 这次漏了」误杀。
  for (const f of facts) {
    if (f.count_30d === 0 && !protectedIds.has(f.id)) f.status = "retired";
  }

  // 3. 冲突裁决（同一 dimension + condition 下存在相反 polarity）
  const groups = new Map<string, FactRow[]>();
  for (const f of facts) {
    if (f.status === "retired") continue;
    const key = `${f.dimension}::${f.condition}`;
    const list = groups.get(key) ?? [];
    list.push(f);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    const sides = new Map<string, FactRow[]>();
    for (const f of group) {
      const list = sides.get(f.polarity) ?? [];
      list.push(f);
      sides.set(f.polarity, list);
    }

    // 只有一边：有证据的争议条目恢复生效
    if (sides.size < 2) {
      for (const f of group) {
        if (f.count_30d > 0 && f.status === "disputed") f.status = "active";
      }
      continue;
    }

    const withEvidence = [...sides.entries()].filter(([, rows]) =>
      rows.some((r) => r.count_30d > 0)
    );
    const withoutEvidence = [...sides.entries()].filter(([, rows]) =>
      rows.every((r) => r.count_30d === 0)
    );

    // 只有一边有本月证据：有证据的生效；另一边只是「没被观察到」，
    // 标争议但绝不退休（可能被月度总结保护着）。
    if (withEvidence.length === 1) {
      for (const [, rows] of withEvidence) for (const r of rows) r.status = "active";
      for (const [, rows] of withoutEvidence) {
        for (const r of rows) if (r.status !== "retired") r.status = "disputed";
      }
      continue;
    }

    const ranked = withEvidence
      .map(([polarity, rows]) => {
        const best = rows.reduce((a, b) => (b.count_30d > a.count_30d ? b : a));
        return { polarity, rows, best, count: best.count_30d };
      })
      .sort((a, b) => b.count - a.count);

    const [first, second] = ranked;
    let winner: (typeof ranked)[number] | null = null;

    // 两边都只有 1 次 → 都退休
    if (first.count <= 1 && second.count <= 1) {
      for (const r of withEvidence.flatMap(([, rows]) => rows)) r.status = "retired";
    } else if (first.count !== second.count) {
      // 次数不同 → 多者胜
      winner = first;
    } else {
      // 次数相同且 >1 → 最近出现的胜；时间也一样就都退休
      const firstLatest = previousLastSeen.get(first.best.id) ?? first.best.last_seen ?? "";
      const secondLatest = previousLastSeen.get(second.best.id) ?? second.best.last_seen ?? "";
      if (firstLatest === secondLatest) {
        for (const r of withEvidence.flatMap(([, rows]) => rows)) r.status = "retired";
      } else {
        winner = firstLatest > secondLatest ? first : second;
      }
    }

    if (winner) {
      for (const r of winner.rows) r.status = "active";
      for (const side of ranked) {
        if (side.rows === winner.rows) continue;
        for (const r of side.rows) r.status = "retired";
      }
    }
  }

  // 4. 新主题 / 复活退休主题：本月 ≥3 次才允许进入 / 覆盖旧结论
  for (const theme of themes) {
    if (theme.days < 3) continue;

    const same = facts.find((f) => sameSlot(f, theme) && f.polarity === theme.polarity);
    // 已经生效的同向条目：上面已更新过
    if (same && same.status !== "retired") continue;
    // 已退休但本月证据仍不足 3 次：继续躺着
    if (same && same.status === "retired" && same.count_30d < 3) continue;

    const opposite = facts.find(
      (f) => sameSlot(f, theme) && f.polarity !== theme.polarity && f.status !== "retired"
    );

    if (opposite) {
      if (opposite.count_30d === 0) {
        // 旧结论本月没被观察到（靠月度总结保着）→ 标争议，不退休
        opposite.status = "disputed";
      } else if (theme.days >= 3 && theme.days >= opposite.count_30d) {
        // 新结论要足够硬才能顶掉旧的；次数相等时算「更近」，也允许覆盖
        opposite.status = "retired";
      } else {
        continue;
      }
    }

    if (same) {
      // 退休的重新出现且证据够 → 复活
      same.status = "active";
      same.count_30d = theme.days;
      same.last_seen = today;
      same.text = theme.text;
    } else {
      facts.push(makeRow(theme, "active", today, newId()));
    }
  }

  // 5. 活跃条数上限
  const active = facts.filter((f) => f.status === "active");
  if (active.length > MAX_ACTIVE_FACTS) {
    const keep = new Set(
      [...active]
        .sort((a, b) =>
          b.count_30d !== a.count_30d
            ? b.count_30d - a.count_30d
            : (b.last_seen ?? "").localeCompare(a.last_seen ?? "")
        )
        .slice(0, MAX_ACTIVE_FACTS)
        .map((f) => f.id)
    );
    for (const f of active) if (!keep.has(f.id)) f.status = "retired";
  }

  return facts;
}
