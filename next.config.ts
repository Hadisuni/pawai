import type { NextConfig } from "next";

// Security headers on every route. Deliberately no full Content-Security-Policy
// yet: the ElevenLabs widget and agents load scripts, styles and websockets
// from hosts that need to be listed and tested first. frame-ancestors alone
// is safe to enforce now and stops other sites from framing PAWai
// (clickjacking on /signin/verify and the dashboard).
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The voice features need the microphone on our own origin only.
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
