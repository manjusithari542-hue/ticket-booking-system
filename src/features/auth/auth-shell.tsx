import Link from "next/link";
import type { ReactNode } from "react";

/** Two-panel auth layout: an editorial "box office window" on the left, form on the right. */
export function AuthShell({
  title,
  subtitle,
  children,
  altHref,
  altLabel,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  altHref: string;
  altLabel: string;
}) {
  return (
    <main className="mx-auto grid max-w-5xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-2 md:py-20">
      <div className="hidden rounded-2xl bg-[var(--house)] p-8 md:flex md:flex-col md:justify-between">
        <div className="text-[11px] uppercase tracking-[0.3em] text-[var(--stage)]">Box Office</div>
        <div>
          <div className="mb-4 flex gap-1.5" aria-hidden>
            {Array.from({ length: 9 }).map((_, i) => (
              <span key={i} className="h-2 w-2 rounded-full" style={{ background: "var(--stage)", opacity: 0.85 }} />
            ))}
          </div>
          <h2 className="font-display text-3xl leading-tight text-[#f4eee1]">
            Every seat, held in real time.
          </h2>
          <p className="mt-3 max-w-sm text-sm text-white/60">
            A hold keeps your seats while you check out; a signed QR ticket lands in your inbox the
            moment you confirm.
          </p>
        </div>
      </div>

      <div className="self-center">
        <h1 className="font-display text-2xl text-[var(--ink)]">{title}</h1>
        <p className="mt-1 mb-6 text-sm text-[var(--muted)]">{subtitle}</p>
        {children}
        <p className="mt-6 text-sm text-[var(--muted)]">
          <Link href={altHref} className="text-[var(--marquee)] underline-offset-2 hover:underline">
            {altLabel}
          </Link>
        </p>
      </div>
    </main>
  );
}
