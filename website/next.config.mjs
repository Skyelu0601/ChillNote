/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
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
