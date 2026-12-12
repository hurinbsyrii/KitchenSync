import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    formats: ["image/avif", "image/webp"],
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "@carbon/icons-react"],
  },
  outputFileTracingIncludes: {
    "/api/backend/*": [
      "./node_modules/@fontsource/noto-sans/files/noto-sans-*-400-normal.woff",
    ],
  },
};

export default nextConfig;
