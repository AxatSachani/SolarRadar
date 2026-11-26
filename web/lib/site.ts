// The site's public origin for server-generated absolute URLs. SITE_URL wins
// when set (needed for build-time files like sitemap.xml); otherwise route
// handlers use the origin of the request itself, so a deployment on any
// domain links to itself without configuration.
export function siteOrigin(req?: Request): string {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  if (req) {
    const u = new URL(req.url);
    // Host only: CDNs key their cache on it. X-Forwarded-Host is client-
    // controllable and NOT in the cache key — trusting it would let anyone
    // poison cached feeds/cards with links to their own domain.
    const host = req.headers.get("host") ?? u.host;
    const fp = req.headers.get("x-forwarded-proto");
    const proto = fp === "https" || fp === "http" ? fp : u.protocol.replace(":", "");
    return `${proto}://${host}`;
  }
  return "https://allinoneradar.com";
}

export const hostOf = (origin: string) => origin.replace(/^https?:\/\//, "");

/** Same rule from Next's headers() (server components / generateMetadata). */
export function originFromHeaders(h: { get(name: string): string | null }): string {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const host = h.get("host");
  if (!host) return "https://allinoneradar.com";
  const fp = h.get("x-forwarded-proto");
  const proto = fp === "https" || fp === "http" ? fp : /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host) ? "http" : "https";
  return `${proto}://${host}`;
}
