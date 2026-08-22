import "@/lib/bootstrap-env";
import { prisma } from "@/lib/db";
import { seedDatabase } from "@/server/demo/seed";

/* eslint-disable no-console */
seedDatabase()
  .then(() => {
    console.log("\nDemo logins (password: password123)");
    console.log("  admin@boxoffice.test        (ADMIN)");
    console.log("  organiser@boxoffice.test    (ORGANISER)");
    console.log("  customer1@boxoffice.test    (CUSTOMER)");
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
