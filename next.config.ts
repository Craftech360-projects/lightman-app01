import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ensure compatibility with older Chromium
  reactStrictMode: true,

  // Output standalone for easier deployment
  output: 'standalone',

  // Transpile for older browsers
  transpilePackages: [],

  // Disable image optimization (not needed for signage, reduces complexity)
  images: {
    unoptimized: true,
  },

  // Security headers for kiosk mode
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
};

export default nextConfig;
