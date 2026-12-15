import type { MetadataRoute } from "next";

/**
 * robots. Since 2026-10-15 match, matchday and team pages are open: robots get
 * SAVED data only (apiGet refuses provider requests for crawlers; finished
 * matches are archived, head-to-head and team profiles pre-saved by
 * /api/cron/seo), so crawling can't touch the API quota. Player pages opened
 * the same way (built from saved profiles). Still closed: the API and personal
 * pages. AI assistants get a map of the site at /llms.txt.
 */
/**
 * Robots that take pages and send no one back: AI training crawlers, SEO tools
 * and a search engine with no audience here. Measured over 17 Nov–15 Dec 2026
 * they made about a third of all page loads. The firewall denies them anyway
 * (rule "Deny useless crawlers"); this tells the polite ones first. Search
 * engines and AI assistants that answer people's questions stay welcome.
 */
const UNWELCOME = [
  "ShapBot",
  "Bytespider",
  "TikTokSpider",
  "ElevenlabsCrawler",
  "Reflectionbot",
  "meta-externalagent",
  "MJ12bot",
  "SemrushBot",
  "SERankingBacklinksBot",
  "AhrefsBot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "Barkrowler",
  "YandexBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/coach/", "/referee/", "/stadium/", "/api/", "/my-club", "/unsubscribe"],
      },
      { userAgent: UNWELCOME, disallow: "/" },
    ],
    sitemap: "https://myfootballtracker.com/sitemap.xml",
    host: "https://myfootballtracker.com",
  };
}
