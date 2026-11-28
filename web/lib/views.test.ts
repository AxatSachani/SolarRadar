import { test } from "node:test";
import assert from "node:assert/strict";
import { hashFor, parseHash } from "./views.ts";

test("view routing from the URL hash", () => {
  assert.deepEqual(parseHash(""), { view: "tonight" });
  assert.deepEqual(parseHash("#plan"), { view: "plan" });
  assert.deepEqual(parseHash("#space"), { view: "space", sub: "chain" });
  assert.deepEqual(parseHash("#space/cme"), { view: "space", sub: "cme" });
  assert.deepEqual(parseHash("#space/bogus"), { view: "space", sub: "chain" });
  assert.deepEqual(parseHash("#nonsense"), { view: "tonight" });
  // Links shared before the redesign still land in the right place.
  assert.deepEqual(parseHash("#s-cme"), { view: "space", sub: "cme" });
  assert.deepEqual(parseHash("#s-nights"), { view: "plan" });
  assert.deepEqual(parseHash("#s-map"), { view: "map" });
  assert.deepEqual(parseHash("#s-forecast"), { view: "forecast" });
  for (const r of [{ view: "map" }, { view: "space", sub: "sun" }, { view: "forecast" }, { view: "tonight" }] as const)
    assert.deepEqual(parseHash(hashFor(r)), r.view === "space" ? r : { view: r.view });
});
