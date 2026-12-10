import { getCompletionBuckets, type BucketRange } from "@/lib/stats";

// 首页完成率趋势：range=day|week|month，每页 7 个单位；offset=往前翻几页
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get("range");
  const range: BucketRange = raw === "week" || raw === "month" ? raw : "day";
  const offset = Math.max(0, Number(searchParams.get("offset") ?? 0) || 0);

  return Response.json(getCompletionBuckets(range, offset));
}
