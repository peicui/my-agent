import Database from 'better-sqlite3'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { seedIfEmpty } from "./seed"
//建数据库
const db = new Database(path.join(process.cwd(), 'data.db'))

//建表
/***
 * goals — 目标，每个目标一行
 * plans — 每天的计划，一行存一整套任务（items 是 JSON 字符串）
 * daily_log — 每天一条汇总（date 唯一）；submitted_at 有值 = 当天晚间反省已提交
 * profile — 只有一行（CHECK(id = 1)），存 vision 和 facts
 * reflections — AI 生成的小结（日/周/月）
 * goal_events — 目标生命周期流水
 *
 * 原 checkins 表已合并进 daily_log：一天只提交一次，不需要单独的问答流水表。
 */
db.exec(`
    CREATE TABLE IF NOT EXISTS goals(
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    why TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    track_questions TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT(datetime('now','localtime')),
    archived_at TEXT
);

CREATE TABLE IF NOT EXISTS goal_events(
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    note TEXT DEFAULT '',
    timestamp TEXT NOT NULL DEFAULT(datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS daily_log(
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL UNIQUE,
    energy INTEGER,
    free_text TEXT DEFAULT '',
    goal_metrics TEXT NOT NULL DEFAULT '{}',
    submitted_at TEXT
);


CREATE TABLE IF NOT EXISTS plans(
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    type TEXT NOT NULL,
    items TEXT NOT NULL DEFAULT '[]',
    suggestion TEXT DEFAULT '',
    evaluation TEXT DEFAULT '',
    capacity_limit INTEGER,
    completion TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS reflections(
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    date TEXT NOT NULL,
    text TEXT NOT NULL,
    user_reaction TEXT,
    input_text TEXT NOT NULL DEFAULT ''   -- 周/月回顾时用户写的原始补充（日回顾的原文在 daily_log.free_text）
);

CREATE TABLE IF NOT EXISTS profile(
    id INTEGER PRIMARY KEY CHECK(id = 1),
    vision TEXT DEFAULT '',
    onboarding_done INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
);

-- 长期模式（由周/月整理任务从 reflections + daily_log 提炼）
CREATE TABLE IF NOT EXISTS profile_facts(
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    dimension TEXT NOT NULL DEFAULT 'unspecified',
    condition TEXT NOT NULL DEFAULT 'unspecified',
    polarity TEXT NOT NULL DEFAULT 'unknown',
    status TEXT NOT NULL DEFAULT 'active',   -- active | disputed | retired
    count_7d INTEGER NOT NULL DEFAULT 0,
    count_30d INTEGER NOT NULL DEFAULT 0,
    first_seen TEXT,
    last_seen TEXT,
    updated_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
);

-- 整理任务的运行记录（懒触发用）
CREATE TABLE IF NOT EXISTS profile_jobs(
    name TEXT PRIMARY KEY,                   -- weekly | monthly
    last_run_at TEXT,
    last_error TEXT
)`)

// 迁移：旧库若没有 vision 列则补上（ALTER TABLE 不支持 IF NOT EXISTS）
const profileCols = db.prepare("PRAGMA table_info(profile)").all() as Array<{ name: string }>;
if (!profileCols.some((c) => c.name === "vision")) {
    db.exec("ALTER TABLE profile ADD COLUMN vision TEXT DEFAULT ''");
}

// 迁移：旧的 profile.facts（JSON 数组）→ profile_facts 表，然后删掉旧列
if (profileCols.some((c) => c.name === "facts")) {
    const row = db.prepare("SELECT facts FROM profile WHERE id = 1").get() as { facts: string } | undefined;
    let legacy: Array<{ fact?: string; confidence?: number; updated_at?: string }> = [];
    try {
        legacy = JSON.parse(row?.facts || "[]");
    } catch {
        legacy = [];
    }
    const existingCount = db.prepare("SELECT COUNT(*) AS c FROM profile_facts").get() as { c: number };
    if (existingCount.c === 0 && Array.isArray(legacy) && legacy.length) {
        const insert = db.prepare(`
            INSERT INTO profile_facts (id, text, dimension, condition, polarity, status, first_seen, last_seen, updated_at)
            VALUES (?, ?, 'unspecified', 'unspecified', 'unknown', 'active', ?, ?, datetime('now','localtime'))
        `);
        for (const f of legacy) {
            if (!f?.fact) continue;
            const seen = f.updated_at ?? null;
            insert.run(randomUUID(), String(f.fact), seen, seen);
        }
    }
    db.exec("ALTER TABLE profile DROP COLUMN facts");
}

// 迁移：旧库若 plans 没有 suggestion 列则补上
const planCols = db.prepare("PRAGMA table_info(plans)").all() as Array<{ name: string }>;
if (!planCols.some((c) => c.name === "suggestion")) {
    db.exec("ALTER TABLE plans ADD COLUMN suggestion TEXT DEFAULT ''");
}
// 迁移：旧库若 plans 没有 evaluation 列则补上（生成计划时存档的 AI 评估）
if (!planCols.some((c) => c.name === "evaluation")) {
    db.exec("ALTER TABLE plans ADD COLUMN evaluation TEXT DEFAULT ''");
}

// 迁移：daily_log 增加 submitted_at（晚间反省提交时间；有值即当天已提交）
const dailyCols = db.prepare("PRAGMA table_info(daily_log)").all() as Array<{ name: string }>;
if (!dailyCols.some((c) => c.name === "submitted_at")) {
    db.exec("ALTER TABLE daily_log ADD COLUMN submitted_at TEXT");
}

// 迁移：mood / wins / blockers 是从未写入过的占位列，删除（内容由 free_text 覆盖）
for (const col of ["mood", "wins", "blockers"]) {
    if (dailyCols.some((c) => c.name === col)) {
        db.exec(`ALTER TABLE daily_log DROP COLUMN ${col}`);
    }
}

// 迁移：reflections 增加 input_text（周/月回顾里用户写的原始补充文字）
const reflectionCols = db.prepare("PRAGMA table_info(reflections)").all() as Array<{ name: string }>;
if (!reflectionCols.some((c) => c.name === "input_text")) {
    db.exec("ALTER TABLE reflections ADD COLUMN input_text TEXT NOT NULL DEFAULT ''");
}

// 迁移：checkins 已合并进 daily_log（一天只提交一次），旧表直接丢弃
db.exec("DROP TABLE IF EXISTS checkins");

// 迁移：教练对话改为每次打开都是新会话、不再持久化，旧的 LangGraph checkpoint 表丢弃
db.exec("DROP TABLE IF EXISTS checkpoints; DROP TABLE IF EXISTS writes;");

// 迁移：时间统一成本地时区（schema 版本 1）
//
// 历史问题：SQLite 的 datetime('now') 返回 UTC，而页面按本地时间原样展示，
// 于是 created_at / timestamp / updated_at 全部少 8 小时（Asia/Shanghai）。
// 这里把旧库里的 UTC 值转成本地时间，只跑一次。此后的写入统一用本地口径：
//   SQL 默认值 → datetime('now','localtime')
//   代码写入   → lib/time.ts 的 nowLocal()
// daily_log.submitted_at 本来就是本地时间（checkin 里用 JS 本地 getter 生成），不动。
const schemaVersion = db.pragma("user_version", { simple: true }) as number;
if (schemaVersion < 1) {
    const utcColumns: Array<[string, string]> = [
        ["goals", "created_at"],
        ["goals", "archived_at"],
        ["goal_events", "timestamp"],
        ["plans", "created_at"],
        ["profile", "updated_at"],
        ["profile_facts", "updated_at"],
        ["profile_jobs", "last_run_at"],
    ];
    db.transaction(() => {
        for (const [table, column] of utcColumns) {
            // COALESCE 兜底：解析不了的值保持原样，绝不清空数据
            db.prepare(
                `UPDATE ${table} SET ${column} = COALESCE(datetime(${column}, 'localtime'), ${column}) WHERE ${column} IS NOT NULL`
            ).run();
        }
        db.pragma("user_version = 1");
    })();
}

seedIfEmpty(db)



export default db;

