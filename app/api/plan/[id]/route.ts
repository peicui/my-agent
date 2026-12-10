import db from "@/lib/db";
import { randomUUID } from "node:crypto";
import { isPlanLocked } from "@/lib/morning-window";

// 计划任务的操作：toggle(勾选) / edit(改文本) / delete(删) / add(加)
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  const action = body.action ?? "toggle";

  // 计划已经存在 = 已生成过 → 锁定，只允许勾选完成状态，不允许改动内容
  if (action !== "toggle" && isPlanLocked(true)) {
    return Response.json(
      { error: "今天的计划已经生成，不能再编辑任务；只能勾选完成状态。" },
      { status: 403 }
    );
  }

  const plan = db.prepare("SELECT * FROM plans WHERE id = ?").get(id) as
    | { items: string }
    | undefined;
  if (!plan) return Response.json({ error: "计划不存在" }, { status: 404 });

  const items = JSON.parse(plan.items || "[]") as Array<{
    id: string;
    goal_id: string | null;
    goal_title: string;
    task: string;
    done: boolean;
    effort?: string | null;
  }>;

  if (action === "toggle") {
    const task = items.find((t) => t.id === body.task_id);
    if (task) {
      task.done = Boolean(body.done);
      // 完成时记录费力程度（easy/medium/hard），取消完成时清空
      task.effort = task.done ? (body.effort ?? task.effort ?? null) : null;
    }
  } else if (action === "edit") {
    const task = items.find((t) => t.id === body.task_id);
    if (task) task.task = String(body.task ?? "");
  } else if (action === "delete") {
    const idx = items.findIndex((t) => t.id === body.task_id);
    if (idx >= 0) items.splice(idx, 1);
  } else if (action === "add") {
    items.push({
      id: randomUUID(),
      goal_id: body.goal_id ?? null,
      goal_title: body.goal_title ?? "未分类",
      task: String(body.task ?? "新任务"),
      done: false,
      effort: null,
    });
  }

  db.prepare("UPDATE plans SET items = ? WHERE id = ?").run(JSON.stringify(items), id);

  return Response.json({ items });
}
