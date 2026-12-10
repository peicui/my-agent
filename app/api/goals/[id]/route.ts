import db from "@/lib/db";
import { randomUUID } from "node:crypto";
import { nowLocal } from "@/lib/time";

const VALID_STATUS = ["active", "paused", "completed", "archived"];

// status → goal_events 的 event_type 映射
const EVENT_BY_STATUS: Record<string, string> = {
    paused: "paused",
    active: "resumed",      // 从暂停/完成恢复
    completed: "completed",
    archived: "abandoned",  // 归档 ≈ 放弃，历史保留
};

// 局部更新：title / why / status 任意组合，只有 status 变化才写 goal_events
export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const body = await request.json();
    const note = String(body.note ?? "");

    const current = db.prepare("SELECT * FROM goals WHERE id = ?").get(id) as
        | { archived_at: string | null }
        | undefined;
    if (!current) {
        return Response.json({ error: "目标不存在" }, { status: 404 });
    }

    const fields: string[] = [];
    const values: unknown[] = [];

    // 目标一旦确定不能改名
    if (body.title !== undefined) {
        return Response.json({ error: "目标名称不可修改" }, { status: 400 });
    }

    if (body.why !== undefined) {
        fields.push("why = ?");
        values.push(String(body.why));
    }

    const statusChanged = body.status !== undefined;
    if (statusChanged) {
        if (!VALID_STATUS.includes(body.status)) {
            return Response.json({ error: "非法的 status" }, { status: 400 });
        }
        const archivedAt = body.status === "archived"
            ? nowLocal()
            : current.archived_at;
        fields.push("status = ?", "archived_at = ?");
        values.push(body.status, archivedAt);
    }

    if (!fields.length) {
        return Response.json({ error: "没有要更新的字段" }, { status: 400 });
    }

    db.prepare(`UPDATE goals SET ${fields.join(", ")} WHERE id = ?`).run(...values, id);

    // 只有状态变化才留痕；改名/改动机不写生命周期事件
    if (statusChanged) {
        db.prepare(
            "INSERT INTO goal_events (id, goal_id, event_type, note, timestamp) VALUES (?, ?, ?, ?, ?)"
        ).run(randomUUID(), id, EVENT_BY_STATUS[body.status], note, nowLocal());
    }

    const updated = db.prepare("SELECT * FROM goals WHERE id = ?").get(id);
    return Response.json({ goal: updated });
}
