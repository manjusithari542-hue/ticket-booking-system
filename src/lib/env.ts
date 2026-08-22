import { z } from "zod";

/**
 * Validated, typed environment. Import `env` anywhere instead of touching
 * `process.env` directly, so a missing or malformed variable fails loudly at
 * boot rather than as `undefined` deep inside a request.
 *
 * In tests, vitest's global setup rewrites DATABASE_URL to TEST_DATABASE_URL
 * before this module is imported, so nothing here needs a test branch.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),

  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 chars"),
  AUTH_URL: z.string().url().default("http://localhost:3000"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),

  HOLD_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  OFFER_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  REAPER_INTERVAL_MS: z.coerce.number().int().positive().default(30_000),
  HOLD_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),

  QR_SECRET: z.string().min(16, "QR_SECRET must be at least 16 chars"),

  EMAIL_PROVIDER: z.enum(["console", "ethereal", "resend"]).default("console"),
  EMAIL_FROM: z.string().default("Box Office <tickets@example.com>"),
  RESEND_API_KEY: z.string().optional().default(""),
  ETHEREAL_USER: z.string().optional().default(""),
  ETHEREAL_PASS: z.string().optional().default(""),
  OUTBOX_WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(5_000),

  RUN_BACKGROUND_WORKERS: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    // eslint-disable-next-line no-console
    console.error(`\nInvalid environment configuration:\n${issues}\n`);
    throw new Error("Invalid environment configuration");
  }
  return parsed.data;
}

export const env = load();
export type Env = typeof env;
