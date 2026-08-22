import { z } from "zod";

/** Shared Zod schemas used at HTTP boundaries and by Auth.js. */

export const emailSchema = z.string().email().max(200).toLowerCase().trim();
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(200);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().min(1).max(120).trim(),
  // Self-service registration is customer or organiser only; admins are seeded.
  role: z.enum(["CUSTOMER", "ORGANISER"]).default("CUSTOMER"),
});

export const seatIdList = z
  .array(z.string().min(1))
  .min(1, "Select at least one seat")
  .max(10, "A single hold may cover at most 10 seats");

export const createHoldSchema = z.object({
  showId: z.string().min(1),
  seatIds: seatIdList,
});

export const createBookingSchema = z.object({
  holdToken: z.string().min(1),
});

export const joinWaitlistSchema = z.object({
  showId: z.string().min(1),
  categoryId: z.string().min(1),
});

export const createShowSchema = z.object({
  title: z.string().min(1).max(160).trim(),
  kind: z.enum(["MOVIE", "CONCERT"]),
  description: z.string().max(600).optional(),
  posterHue: z.coerce.number().int().min(0).max(360).optional(),
  venueId: z.string().min(1),
  layoutId: z.string().min(1),
  startsAt: z.string().datetime(),
  doorsAt: z.string().datetime().optional(),
  prices: z
    .array(z.object({ categoryId: z.string().min(1), priceMinor: z.coerce.number().int().nonnegative() }))
    .min(1, "Set a price for at least one category"),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
