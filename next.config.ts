import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            // The page talks to this server and nothing else: her model and
            // the weather are reached by the server. A library in the page
            // that phones home on its own (MediaPipe's usage logging,
            // docs/design.md 4.9) is stopped here. data: and blob: stay in
            // the page (Iki reads her textures from data: URLs).
            key: "Content-Security-Policy",
            value: "connect-src 'self' data: blob:",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
