/** @type {import('next').NextConfig} */
const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=(), payment=()",
  },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/index.html",
        destination: "/",
        permanent: true,
      },
      {
        source: "/pricing.html",
        destination: "/pricing",
        permanent: true,
      },
      {
        source: "/privacy.html",
        destination: "/privacy",
        permanent: true,
      },
      {
        source: "/terms.html",
        destination: "/terms",
        permanent: true,
      },
      {
        source: "/comparisons/otter-vs-chillnote.html",
        destination: "/compare/otter-alternative",
        permanent: true,
      },
      {
        source: "/comparisons/:path*",
        destination: "/compare",
        permanent: true,
      },
      {
        source: "/app",
        destination: "/",
        permanent: true,
      },
      {
        source: "/auth/callback",
        destination: "/",
        permanent: false,
      },
      {
        source: "/tiktok-to-script",
        destination: "/tiktok-transcript",
        permanent: true,
      },
      {
        source: "/video-to-script",
        destination: "/video-to-text",
        permanent: true,
      },
      {
        source: "/video-to-notes",
        destination: "/video-to-text",
        permanent: true,
      },
      {
        source: "/apple-podcast-transcript",
        destination: "/apple-podcasts-transcript",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
