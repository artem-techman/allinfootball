import type { Metadata } from "next";
import { LegalLayout, LegalSection } from "@/components/legal/LegalLayout";
import { buildMetadata } from "@/lib/seo/metadata";

// The shared AppShell sidebar reads search params, so render on demand (matches
// the rest of the app); the content itself is static.
export const dynamic = "force-dynamic";

export const metadata: Metadata = buildMetadata({
  title: "Privacy Policy",
  description: "What My Football Tracker collects, why, and how to ask us to remove it.",
  path: "/privacy",
});

/**
 * Keep this page in step with what the code actually stores:
 *  - feedback: src/app/api/feedback/route.ts (message, rating, email, page,
 *    session_id, user_agent)
 *  - analytics: GA4 via NEXT_PUBLIC_GA_ID in src/app/layout.tsx
 *  - browser storage: sidebar, feedback-card and highlights-mute preferences
 *  - accounts: src/lib/auth (email, club, matchday-email choice, last sign-in,
 *    sign-in method, country)
 *  - club picks: src/lib/club/picks.ts (club, visitor cookie id, country, account)
 *  - rate limits: src/lib/ratelimit (a hash of the IP address, kept two days)
 */
export default function PrivacyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="30 November 2026">
      <LegalSection heading="The short version">
        <p>
          You can use My Football Tracker without an account. If you choose to sign in, we store
          your email address and the club you follow. We measure page views with Google Analytics,
          we count which clubs fans pick, and we store feedback only if you send it. We don&apos;t
          sell data and we don&apos;t run betting ads.
        </p>
      </LegalSection>

      <LegalSection heading="Page views (Google Analytics)">
        <p>
          We use Google Analytics 4 to count page views and understand which pages are useful.
          Google collects the pages you visit, the site that sent you, your device and browser type
          and an approximate location derived from your IP address, and sets cookies to tell visits
          apart. You can block these cookies in your browser or use Google&apos;s{" "}
          <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer">
            opt-out add-on
          </a>
          ; the site works the same without them.
        </p>
      </LegalSection>

      <LegalSection heading="Feedback">
        <p>If you use the feedback form, we store:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>your message;</li>
          <li>a star rating, if you give one;</li>
          <li>your email address, if you give one (only so we can reply);</li>
          <li>the page you sent it from;</li>
          <li>a random id generated for that submission (not linked to you or to analytics);</li>
          <li>your browser&apos;s user-agent string (browser and device type).</li>
        </ul>
        <p>
          We use feedback only to fix and improve the site. It is never used for marketing or shared
          with advertisers. To have something you sent removed, email{" "}
          <a href="mailto:privacy@myfootballtracker.com">privacy@myfootballtracker.com</a>.
        </p>
      </LegalSection>

      <LegalSection heading="Accounts and My Club">
        <p>
          Accounts are optional. If you sign in, we store your email address, the club you follow,
          whether you want matchday emails, when you last signed in, and the country your connection
          came from at that moment (the country only, never your IP address). Sign-in uses a
          one-time code we email to you; we keep only a scrambled form of each code, and it expires
          after 10 minutes. Your session is kept in a secure cookie.
        </p>
        <p>
          Matchday emails go only to signed-in fans who leave them switched on: one before your
          club&apos;s match, with the line-ups when they are out, and one with the result. Every
          email has a one-click unsubscribe link, and you can turn them off on the My Club page. We
          never sell or share your email address. Emails are sent through our email provider,
          Resend.
        </p>
        <p>
          The club you pick is kept in a small cookie on your device, so the site can show it
          without you signing in. Each time a club is picked or changed we also record the club, the
          country the request came from, a random id stored in a cookie on your device, and your
          account if you are signed in. We use this to count how many fans follow each club. The
          random id is not linked to your name, email or analytics unless you sign in.
        </p>
      </LegalSection>

      <LegalSection heading="Protection against abuse">
        <p>
          To stop automated abuse of sign-in and other forms, we count requests per connection. The
          count is stored against a scrambled form of your IP address, which cannot be turned back
          into the address, and is deleted after two days.
        </p>
      </LegalSection>

      <LegalSection heading="Player of the Match votes">
        <p>
          When you vote, we store the match, the player you chose and either your account (if signed
          in) or a random device id in a cookie, so each fan votes once per match. Results are only
          ever shown as totals.
        </p>
      </LegalSection>

      <LegalSection heading="Stored in your browser">
        <p>
          A few display preferences stay on your device in local storage: whether the sidebar is
          collapsed, whether the feedback card is folded, and whether highlight videos start muted.
          We can&apos;t see them.
        </p>
      </LegalSection>

      <LegalSection heading="Other services">
        <p>
          Match data comes from API-Football; your browser doesn&apos;t talk to it directly. When
          you open a news story you go to the publisher&apos;s site, and when you play a highlight
          the video is served by YouTube. Their own privacy policies apply there.
        </p>
      </LegalSection>

      <LegalSection heading="Your rights">
        <p>
          Depending on where you live (for example under the UK or EU GDPR, or the CCPA), you can ask
          to see, correct or delete information about you. Email{" "}
          <a href="mailto:privacy@myfootballtracker.com">privacy@myfootballtracker.com</a>.
        </p>
      </LegalSection>

      <LegalSection heading="Changes">
        <p>
          If what we collect changes, we&apos;ll update this page and the date at the top.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
