import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/authz";
import { AuthShell } from "@/features/auth/auth-shell";
import { LoginForm } from "@/features/auth/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect(next || "/");
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to hold seats and view your tickets."
      altHref={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}
      altLabel="New here? Create an account →"
    >
      <LoginForm next={next ?? ""} />
    </AuthShell>
  );
}
