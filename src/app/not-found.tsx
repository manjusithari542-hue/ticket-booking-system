import Link from "next/link";
import { Eyebrow } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto grid max-w-lg place-items-center px-4 py-24 text-center">
      <Eyebrow>404</Eyebrow>
      <h1 className="mt-3 font-display text-4xl text-[var(--ink)]">This seat doesn’t exist.</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">The page you’re looking for may have been moved or the show has ended.</p>
      <Link href="/" className="mt-6 rounded-md bg-[var(--marquee)] px-4 py-2.5 text-sm text-white hover:bg-[#9d1026]">
        Back to shows
      </Link>
    </main>
  );
}
