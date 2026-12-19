import type { NextConfig } from "next";

// L'interface appelle /api/v1/… sur son propre domaine ; Next.js relaie vers l'API NestJS.
const apiUrl = process.env.API_URL ?? "http://localhost:3000";

const config: NextConfig = {
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${apiUrl}/api/v1/:path*` }];
  },
};

export default config;
