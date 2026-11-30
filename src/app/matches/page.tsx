import type { Metadata } from "next";
import { CalendarShell } from "@/components/calendar/CalendarShell";
import { todayKey } from "@/lib/utils/date";
import { buildMetadata } from "@/lib/seo/metadata";
import { competitionListSentence } from "@/lib/seo/copy";

export const dynamic = "force-dynamic";

// /matches shows today's list, exactly as /matches/today does: one of the two
// has to be the canonical URL, and /matches/today is the one linked and shared
// (audit 2026-11-28, SEO-12).
export const metadata: Metadata = buildMetadata({
  title: "Football matches today: fixtures, kick-off times & live scores",
  absoluteTitle: true,
  description: `Live scores and fixtures across ${competitionListSentence()}.`,
  path: "/matches/today",
});

export default function MatchesPage() {
  return <CalendarShell dateKey={todayKey()} relative="today" />;
}
