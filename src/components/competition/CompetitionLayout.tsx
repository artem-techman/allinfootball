import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { Crest } from "@/components/primitives/Crest";
import { JsonLd, breadcrumb } from "@/components/seo/JsonLd";
import { getCompetitionBySlug, COMPETITIONS } from "@/lib/constants/competitions";
import { currentSeasonYear } from "@/lib/season";

export type CompetitionTab = "fixtures" | "table" | "scorers" | "news";

const TABS: { id: CompetitionTab; label: string }[] = [
  { id: "fixtures", label: "Fixtures" },
  { id: "table", label: "Table" },
  { id: "scorers", label: "Scorers" },
  { id: "news", label: "News" },
];

const TAB_HEADING: Record<CompetitionTab, string> = {
  fixtures: "fixtures and results",
  table: "table",
  scorers: "top scorers",
  news: "news",
};

const LEAGUE_LOGO = (id: number) => `https://media.api-sports.io/football/leagues/${id}.png`;

/** Switcher order: the natural competition order — Premier League first, World
 *  Cup last (the tournament has ended). */
const SWITCHER_ORDER = [
  ...COMPETITIONS.filter((c) => c.slug !== "world-cup"),
  ...COMPETITIONS.filter((c) => c.slug === "world-cup"),
];

/**
 * Competition hub chrome (CLAUDE.md section 8): crest + name + country header and
 * a Fixtures / Table / Scorers / News tab bar. Each sub-page renders its own data
 * as children; the active tab is highlighted via the route.
 */
export async function CompetitionLayout({
  slug,
  active,
  title,
  subtitle,
  children,
}: {
  slug: string;
  active: CompetitionTab;
  /** Page-specific H1 (round pages: "Premier League gameweek 8"); defaults to the competition name. */
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const comp = getCompetitionBySlug(slug);
  if (!comp) notFound();
  const season = await currentSeasonYear(comp);
  // European leagues and UEFA cups run a split year (2025/26); MLS and the World
  // Cup are calendar-year (2026).
  const splitYear = (comp.type === "league" || comp.type === "cup") && comp.country !== "USA";
  const seasonLabel = splitYear ? `${season}/${`${(season + 1) % 100}`.padStart(2, "0")}` : `${season}`;

  return (
    <AppShell wide>
      <JsonLd
        data={breadcrumb([
          // /competition/premier-league itself is a redirect: point at a real page.
          { name: "Competitions", path: "/competition/premier-league/table" },
          { name: comp.name, path: `/competition/${slug}/${active}` },
        ])}
      />
      {/* league switcher — all nine competitions (World Cup first); switching keeps the active tab */}
      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {SWITCHER_ORDER.map((c) => {
          const isActive = c.slug === slug;
          return (
            <Link
              key={c.slug}
              href={`/competition/${c.slug}/${active}`}
              aria-current={isActive ? "page" : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-meta font-semibold transition-colors ${
                isActive
                  ? "border-accent-lime bg-accent-gradient text-text-on-accent"
                  : "border-hairline bg-card text-text-secondary hover:border-white/15 hover:text-text-primary"
              }`}
            >
              <Crest src={LEAGUE_LOGO(c.leagueId)} name={c.name} size={18} />
              {c.name}
            </Link>
          );
        })}
      </div>

      <header className="mb-5 flex items-center gap-4">
        <Crest src={LEAGUE_LOGO(comp.leagueId)} name={comp.name} size={52} priority />
        <div>
          {/* Each tab is its own page and says so: all four were headed
              "Premier League" (audit 2026-11-28, SEO-08). */}
          <h1 className="text-greeting text-text-primary">{title ?? `${comp.name} ${TAB_HEADING[active]}`}</h1>
          <p className="mt-0.5 text-meta text-text-secondary">
            {subtitle ?? `${comp.country} · Season ${seasonLabel}`}
          </p>
        </div>
      </header>

      <nav className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-hairline">
        {TABS.map((t) => {
          const isActive = t.id === active;
          return (
            <Link
              key={t.id}
              href={`/competition/${slug}/${t.id}`}
              aria-current={isActive ? "page" : undefined}
              className={`relative whitespace-nowrap px-3.5 py-2.5 text-meta font-semibold transition-colors ${
                isActive ? "text-text-primary" : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {t.label}
              {isActive && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent-gradient" />}
            </Link>
          );
        })}
      </nav>

      {children}
    </AppShell>
  );
}
