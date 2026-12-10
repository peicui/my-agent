import db from "@/lib/db";
import { generateText } from "@/lib/chat";
import { buildPlanEvaluatePrompt } from "@/lib/prompts";
import { getFacts, factsToText, getVision } from "@/lib/profile";
import { getRecentHistory, localDate } from "@/lib/history";
import { getMorningWindow } from "@/lib/morning-window";

// AI 评估计划草稿：必须在生成时段内、且当天还没有正式计划时才能用
export async function POST(request: Request) {
  const existingPlan = db
    .prepare("SELECT id FROM plans WHERE date = ? AND type = 'day' LIMIT 1")
    .get(localDate(0)) as { id: string } | undefined;
  const window = getMorningWindow(Boolean(existingPlan));

  if (!window.canGenerate) {
    return Response.json(
      { error: "现在不能做 AI 评估：计划已生成或已过生成时段。", window },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const tasks = Array.isArray(body.tasks) ? body.tasks : [];
  if (!tasks.length) {
    return Response.json({ error: "没有可评估的任务。", window }, { status: 400 });
  }

  const prompt = buildPlanEvaluatePrompt({
    tasks,
    vision: getVision(),
    profileFacts: factsToText(getFacts()),
    history: getRecentHistory(7),
  });

  try {
    const evaluation = await generateText(prompt);
    return Response.json({ evaluation });
  } catch (e) {
    // 同 draft：原始错误对用户没有意义，记录到服务端日志即可
    console.error("[plan/evaluate] AI 评估失败：", e);
    return Response.json(
      { error: "AI 这次没能给出评估，请再点一次「AI 评估我的计划」。" },
      { status: 502 }
    );
  }
}
