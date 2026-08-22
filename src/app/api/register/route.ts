import { created, parseBody, route } from "@/lib/http";
import { prisma } from "@/lib/db";
import { Errors } from "@/lib/errors";
import { hashPassword } from "@/lib/password";
import { registerSchema } from "@/lib/schemas";

export const runtime = "nodejs";

// POST /api/register — self-service signup (customer or organiser only).
export const POST = route(async (req: Request) => {
  const body = await parseBody(req, registerSchema);
  const existing = await prisma.user.findUnique({ where: { email: body.email } });
  if (existing) throw Errors.conflict("An account with that email already exists");
  const user = await prisma.user.create({
    data: {
      email: body.email,
      name: body.name,
      role: body.role,
      passwordHash: await hashPassword(body.password),
    },
  });
  return created({ id: user.id, email: user.email, role: user.role });
});
