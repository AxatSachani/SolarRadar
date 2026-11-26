"use client";

import { useSyncExternalStore } from "react";

// The site's own origin as the visitor sees it (http://localhost:3003,
// https://allinoneradar.com, a staging host…), so copy-paste snippets and
// links always point at whatever domain is serving the page. Server render
// (and the first client render) get `fallback`; the real origin follows
// right after hydration with no mismatch.
const noop = () => () => {};
export function useOrigin(fallback = ""): string {
  return useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => fallback,
  );
}
