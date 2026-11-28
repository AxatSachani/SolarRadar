"use client";

import type { Place } from "@/lib/types";
import { useOrigin } from "@/lib/useOrigin";
import { Icon } from "./Icon";

// Subscribe to this place's aurora windows in a calendar app (auto-updating).
export function CalendarLinks({ place }: { place: Place }) {
  const label = place.label.split("(")[0].split(",")[0].trim().slice(0, 60);
  const path = `/calendar.ics?lat=${place.lat}&lon=${place.lon}&label=${encodeURIComponent(label)}`;
  const host = useOrigin("https://allinoneradar.com").replace(/^https?:\/\//, "");
  const webcal = `webcal://${host}${path}`;
  return (
    <div className="place-line" style={{ marginTop: 0 }}>
      <span className="small faint">Add aurora windows to your calendar:</span>
      <a className="button ghost" href={webcal}>
        <Icon name="calendar" /> Apple / Outlook
      </a>
      <a className="button ghost" href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">
        Google Calendar
      </a>
      <a className="button ghost" href={path} download>
        .ics
      </a>
    </div>
  );
}
