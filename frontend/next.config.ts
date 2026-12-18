import type { NextConfig } from "next";

// Di dev, /api diteruskan ke FastAPI. Di Compose, Caddy menangani /api langsung (lihat S5.2/S10).
const apiOrigin = process.env.API_ORIGIN ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Rewrite ke FastAPI menyangga isi permintaan di memori; bawaan 10 MB memotong unggahan rekaman yang lebih besar (socket hang up, 500).
  // Setara batas backend MAX_UPLOAD_MB (500).
  experimental: { proxyClientMaxBodySize: "500mb" },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }];
  },
};

export default nextConfig;
