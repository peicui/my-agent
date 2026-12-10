import db from "@/lib/db";

function localDate(): string {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

// 返回某天（默认今天）的 daily_log
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date") ?? localDate();
  const daily = db.prepare("SELECT * FROM daily_log WHERE date = ?").get(date);
  return Response.json({ daily: daily ?? null });
}
