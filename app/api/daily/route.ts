import db from "@/lib/db";
import { localDate } from "@/lib/time";

// 返回某天（默认今天）的 daily_log
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date") ?? localDate();
  const daily = db.prepare("SELECT * FROM daily_log WHERE date = ?").get(date);
  return Response.json({ daily: daily ?? null });
}
