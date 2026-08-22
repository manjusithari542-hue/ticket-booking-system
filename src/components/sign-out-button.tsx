"use client";
import { signOut } from "next-auth/react";
import { cn } from "@/lib/cn";

export function SignOutButton({ className }: { className?: string }) {
  return (
    <button
      onClick={() => signOut({ callbackUrl: "/" })}
      className={cn("text-sm text-[var(--muted)] hover:text-[var(--ink)]", className)}
    >
      Sign out
    </button>
  );
}
