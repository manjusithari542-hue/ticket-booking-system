import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { Eyebrow } from "@/components/ui";
import { listVenuesForShowCreation } from "@/server/organiser/queries";
import { CreateShowForm } from "@/features/organiser/create-show-form";

export const dynamic = "force-dynamic";

export default async function NewShowPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/organiser/shows/new");
  if (user.role !== "ORGANISER" && user.role !== "ADMIN") redirect("/");

  const venues = await listVenuesForShowCreation();

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <Link href="/organiser" className="text-sm text-[var(--muted)] hover:text-[var(--ink)]">
        ← Organiser
      </Link>
      <Eyebrow className="mt-4">New event</Eyebrow>
      <h1 className="mt-2 mb-6 font-display text-3xl text-[var(--ink)]">Create a show</h1>
      <p className="mb-6 -mt-4 text-sm text-[var(--muted)]">
        Creating a show materialises one seat row per seat in the chosen layout, so availability and
        holds are tracked per seat.
      </p>
      <CreateShowForm venues={venues.map((v) => ({ id: v.id, name: v.name, layouts: v.layouts, categories: v.categories }))} />
    </main>
  );
}
