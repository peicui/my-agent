import { getVision, setVision, getAllFacts } from "@/lib/profile";
import { getJobs } from "@/lib/profile-consolidate";

export async function GET() {
  return Response.json({
    vision: getVision(),
    facts: getAllFacts(),
    jobs: getJobs(),
  });
}

export async function POST(request: Request) {
  const body = await request.json();
  const vision = String(body.vision ?? "");
  setVision(vision);
  return Response.json({ vision });
}
