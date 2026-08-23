import "@/lib/bootstrap-env";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { prisma } from "@/lib/db";

/** Use the full Chromium build Playwright installed (avoids needing headless_shell). */
function findChrome(): string | undefined {
  const base = resolve(process.env.LOCALAPPDATA || `${process.env.USERPROFILE}/AppData/Local`, "ms-playwright");
  if (!existsSync(base)) return undefined;
  for (const d of readdirSync(base)) {
    if (d.startsWith("chromium-") && !d.includes("headless")) {
      const p = resolve(base, d, "chrome-win", "chrome.exe");
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

/**
 * Captures the README screenshots from the running dev server (http://localhost:3000).
 * Usage: start `npm run dev`, seed, then `npx tsx scripts/screenshots.ts`.
 */
const BASE = process.env.APP_BASE_URL || "http://localhost:3000";
const OUT = resolve(process.cwd(), "docs/screenshots");

async function main() {
  mkdirSync(OUT, { recursive: true });
  const show = await prisma.show.findFirstOrThrow({ where: { title: { contains: "Interstellar" } } });
  await prisma.$disconnect();

  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1024 }, deviceScaleFactor: 2 });
  const page = await context.newPage();

  // Sign in as the customer demo account.
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Customer" }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15000 });

  // Browse grid.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(OUT, "browse.png") });

  // Seat map: select a few available seats to show selection + checkout total.
  await page.goto(`${BASE}/shows/${show.id}`, { waitUntil: "networkidle" });
  await page.waitForSelector("button[data-seat]");
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const avail = [...document.querySelectorAll("button[data-seat]")].filter((b) =>
      (b.getAttribute("aria-label") || "").includes("available"),
    );
    // three premium-ish seats in the middle for a nice composition
    [40, 41, 42].forEach((i) => (avail[i] as HTMLButtonElement | undefined)?.click());
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(OUT, "seat-map.png") });

  // Hold → confirm → stub.
  await page.getByRole("button", { name: /Hold \d+ seat/ }).click();
  await page.getByRole("button", { name: "Confirm booking" }).click({ timeout: 15000 });
  await page.waitForURL(/\/booking\//, { timeout: 20000 });
  await page.waitForSelector("img[alt^='QR ticket']", { timeout: 15000 });
  await page.waitForTimeout(600); // let the stub slide-in settle
  await page.screenshot({ path: resolve(OUT, "ticket-stub.png") });

  await browser.close();
  // eslint-disable-next-line no-console
  console.log("✓ screenshots written to docs/screenshots/");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
