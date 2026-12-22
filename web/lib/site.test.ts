import { test } from "node:test";
import assert from "node:assert/strict";
import { originFromHeaders, siteOrigin } from "./site.ts";

const req = (url: string, h: Record<string, string> = {}) => new Request(url, { headers: h });

test("site origin follows the serving domain, safely", () => {
  delete process.env.SITE_URL;
  assert.equal(siteOrigin(req("http://localhost:3003/feed.xml", { host: "localhost:3003" })), "http://localhost:3003");
  assert.equal(siteOrigin(req("http://10.0.0.5:3000/x", { host: "aurora.example.org", "x-forwarded-proto": "https" })), "https://aurora.example.org");
  // X-Forwarded-Host is ignored (not in CDN cache keys → poisoning risk).
  assert.equal(siteOrigin(req("http://localhost:3000/x", { host: "aurora.example.org", "x-forwarded-host": "evil.test" })), "http://aurora.example.org");
  // Junk proto values are ignored.
  assert.equal(siteOrigin(req("http://localhost:3000/x", { host: "a.org", "x-forwarded-proto": "javascript" })), "http://a.org");
  const H = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
  assert.equal(originFromHeaders(H({ host: "localhost:3003" })), "http://localhost:3003");
  assert.equal(originFromHeaders(H({ host: "aurora.example.org" })), "https://aurora.example.org");
  process.env.SITE_URL = "https://aurora.example.org/";
  assert.equal(siteOrigin(req("http://localhost:3003/", { host: "localhost:3003" })), "https://aurora.example.org");
  delete process.env.SITE_URL;
});
