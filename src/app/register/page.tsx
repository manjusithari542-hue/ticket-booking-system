import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { AuthShell } from "@/features/auth/auth-shell";
import { RegisterForm } from "@/features/auth/register-form";

export const dynamic = "force-dynamic";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect(next || "/");
  return (
    <AuthShell
      title="Create your account"
      subtitle="Book seats, or register as an organiser to list events."
      altHref={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      altLabel="Already have an account? Sign in →"
    >
      <RegisterForm next={next ?? ""} />
    </AuthShell>
  );
}
