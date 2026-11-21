import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/backend/*": [
      "./node_modules/@fontsource/noto-sans/files/noto-sans-*-400-normal.woff",
    ],
  },
};

export default nextConfig;
