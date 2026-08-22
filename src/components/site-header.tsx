import Link from "next/link";
import { getCurrentUser } from "@/lib/authz";
import { SignOutButton } from "@/components/sign-out-button";

/** Front-of-house header. Nav adapts to the signed-in role. */
export async function SiteHeader() {
  const user = await getCurrentUser();
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--paper)_88%,transparent)] backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="group flex items-center gap-2.5">
          <TicketMark />
          <span className="font-display text-lg tracking-tight text-[var(--ink)]">Box Office</span>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-4">
          <Link href="/" className="hidden rounded-md px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--paper-2)] sm:block">
            Browse
          </Link>
          {user ? (
            <>
              <Link href="/account/tickets" className="rounded-md px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--paper-2)]">
                My tickets
              </Link>
              {(user.role === "ORGANISER" || user.role === "ADMIN") && (
                <Link href="/organiser" className="rounded-md px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--paper-2)]">
                  Organiser
                </Link>
              )}
              {user.role === "ADMIN" && (
                <Link href="/admin" className="rounded-md px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--paper-2)]">
                  Admin
                </Link>
              )}
              <div className="ml-2 hidden items-center gap-3 border-l border-[var(--line)] pl-4 sm:flex">
                <span className="text-sm text-[var(--muted)]">{user.name}</span>
                <SignOutButton />
              </div>
            </>
          ) : (
            <>
              <Link href="/login" className="rounded-md px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--paper-2)]">
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-md bg-[var(--ink)] px-3.5 py-2 text-sm text-[var(--paper)] hover:bg-black"
              >
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function TicketMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden>
      <path
        d="M3 7.5A1.5 1.5 0 0 1 4.5 6h17A1.5 1.5 0 0 1 23 7.5V11a2 2 0 0 0 0 4v3.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 3 18.5V15a2 2 0 0 0 0-4V7.5Z"
        fill="var(--marquee)"
      />
      <path d="M13 6v14" stroke="var(--paper)" strokeWidth="1.5" strokeDasharray="1 2.4" />
    </svg>
  );
}
