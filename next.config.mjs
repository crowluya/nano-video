import withBundleAnalyzer from "@next/bundle-analyzer";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["h264-mp4-encoder"],
  outputFileTracingIncludes: {
    "/api/cron/reconcile-ads": ["./public/ads/*.mp3"],
  },
  ...(process.env.NEXT_DIST_DIR
    ? {
        distDir: process.env.NEXT_DIST_DIR,
      }
    : {}),
  redirects: async () => [
    { source: "/nanabananvideo", destination: "/", permanent: true },
    { source: "/en/nanabananvideo", destination: "/", permanent: true },
    {
      source: "/:locale(zh|ja|es|fr|ko|pt|de|it|nl|ru|pl)/nanabananvideo",
      destination: "/:locale",
      permanent: true,
    },
    {
      source: "/dashboard",
      destination: "/dashboard/settings",
      permanent: true,
    },
    {
      source: "/zh/dashboard",
      destination: "/zh/dashboard/settings",
      permanent: true,
    },
    {
      source: "/ja/dashboard",
      destination: "/ja/dashboard/settings",
      permanent: true,
    },
  ],
  images: {
    unoptimized:
      process.env.NEXT_PUBLIC_OPTIMIZED_IMAGES &&
      process.env.NEXT_PUBLIC_OPTIMIZED_IMAGES === "false",
    remotePatterns: [
      ...(process.env.R2_PUBLIC_URL
        ? [
            {
              hostname: process.env.R2_PUBLIC_URL.replace("https://", ""),
            },
          ]
        : []),
    ],
  },
  compiler: {
    removeConsole:
      process.env.NODE_ENV === "production"
        ? {
            exclude: ["error"],
          }
        : false,
  },
};

const withBundleAnalyzerWrapper = withBundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

if (
  process.env.NODE_ENV === "development" &&
  !process.env.NEXTY_WELCOME_SHOWN
) {
  console.log("\n🎉 Welcome to Nano Banana Video!");
  console.log("💬 Local development environment is ready.");
  console.log("🌐 Default site: https://nanobananavideo.net\n\n");
  process.env.NEXTY_WELCOME_SHOWN = "true";
}

export default withBundleAnalyzerWrapper(withNextIntl(nextConfig));
