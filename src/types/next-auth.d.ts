import type { DefaultSession } from "next-auth";
import type { Role } from "@prisma/client";

// Carry the user's id and role through the session and JWT.
declare module "next-auth" {
  interface User {
    role: Role;
  }
  interface Session {
    user: {
      id: string;
      role: Role;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid: string;
    role: Role;
  }
}
