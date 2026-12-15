import { chatWithCoach, type CoachMessage } from "@/lib/agents/companion";

// 发一条消息，返回教练回复。
// 不保存会话：history 由前端带上本次打开面板以来的消息，服务端每次独立处理。
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const payload = (body ?? {}) as { message?: unknown; history?: unknown };
  const message = String(payload.message ?? "").trim();
  if (!message) {
    return Response.json({ error: "消息不能为空" }, { status: 400 });
  }

  const rawHistory = Array.isArray(payload.history)
    ? (payload.history as Array<Record<string, unknown>>)
    : [];
  const history: CoachMessage[] = rawHistory
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string"
    )
    .map((m) => ({
      role: m.role as CoachMessage["role"],
      content: m.content as string,
    }));

  try {
    const reply = await chatWithCoach(message, history);
    return Response.json({ reply });
  } catch (e) {
    console.error("[coach] 对话失败：", e);
    return Response.json(
      { error: "教练暂时没回应，请稍后重试。" },
      { status: 500 }
    );
  }
}
