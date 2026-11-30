"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatLongDate, todayKey } from "@/lib/utils/date";

/**
 * "Today" on the server is today in the UK. For a visitor elsewhere it can
 * already be tomorrow there, or still yesterday: in New York on a Saturday
 * evening, /matches/today listed Sunday (audit 2026-11-28, BUG-09). This says
 * so and links to the visitor's own day. It appears only when the two differ,
 * and only after the page has loaded (the server cannot know the time zone).
 */
export function LocalDayHint({ ukDateKey }: { ukDateKey: string }) {
  const [localKey, setLocalKey] = useState<string | null>(null);

  useEffect(() => {
    try {
      const key = todayKey(Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (key !== ukDateKey) setLocalKey(key);
    } catch {
      /* unknown time zone: say nothing */
    }
  }, [ukDateKey]);

  if (!localKey) return null;
  const weekday = formatLongDate(localKey).split(",")[0];
  return (
    <p className="mt-2 text-meta text-text-secondary">
      These are the matches for {formatLongDate(ukDateKey).split(",")[0]} in the UK. It is {weekday} where you are:{" "}
      <Link href={`/matches/${localKey}`} className="font-semibold text-text-primary underline underline-offset-2">
        see {weekday}&apos;s matches
      </Link>
      .
    </p>
  );
}
