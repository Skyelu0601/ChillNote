/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async redirects() {
    return [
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
    ];
  },
};

export default nextConfig;
