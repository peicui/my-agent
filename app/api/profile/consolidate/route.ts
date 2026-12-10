import { maybeRunProfileConsolidation } from "@/lib/profile-consolidate";

const PERIODS = ["weekly", "monthly", "auto"] as const;
type Period = (typeof PERIODS)[number];

// 手动整理画像：period=weekly（本周）/ monthly（本月）/ auto（到期才跑）
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const raw = body.period;

  if (raw !== undefined && !PERIODS.includes(raw as Period)) {
    return Response.json({ error: "period 只能是 weekly / monthly / auto" }, { status: 400 });
  }

  const result = await maybeRunProfileConsolidation({
    period: (raw as Period | undefined) ?? "auto",
  });

  if (result.ran.length === 0 && result.errors.length > 0) {
    return Response.json(result, { status: 502 });
  }

  return Response.json(result);
}
