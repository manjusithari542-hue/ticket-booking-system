import { handlers } from "@/auth";

// Credentials + bcrypt require the Node runtime (not edge).
export const runtime = "nodejs";
export const { GET, POST } = handlers;
