#!/usr/bin/env node
// Invalid-HTML guard. `next build` and `tsc` don't check element nesting;
// React only reports it at runtime in the browser (hydration errors). This
// fetches every page in sitemap.xml (+ a few unlisted ones) from a running
// server and fails on: block elements inside <p>, <a> inside <a>,
// interactive content inside <button>, and duplicate ids.
//
//   node scripts/check-html.mjs [base]      (default http://localhost:3003)
//
// Covers server-rendered HTML; content rendered only after hydration still
// needs a browser pass with the dev overlay visible.

const base = (process.argv[2] ?? "http://localhost:3003").replace(/\/$/, "");
const EXTRA = ["/at/64/-21?n=Test%20place", "/embed/nuuk", "/embed/tromso"];

import { check } from "../lib/htmlRules.mjs";

const sm = await fetch(`${base}/sitemap.xml`).then((r) => r.text());
const paths = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((x) => new URL(x[1]).pathname + new URL(x[1]).search);
const all = [...new Set([...paths, ...EXTRA])];
let bad = 0;
for (const p of all) {
  const r = await fetch(base + p);
  if (!r.ok) {
    console.log(`✖ ${p}: HTTP ${r.status}`);
    bad++;
    continue;
  }
  const probs = check(await r.text());
  if (probs.length) {
    bad++;
    console.log(`✖ ${p}`);
    for (const x of [...new Set(probs)].slice(0, 8)) console.log(`    ${x}`);
  }
}
console.log(`${all.length - bad}/${all.length} pages clean`);
process.exit(bad ? 1 : 0);
