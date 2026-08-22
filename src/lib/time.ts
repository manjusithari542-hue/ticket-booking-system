/**
 * Time is UTC everywhere. `Date` is a UTC instant internally and Prisma maps it
 * to `timestamptz`; the venue's wall-clock timezone is stored separately on the
 * Venue and only applied at the display edge. Nothing here uses local time.
 */

export function nowUtc(): Date {
  return new Date();
}

export function addSeconds(base: Date, seconds: number): Date {
  return new Date(base.getTime() + seconds * 1000);
}

export function secondsUntil(target: Date, from: Date = new Date()): number {
  return Math.round((target.getTime() - from.getTime()) / 1000);
}

export function isPast(target: Date, from: Date = new Date()): boolean {
  return target.getTime() <= from.getTime();
}

/** Render a UTC instant in a venue's timezone for humans (display edge only). */
export function formatInZone(
  instant: Date,
  timeZone: string,
  opts: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
  },
): string {
  return new Intl.DateTimeFormat("en-IN", { ...opts, timeZone }).format(instant);
}
