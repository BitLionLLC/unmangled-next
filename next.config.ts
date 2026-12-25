import type { NextConfig } from "next";
import { securityHeaders } from "./security-headers";

const list = (headers: Record<string, string>) => Object.entries(headers).map(([key, value]) => ({ key, value }));

/**
 * Production is a folder of static files plus one Netlify function, so no server can
 * re-render a page and lose its script policy. In development, Next.js serves the
 * route.api.ts files itself; in production, netlify/functions/api.mts does.
 */
const production: NextConfig = { output: "export" };

const development: NextConfig = {
  pageExtensions: ["tsx", "ts", "api.ts"],
  headers: async () => {
    const { page, about, script } = securityHeaders(true);
    return [
      { source: "/:path*", headers: list(page) },
      { source: "/about", headers: list(about) }, // Later rules win.
      { source: "/_next/static/:path*", headers: list(script) },
    ];
  },
};

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  ...(process.env.NODE_ENV === "development" ? development : production),
};

export default config;
