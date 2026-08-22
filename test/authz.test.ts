import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the Auth.js session accessor so we can drive role scenarios directly.
vi.mock("@/auth", () => ({ auth: vi.fn() }));

import { auth } from "@/auth";
import { requireRole, requireUser } from "@/lib/authz";

const mockAuth = auth as unknown as ReturnType<typeof vi.fn>;

describe("authz (server-side authorization)", () => {
  beforeEach(() => mockAuth.mockReset());

  it("requireUser throws 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    await expect(requireUser()).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHENTICATED" });
  });

  it("a customer hitting an organiser-only route gets 403", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "CUSTOMER" } });
    await expect(requireRole("ORGANISER", "ADMIN")).rejects.toMatchObject({
      httpStatus: 403,
      code: "FORBIDDEN",
    });
  });

  it("allows a permitted role through", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", role: "ORGANISER" } });
    await expect(requireRole("ORGANISER")).resolves.toMatchObject({ id: "u1", role: "ORGANISER" });
  });
});
