"use client";

import { useEffect, useState } from "react";
import { formatLat, formatLon } from "@/lib/format";
import { Icon } from "./Icon";
import type { SelectedPlace } from "./TopBar";

// "Your location" beside a static page's place (city pages, /at): reads only
// what this browser saved when you used "use my location" on the dashboard.
export function HomeCard() {
  const [home, setHome] = useState<SelectedPlace | null>(null);
  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem("sr.home") ?? "null") as SelectedPlace | null;
      if (h && Number.isInteger(h.lat) && Number.isInteger(h.lon) && typeof h.label === "string") setHome(h);
    } catch {
      /* storage blocked: show the "use my location" button */
    }
  }, []);
  const href = home
    ? `/?lat=${home.lat}&lon=${home.lon}&label=${encodeURIComponent(home.label.slice(0, 60))}#tonight`
    : "/?locate=1#tonight";
  return (
    <div className="place-card home">
      <span className="label">
        <Icon name="locate" size={12} /> Your location
      </span>
      {home ? (
        <>
          <strong className="pb-name">{home.label.split("(")[0].trim()}</strong>
          <span className="pb-sub">
            {home.region ? `${home.region} · ` : ""}
            {formatLat(home.lat)} {formatLon(home.lon)} · kept in this browser · names: GeoNames
          </span>
        </>
      ) : (
        <>
          <strong className="pb-name muted">Not set</strong>
          <span className="pb-sub">Get tonight&apos;s answer for exactly where you are.</span>
        </>
      )}
      <a className="button pb-act" href={href}>
        {home ? "Open my sky" : "Use my location"}
      </a>
    </div>
  );
}
