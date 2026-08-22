"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Button, Field, Input } from "@/components/ui";

export function RegisterForm({ next }: { next: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "CUSTOMER" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setBusy(false);
      setError(body?.error?.message ?? "Could not create your account.");
      return;
    }
    const signed = await signIn("credentials", { email: form.email, password: form.password, redirect: false });
    setBusy(false);
    if (signed?.error) router.push("/login");
    else router.push(next || "/");
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Name">
        <Input value={form.name} onChange={set("name")} autoComplete="name" required />
      </Field>
      <Field label="Email">
        <Input type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
      </Field>
      <Field label="Password" hint="At least 8 characters">
        <Input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" required minLength={8} />
      </Field>
      <Field label="I am a">
        <select
          value={form.role}
          onChange={set("role")}
          className="h-10 w-full rounded-md border border-[var(--line)] bg-white px-3 text-sm"
        >
          <option value="CUSTOMER">Customer — book tickets</option>
          <option value="ORGANISER">Organiser — list events</option>
        </select>
      </Field>
      {error ? <p className="text-sm text-[var(--marquee)]">{error}</p> : null}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Creating…" : "Create account"}
      </Button>
    </form>
  );
}
