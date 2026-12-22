import type { NextConfig } from "next";

const djangoBackendUrl = process.env.DJANGO_BACKEND_URL || "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      {
        source: "/api/:path*/",
        destination: `${djangoBackendUrl}/api/:path*/`,
      },
      {
        source: "/api/:path*",
        destination: `${djangoBackendUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
