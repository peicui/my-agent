import db from "@/lib/db";

// 用户对 AI 小结的评价：准 / 不太准；传 null 表示取消评价
const REACTIONS = ["accurate", "inaccurate"] as const;
type Reaction = (typeof REACTIONS)[number] | null;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const body = await request.json().catch(() => ({}));
  const raw = body.reaction;

  if (raw !== null && !REACTIONS.includes(raw)) {
    return Response.json(
      { error: "reaction 只能是 accurate / inaccurate / null" },
      { status: 400 }
    );
  }

  const exists = db.prepare("SELECT 1 FROM reflections WHERE id = ?").get(id);
  if (!exists) {
    return Response.json({ error: "小结不存在" }, { status: 404 });
  }

  const reaction: Reaction = raw;
  db.prepare("UPDATE reflections SET user_reaction = ? WHERE id = ?").run(reaction, id);

  return Response.json({ id, reaction });
}
