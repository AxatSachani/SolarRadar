"use client";

import { placeCoords, placeName, placeRegion, samePlace } from "@/lib/placeLabel";
import { Icon } from "./Icon";
import type { SelectedPlace } from "./TopBar";

// Beside the search box (D-049): the place every panel is answering for, and
// — when that is a searched or picked place — a "My location" chip to flip
// back. Your location is kept only in this browser (sr.home).

export function PlaceSwitch({
  place,
  home,
  onUseHome,
  onLocate,
  locating,
}: {
  place: SelectedPlace | null;
  home: SelectedPlace | null;
  onUseHome: () => void;
  onLocate: () => void;
  locating: boolean;
}) {
  if (!place) return null;
  const isHome = place.via === "location" || samePlace(place, home);
  const region = placeRegion(place);
  return (
    <div className="place-switch" role="group" aria-label="Place shown">
      <span className={`ps-chip ps-current ${isHome ? "is-home" : ""}`} title="All panels below are for this place">
        <Icon name="locate" size={13} />
        <span className="ps-text">
          {isHome && <span className="ps-tag">My location</span>}
          <strong>{placeName(place)}</strong>
          {region && <span className="ps-region"> · {region}</span>}
          <span className="ps-coords"> · {placeCoords(place)}</span>
        </span>
      </span>
      {!isHome &&
        (home ? (
          <button type="button" className="ps-chip ps-home" onClick={onUseHome} title={`Show your location: ${placeName(home)}`}>
            <span className="ps-tag">My location</span>
            <span className="ps-home-name">{placeName(home)}</span>
          </button>
        ) : (
          <button type="button" className="ps-chip ps-home" onClick={onLocate} disabled={locating}>
            <Icon name="locate" size={13} />
            {locating ? "Finding you…" : "My location"}
          </button>
        ))}
    </div>
  );
}
