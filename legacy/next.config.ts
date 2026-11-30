import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
  allowedDevOrigins: [
    "preview-chat-89eea3b4-39dd-414c-bbe9-aeb7158c9aea.space-z.ai",
  ],
};

export default nextConfig;
