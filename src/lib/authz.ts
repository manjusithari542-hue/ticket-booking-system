import "server-only";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { Errors } from "@/lib/errors";

export type SessionUser = {
  id: string;
  role: Role;
  email?: string | null;
  name?: string | null;
};

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    role: session.user.role,
    email: session.user.email,
    name: session.user.name,
  };
}

/** Throws 401 if not signed in. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw Errors.unauthenticated();
  return user;
}

/**
 * Throws 401 if not signed in, 403 if the role is not permitted. Every
 * organiser/admin route calls this; there is a test asserting a customer hitting
 * an organiser endpoint gets 403.
 */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) throw Errors.forbidden();
  return user;
}
