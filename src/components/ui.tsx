import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

/* A small, box-office-flavoured primitive kit. No hooks, so these render on
   either server or client. Visual language: printed ticket stock. */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-md px-4 h-10 text-sm font-medium transition-[transform,background,color,border-color] duration-150 active:translate-y-px disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2";
const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-[var(--marquee)] text-white hover:bg-[#9d1026]",
  secondary: "bg-transparent text-[var(--ink)] border border-[var(--line)] hover:bg-[var(--paper-2)]",
  ghost: "bg-transparent text-[var(--ink)] hover:bg-[var(--paper-2)]",
  danger: "bg-transparent text-[var(--marquee)] border border-[color-mix(in_srgb,var(--marquee)_40%,transparent)] hover:bg-[color-mix(in_srgb,var(--marquee)_8%,transparent)]",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: { variant?: ButtonVariant } & ComponentProps<"button">) {
  return <button className={cn(buttonBase, buttonVariants[variant], className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: { variant?: ButtonVariant } & ComponentProps<typeof Link>) {
  return <Link className={cn(buttonBase, buttonVariants[variant], className)} {...props} />;
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("rounded-[10px] border border-[var(--line)] bg-[var(--paper-2)]", className)}
      {...props}
    />
  );
}

type BadgeTone = "neutral" | "red" | "gold" | "green" | "dim";
const badgeTones: Record<BadgeTone, string> = {
  neutral: "bg-[var(--paper)] text-[var(--muted)] border-[var(--line)]",
  red: "bg-[color-mix(in_srgb,var(--marquee)_10%,transparent)] text-[var(--marquee)] border-[color-mix(in_srgb,var(--marquee)_30%,transparent)]",
  gold: "bg-[color-mix(in_srgb,var(--gild)_14%,transparent)] text-[#8a6520] border-[color-mix(in_srgb,var(--gild)_36%,transparent)]",
  green: "bg-[#e8f0e6] text-[#2f6b3a] border-[#c7ddc5]",
  dim: "bg-transparent text-[var(--muted)] border-[var(--line)]",
};
export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wide",
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("eyebrow", className)}>{children}</div>;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[var(--ink)]">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-[var(--muted)]">{hint}</span> : null}
    </label>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-md border border-[var(--line)] bg-white px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus-visible:border-[var(--marquee)]",
        className,
      )}
      {...props}
    />
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("animate-spin", className)} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed border-[var(--line)] bg-[var(--paper-2)] p-10 text-center">
      <div className="font-display text-xl text-[var(--ink)]">{title}</div>
      {children ? <div className="mx-auto mt-2 max-w-md text-sm text-[var(--muted)]">{children}</div> : null}
    </div>
  );
}
