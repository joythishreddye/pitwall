import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // No upgrade reminders: `next dev` stops writing its upgrade block into AGENTS.md (and takes it out), and dev and
    // build stop telling coding agents to upgrade. Dependabot still opens a pull request for a new Next.js release.
    agentUpgrade: false,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "media.formula1.com",
        pathname: "/**",
      },
    ],
  },
};

export default nextConfig;
