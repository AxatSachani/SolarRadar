import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error -- plain .mjs module without types
import { check } from "./htmlRules.mjs";

test("catches the nesting that React only reports at hydration", () => {
  // The real bug: a share button (with its <dialog>) inside a <p>.
  const bad = `<p style="margin-top:18px"><a href="/">Open</a> <button>Share</button><dialog><div><h2 id="t">Share</h2><p>hint</p></div></dialog></p>`;
  const probs: string[] = check(bad);
  assert.ok(
    probs.some((p) => p.startsWith("<dialog> inside <p>")),
    probs.join("\n"),
  );
  assert.ok(probs.some((p) => p.startsWith("<h2> inside <p>")));
  assert.ok(probs.some((p) => p.startsWith("<p> inside <p>")));
  assert.deepEqual(check(`<a href="/"><a href="/x">x</a></a>`).length, 1);
  assert.deepEqual(check(`<button><a href="/">x</a></button>`).length, 1);
  assert.deepEqual(check(`<i id="a"></i><b id="a"></b>`), ['duplicate id "a" (2×)']);
  // Valid markup passes: inline content in <p>, svg in <p>, void and raw elements.
  assert.deepEqual(
    check(`<p>a <b>b</b> <button>c</button><svg><g><text>x</text></g></svg><br><img src=x></p><div><p>ok</p></div><script>"<p><div>"</script>`),
    [],
  );
});
