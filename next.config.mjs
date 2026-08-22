/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // These are server-only native/CJS packages; keep them out of the bundler.
  serverExternalPackages: ["bcryptjs", "nodemailer", "qrcode", "@prisma/client"],
  eslint: {
    // Lint is run explicitly in CI via `npm run lint`; don't fail production builds on it.
    ignoreDuringBuilds: true,
  },
  experimental: {
    // The in-process reaper + outbox worker boot from instrumentation.ts.
    // instrumentation is stable in Next 15, but we keep server actions body limit sane.
    serverActions: {
      bodySizeLimit: "1mb",
    },
  },
};

export default nextConfig;
