import {
  getCoachHistory,
  chatWithCoach,
  clearCoachHistory,
} from "@/lib/agents/companion";

// 读取历史对话（长期记忆存在 data.db 里）
export async function GET() {
  try {
    const messages = await getCoachHistory();
    return Response.json({ messages });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "读取对话失败" },
      { status: 500 }
    );
  }
}

// 发一条消息，返回教练回复
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const message = String((body as { message?: unknown })?.message ?? "").trim();
  if (!message) {
    return Response.json({ error: "消息不能为空" }, { status: 400 });
  }

  try {
    const reply = await chatWithCoach(message);
    return Response.json({ reply });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "教练暂时没回应" },
      { status: 500 }
    );
  }
}

// 清空对话（不影响目标、计划、画像等数据）
export async function DELETE() {
  try {
    await clearCoachHistory();
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "清空失败" },
      { status: 500 }
    );
  }
}
