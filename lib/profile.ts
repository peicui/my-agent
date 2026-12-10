import db from "./db";
import { type FactRow, type FactStatus } from "./profile-facts";

// 长期模式存放在 profile_facts 表；active 的才会注入 prompt。
// 更新逻辑见 lib/profile-consolidate.ts（周增量 / 月淘汰）。

function toFactRow(row: {
  id: string;
  text: string;
  dimension: string;
  condition: string;
  polarity: string;
  status: string;
  count_7d: number;
  count_30d: number;
  first_seen: string | null;
  last_seen: string | null;
}): FactRow {
  return {
    ...row,
    status: row.status as FactStatus,
  };
}

/** 所有长期模式（含 disputed / retired），画像页展示用 */
export function getAllFacts(): FactRow[] {
  const rows = db
    .prepare("SELECT * FROM profile_facts ORDER BY count_30d DESC, last_seen DESC")
    .all() as Array<Parameters<typeof toFactRow>[0]>;
  return rows.map(toFactRow);
}

/** 只返回生效中的长期模式（注入 prompt 用） */
export function getFacts(): FactRow[] {
  const rows = db
    .prepare(
      "SELECT * FROM profile_facts WHERE status = 'active' ORDER BY count_30d DESC, last_seen DESC"
    )
    .all() as Array<Parameters<typeof toFactRow>[0]>;
  return rows.map(toFactRow);
}

export function factsToText(facts: FactRow[]): string {
  if (!facts.length) return "";
  return facts
    .map((f) =>
      f.count_30d > 0 ? `- ${f.text}（本月出现 ${f.count_30d} 次）` : `- ${f.text}`
    )
    .join("\n");
}

/** 整体覆盖写入（周/月整理后调用，在一个事务里） */
export function replaceFacts(facts: FactRow[]): void {
  const write = db.transaction(() => {
    db.prepare("DELETE FROM profile_facts").run();
    const insert = db.prepare(`
      INSERT INTO profile_facts
        (id, text, dimension, condition, polarity, status, count_7d, count_30d, first_seen, last_seen, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    `);
    for (const f of facts) {
      insert.run(
        f.id,
        f.text,
        f.dimension,
        f.condition,
        f.polarity,
        f.status,
        f.count_7d,
        f.count_30d,
        f.first_seen,
        f.last_seen
      );
    }
  });
  write();
}

// 长期画像/愿景（用户主动写的「我是谁、想成为谁、长期愿望」）
export function getVision(): string {
  const row = db.prepare("SELECT vision FROM profile WHERE id = 1").get() as
    | { vision: string }
    | undefined;
  return row?.vision ?? "";
}

export function setVision(vision: string): void {
  db.prepare(`
    INSERT INTO profile (id, vision, updated_at) VALUES (1, ?, datetime('now','localtime'))
    ON CONFLICT(id) DO UPDATE SET vision = excluded.vision, updated_at = excluded.updated_at
  `).run(vision);
}
