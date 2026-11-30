"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SignInOptions, type SignInMethods } from "./SignInOptions";

/** Account box on My Club: sign in, matchday email switch, change club, sign out. */
export function AccountPanel({
  email,
  matchdayEmail,
  clubName,
  methods,
}: {
  email: string | null;
  matchdayEmail: boolean;
  clubName: string;
  methods: SignInMethods;
}) {
  const router = useRouter();
  const [on, setOn] = useState(matchdayEmail);
  const [busy, setBusy] = useState(false);

  /** Returns whether the server accepted the change. */
  async function post(path: string, body: unknown): Promise<boolean> {
    setBusy(true);
    const ok = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then((res) => res.ok)
      .catch(() => false);
    setBusy(false);
    return ok;
  }

  return (
    <section className="rounded-card border border-hairline bg-card p-card">
      <p className="text-cardtitle text-text-primary">Your account</p>
      {email ? (
        <>
          <p className="mt-1 text-meta text-text-secondary">
            Signed in as <span className="font-semibold text-text-primary">{email}</span>
          </p>
          <label className="mt-4 flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={on}
              disabled={busy}
              onChange={async (e) => {
                const want = e.target.checked;
                setOn(want);
                // Not saved: show the truth, not the click.
                if (!(await post("/api/me", { matchdayEmail: want }))) setOn(!want);
              }}
              className="mt-0.5 h-4 w-4 accent-[var(--accent-lime)]"
            />
            <span className="text-meta text-text-primary">
              Matchday email for {clubName}
              <span className="block text-[12px] text-text-muted">Lineups about an hour before kickoff, then the result and scorers.</span>
            </span>
          </label>
        </>
      ) : methods.google || methods.email ? (
        <>
          <p className="mb-4 mt-1 text-meta text-text-secondary">
            Sign in to keep {clubName} on every device and get the matchday email. No password.
          </p>
          <SignInOptions compact methods={methods} onDone={() => router.refresh()} />
        </>
      ) : (
        <p className="mt-1 text-meta text-text-secondary">
          {clubName} is saved on this device. Accounts and the matchday email are coming soon.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-4 border-t border-hairline pt-4 text-meta">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            await post("/api/me", { clubId: null });
            router.refresh();
          }}
          className="font-semibold text-text-secondary hover:text-text-primary"
        >
          Change club
        </button>
        {email && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              await post("/api/auth/logout", {});
              router.refresh();
            }}
            className="font-semibold text-text-secondary hover:text-text-primary"
          >
            Sign out
          </button>
        )}
      </div>
    </section>
  );
}
