import { NextResponse } from "next/server";
import type { ZodError, ZodSchema } from "zod";
import { AppError, Errors } from "@/lib/errors";
import { translatePgError } from "@/lib/db";
import { getCorrelationId, log, newCorrelationId, withCorrelationId } from "@/lib/logger";

/** JSON success helpers. */
export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}
export function created<T>(data: T): NextResponse {
  return NextResponse.json(data, { status: 201 });
}
export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

function flattenZod(error: ZodError) {
  const flat = error.flatten();
  return { fieldErrors: flat.fieldErrors, formErrors: flat.formErrors };
}

/** Render any thrown value as the standard error envelope. */
export function errorResponse(err: unknown): NextResponse {
  let appErr: AppError;
  if (err instanceof AppError) {
    appErr = err;
  } else {
    const translated = translatePgError(err);
    if (translated) {
      appErr = translated;
    } else {
      appErr = Errors.internal();
      log.error("unhandled_error", {
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
  }
  const res = NextResponse.json(appErr.toEnvelope(), { status: appErr.httpStatus });
  const cid = getCorrelationId();
  if (cid) res.headers.set("x-correlation-id", cid);
  return res;
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response> | Response;

/**
 * Wrap a route handler: establish a correlation ID, log the request, and turn
 * any thrown AppError/Prisma error into the envelope. Handlers just throw.
 */
export function route<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req: Request, ctx: C) => {
    const incoming = req.headers.get("x-correlation-id");
    const cid = incoming && incoming.length <= 100 ? incoming : newCorrelationId();
    return withCorrelationId(cid, async () => {
      const start = Date.now();
      const path = safePath(req.url);
      try {
        const res = await handler(req, ctx);
        res.headers.set("x-correlation-id", cid);
        log.info("request", { method: req.method, path, status: res.status, ms: Date.now() - start });
        return res;
      } catch (err) {
        const res = errorResponse(err);
        log.warn("request_failed", {
          method: req.method,
          path,
          status: res.status,
          code: err instanceof AppError ? err.code : "INTERNAL",
          ms: Date.now() - start,
        });
        return res;
      }
    });
  };
}

function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** Parse and validate a JSON body, throwing a 422 on failure. */
export async function parseBody<T>(req: Request, schema: ZodSchema<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw Errors.validation("Request body must be valid JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw Errors.validation("Invalid request body", flattenZod(parsed.error));
  return parsed.data;
}

/** Parse and validate the query string, throwing a 422 on failure. */
export function parseQuery<T>(req: Request, schema: ZodSchema<T>): T {
  const url = new URL(req.url);
  const obj = Object.fromEntries(url.searchParams.entries());
  const parsed = schema.safeParse(obj);
  if (!parsed.success) throw Errors.validation("Invalid query parameters", flattenZod(parsed.error));
  return parsed.data;
}
