import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Pages about our own team, from before War Room was only for scouting.
  redirects: async () => [
    ...["/games", "/shots/:rest*", "/roster", "/games/:id/shots"].map((source) => ({ source, destination: "/scouting", permanent: false })),
    { source: "/playlists/players/:rest*", destination: "/playlists", permanent: false },
  ],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
