import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker image small.
  output: "standalone",
  // The viewer package ships plain ES modules from the monorepo.
  transpilePackages: ["@aoe2-replays/viewer"],
  // Our images are pre-sized WebP files; skipping the optimizer avoids depending on sharp in the container.
  images: { unoptimized: true },
  // `next dev` would write its own apps/web/AGENTS.md; the repo's AGENTS.md is the only guide.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  async headers() {
    // Next injects inline scripts for hydration, hence 'unsafe-inline'; dev mode also needs eval.
    const dev = process.env.NODE_ENV !== "production";
    const csp = (frameAncestors: string) => [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self'",
      `frame-ancestors ${frameAncestors}`,
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Half a year of HTTPS only. Browsers ignore it over plain HTTP (local runs), and only this host is bound.
          { key: "Strict-Transport-Security", value: "max-age=15552000" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // Only the embedded viewer can be framed by other sites. It has no account
      // actions, and the session cookie (SameSite=Lax) isn't sent inside a foreign frame.
      { source: "/embed/:path*", headers: [{ key: "Content-Security-Policy", value: csp("*") }] },
      {
        source: "/((?!embed/).*)",
        headers: [
          { key: "Content-Security-Policy", value: csp("'none'") },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
