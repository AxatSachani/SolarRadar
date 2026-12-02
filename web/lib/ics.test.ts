import { test } from "node:test";
import assert from "node:assert/strict";
import { ics } from "./ics.ts";

test("iCalendar output is RFC 5545 shaped", () => {
  const out = ics(
    "Aurora · Tromsø",
    [
      {
        uid: "a@x",
        start: new Date("2026-11-26T21:00:00Z"),
        end: new Date("2026-11-27T00:00:00Z"),
        summary: "Aurora possible, Kp 5; NOAA",
        description: "Line one\nline two, with comma",
        url: "https://x/aurora/tromso",
      },
      { uid: "b@x", start: new Date("2026-12-04T00:00:00Z"), end: new Date("2026-12-05T00:00:00Z"), allDay: true, summary: "Long range", description: "d" },
    ],
    new Date("2026-11-25T22:00:00Z"),
  );
  assert.ok(out.startsWith("BEGIN:VCALENDAR\r\n") && out.endsWith("END:VCALENDAR\r\n"));
  assert.match(out, /DTSTART:20261126T210000Z\r\n/);
  assert.match(out, /DTSTART;VALUE=DATE:20261204\r\n/);
  assert.ok(out.includes(String.raw`SUMMARY:Aurora possible\, Kp 5\; NOAA`));
  assert.ok(out.includes(String.raw`DESCRIPTION:Line one\nline two\, with comma`));
  for (const line of out.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, `long line: ${line}`);
  assert.equal(out.match(/BEGIN:VEVENT/g)?.length, 2);
});
