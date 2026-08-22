import bcrypt from "bcryptjs";

// bcryptjs (pure JS) rather than native bcrypt — no node-gyp build on Windows/CI.
const ROUNDS = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
