import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // No upgrade reminders: `next dev` stops writing its upgrade block into AGENTS.md (and takes it out), and dev and
    // build stop telling coding agents to upgrade. Dependabot still opens a pull request for a new Next.js release.
    agentUpgrade: false,
  },
  // Link scrapers that read only the page's head, so its title and card must be there before it's sent. This replaces
  // Next's own list: these are its names, with any other "bot" (but not a CUBOT, which is a phone), Bluesky's (Cardyb)
  // and Mastodon's added.
  htmlLimitedBots:
    /[\w-]-Google|Google-[\w-]|Chrome-Lighthouse|Slurp|baiduspider|yandex|sogou|tumblr|vkShare|quora link preview|ia_archiver|BingPreview|facebookexternalhit|facebookcatalog|WhatsApp|SkypeUriPreview|Yeti|googleweblight|(?:^|[^u])bot|Cardyb|Mastodon/i,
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
