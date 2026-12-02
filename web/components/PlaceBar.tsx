"use client";

import { formatLat, formatLon } from "@/lib/format";
import { Icon } from "./Icon";
import type { SelectedPlace } from "./TopBar";

// Which place the numbers below are for, and the device's own location, side
// by side (D-046). Shown on the views whose data depends on the place
// (Tonight, Plan, Live map). Your location lives only in this browser.

const VIA: Record<string, string> = {
  search: "from search",
  quick: "quick pick",
  city: "from the city page",
  link: "from a shared link",
  location: "your location",
};

const same = (a: SelectedPlace | null, b: SelectedPlace | null) => !!a && !!b && a.lat === b.lat && a.lon === b.lon;

export function PlaceBar({
  place,
  home,
  onUseHome,
  onLocate,
  locating,
}: {
  place: SelectedPlace;
  home: SelectedPlace | null;
  onUseHome: () => void;
  onLocate: () => void;
  locating: boolean;
}) {
  const atHome = same(place, home) || place.via === "location";
  const name = place.label.split("(")[0].split(",")[0].trim();
  const region = place.region ?? place.label.split(",").slice(1).join(",").trim();
  const focusSearch = () => {
    const el = document.getElementById("place-search") as HTMLInputElement | null;
    el?.focus();
    el?.scrollIntoView({ block: "center" });
  };
  return (
    <div className="place-bar" role="group" aria-label="Place">
      <div className={`place-card current ${atHome ? "is-home" : ""}`}>
        <span className="label">
          <Icon name="locate" size={12} /> Showing · {VIA[place.via ?? ""] ?? "saved place"}
        </span>
        <strong className="pb-name">{name}</strong>
        <span className="pb-sub">
          {region ? `${region} · ` : ""}
          {formatLat(place.lat)} {formatLon(place.lon)}
          {place.tz ? ` · ${place.tz.split("/").pop()!.replace(/_/g, " ")} time` : ""}
        </span>
        <button type="button" className="linkish pb-act" onClick={focusSearch}>
          Change place
        </button>
      </div>

      <div className={`place-card home ${atHome ? "active" : ""}`}>
        <span className="label">
          <Icon name="locate" size={12} /> Your location
        </span>
        {home ? (
          <>
            <strong className="pb-name">{home.label.split("(")[0].trim()}</strong>
            <span className="pb-sub">
              {home.region ? `${home.region} · ` : ""}
              {formatLat(home.lat)} {formatLon(home.lon)} · kept in this browser · names:{" "}
              <a href="https://www.geonames.org" target="_blank" rel="noopener noreferrer">
                GeoNames
              </a>
            </span>
            {atHome ? (
              <span className="pb-act pb-on">Showing now</span>
            ) : (
              <button type="button" className="button pb-act" onClick={onUseHome}>
                Show my location
              </button>
            )}
          </>
        ) : (
          <>
            <strong className="pb-name muted">Not set</strong>
            <span className="pb-sub">See tonight&apos;s answer for where you are, side by side with this place.</span>
            <button type="button" className="button pb-act" onClick={onLocate} disabled={locating}>
              {locating ? "Finding you…" : "Use my location"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
