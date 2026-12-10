import db from "@/lib/db";
import { randomUUID } from "node:crypto";
import { nowLocal } from "@/lib/time";

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");

    let goals;
    if (status && status !== "all") {
        goals = db
            .prepare("SELECT * FROM goals WHERE status = ? ORDER BY priority ASC, created_at ASC")
            .all(status);
    } else if (status === "all") {
        goals = db
            .prepare("SELECT * FROM goals ORDER BY status, priority ASC, created_at ASC")
            .all();
    } else {
        goals = db
            .prepare("SELECT * FROM goals WHERE status = 'active' ORDER BY priority ASC, created_at ASC")
            .all();
    }

    return Response.json({ goals });
}
export async function POST(request: Request) {
    const body = await request.json();

    // 1. 处理字段，给默认值
    const id = randomUUID();
    const title = String(body.title ?? "").trim();
    if (!title) {
        return Response.json({ error: "title 必填" }, { status: 400 });
    }
    const description = String(body.description ?? "");
    const why = String(body.why ?? "");
    const priority = Number(body.priority ?? 3);
    const track_questions = Array.isArray(body.track_questions)
        ? body.track_questions
        : [];

    // 2. 插入 goals（track_questions 数组要 JSON.stringify 成字符串）
    db.prepare(`
    INSERT INTO goals (id, title, description, why, status, priority, track_questions, created_at)
    VALUES (@id, @title, @description, @why, 'active', @priority, @track_questions, @created_at)
  `).run({
        id, title, description, why, priority,
        track_questions: JSON.stringify(track_questions),
        created_at: nowLocal(),
    });

    // 3. 写生命周期事件
    db.prepare(`
    INSERT INTO goal_events (id, goal_id, event_type, note, timestamp)
    VALUES (@id, @goal_id, 'created', '', @timestamp)
  `).run({ id: randomUUID(), goal_id: id, timestamp: nowLocal() });

    // 4. 查回新目标返回
    const goal = db.prepare("SELECT * FROM goals WHERE id = ?").get(id);
    return Response.json({ goal }, { status: 201 });
}
