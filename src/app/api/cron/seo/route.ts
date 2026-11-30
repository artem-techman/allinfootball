import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/auth/secret";
import { warmForCrawlers } from "@/lib/seo/warm";
import { jobFailed, jobOk } from "@/lib/alerts";

/** GET /api/cron/seo — keeps crawlable pages fully saved (Vercel Cron, CRON_SECRET). */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const result = await warmForCrawlers();
    await jobOk("seo");
    return NextResponse.json(result);
  } catch (err) {
    await jobFailed("seo", err); // a cron's response body is read by no one
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
