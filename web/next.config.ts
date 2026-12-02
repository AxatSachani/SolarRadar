import type { NextConfig } from "next";

// Where the Go API lives, from the Next.js server's point of view.
// Read at BUILD time for rewrites (dev convenience); in production the reverse
// proxy (deploy/Caddyfile) routes /api/* straight to Go and Node never sees it.
const INGEST_URL = process.env.INGEST_URL ?? "http://localhost:8080";

const isDev = process.env.NODE_ENV === "development";

// Extra hostnames (comma-separated) allowed to load the DEV server's scripts and
// HMR, e.g. a tunnel: DEV_ORIGINS=myapp.example-tunnel.host. Next blocks every
// non-localhost origin in dev by default, which leaves the page server-rendered
// but never hydrated (no live data). No effect on production builds.
const DEV_ORIGINS = (process.env.DEV_ORIGINS ?? "")
  .split(",")
  .map((h) =>
    h
      .trim()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, ""),
  )
  .filter(Boolean);

// Per Next.js's CSP guide: React needs eval() in DEVELOPMENT for debugging
// features (it never uses it in production), so 'unsafe-eval' is dev-only.
const csp = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  // Next.js injects inline bootstrap scripts; tighten with nonces later.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

// Embeds (/embed/*) may be framed by any site; everything else stays
// unframeable. Same policy otherwise.
const embedCsp = csp.replace("frame-ancestors 'none'", "frame-ancestors *");

const config: NextConfig = {
  output: "standalone",
  // ISR pages: a CDN may serve stale HTML for at most 10 min while it
  // revalidates (Next's default is a year). The client fetches live data on
  // load regardless, and every value shows its own age.
  expireTime: 600,
  // Share images read the self-hosted font from disk at request time.
  outputFileTracingIncludes: {
    "/**/opengraph-image": ["./node_modules/@fontsource/atkinson-hyperlegible/files/*-latin-*-normal.woff"],
  },
  poweredByHeader: false,
  allowedDevOrigins: DEV_ORIGINS,
  reactStrictMode: true,
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${INGEST_URL}/v1/:path*` }];
  },
  async headers() {
    return [
      // Share images: regenerated at most every 5 min by Next; let the CDN
      // absorb crawler bursts when links spread during a storm.
      {
        source: "/:path*/opengraph-image",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, s-maxage=300, stale-while-revalidate=300" }],
      },
      {
        source: "/opengraph-image",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, s-maxage=300, stale-while-revalidate=300" }],
      },
      // The service worker must always be revalidated so fixes reach users.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      // Versioned static geography (v1 -> v2 on any change): cache forever.
      {
        source: "/geo/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
        ],
      },
      // Must come after the global rule: for the same header key the last match wins.
      {
        source: "/embed/:path*",
        headers: [
          { key: "Content-Security-Policy", value: embedCsp },
          { key: "Cache-Control", value: "public, s-maxage=120, stale-while-revalidate=300" },
        ],
      },
    ];
  },
};

export default config;
