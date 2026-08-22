"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Button, Field, Input } from "@/components/ui";

const demos = [
  { role: "Customer", email: "customer1@boxoffice.test" },
  { role: "Organiser", email: "organiser@boxoffice.test" },
  { role: "Admin", email: "admin@boxoffice.test" },
];

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await signIn("credentials", { email, password, redirect: false });
    setBusy(false);
    if (res?.error) setError("Those credentials didn't match. Try again.");
    else router.push(next || "/");
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Email">
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </Field>
      <Field label="Password">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </Field>
      {error ? <p className="text-sm text-[var(--marquee)]">{error}</p> : null}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Signing in…" : "Sign in"}
      </Button>

      <div className="rounded-md border border-dashed border-[var(--line)] bg-[var(--paper)] p-3">
        <div className="mb-2 text-xs font-medium text-[var(--muted)]">Demo accounts · password <span className="font-mono">password123</span></div>
        <div className="flex flex-wrap gap-2">
          {demos.map((d) => (
            <button
              key={d.email}
              type="button"
              onClick={() => {
                setEmail(d.email);
                setPassword("password123");
              }}
              className="rounded-full border border-[var(--line)] bg-white px-3 py-1 text-xs hover:border-[var(--marquee)]"
            >
              {d.role}
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}
