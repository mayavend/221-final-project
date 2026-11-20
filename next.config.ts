import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/glucose-qa": ["./scripts/glucose_stats.py"],
  },
};

export default nextConfig;
