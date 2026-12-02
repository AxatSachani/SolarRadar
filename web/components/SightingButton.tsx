"use client";

import { useState } from "react";
import type { Decision } from "@/lib/decision";
import type { Place, SightingIntensity } from "@/lib/types";
import { INTENSITIES, INTENSITY } from "@/lib/sightings";
import { ShareButton } from "./ShareButton";
import { Icon } from "./Icon";

// "I see aurora" (D-032). One tap opens four big choices; the report is for
// the place on screen, rounded to ~100 km. It is shown to others as an
// UNVERIFIED visitor report and never changes the forecast.

type Near = { count: number; cells: number; latest: string | null; strongest?: SightingIntensity };
type State = { kind: "idle" } | { kind: "choosing" } | { kind: "sending" } | { kind: "done"; near: Near; replaced: boolean } | { kind: "error"; msg: string };

function clientToken(): string {
  try {
    let t = localStorage.getItem("sr.client");
    if (!t) {
      t = crypto.randomUUID();
      localStorage.setItem("sr.client", t);
    }
    return t;
  } catch {
    // Storage blocked: a per-page token still prevents double counting here.
    return ((window as unknown as { __srTok?: string }).__srTok ??= crypto.randomUUID());
  }
}

export function SightingButton({
  place,
  dark,
  call,
  onReported,
}: {
  place: Place;
  /** Sun below −6° here now (the server rejects reports from brighter skies). */
  dark: boolean;
  call: Decision | null;
  onReported?: () => void;
}) {
  const [st, setSt] = useState<State>({ kind: "idle" });
  const name = place.label.split("(")[0].split(",")[0].trim();

  const send = async (intensity: SightingIntensity) => {
    setSt({ kind: "sending" });
    try {
      const r = await fetch("/api/v1/sightings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: place.lat, lon: place.lon, intensity, client: clientToken() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setSt({ kind: "error", msg: r.status === 429 && !j.error ? "Too many reports just now — try again in a minute." : (j.error ?? `HTTP ${r.status}`) });
        return;
      }
      setSt({ kind: "done", near: j.near, replaced: !!j.replaced });
      onReported?.();
    } catch {
      setSt({ kind: "error", msg: "Couldn't send — check your connection." });
    }
  };

  if (st.kind === "idle")
    return (
      <span className="place-line" style={{ marginTop: 0 }}>
        <button
          className="button sighting-btn"
          type="button"
          onClick={() => setSt({ kind: "choosing" })}
          disabled={!dark}
          aria-describedby={dark ? undefined : "sighting-closed"}
        >
          <Icon name="sparkles" /> I see aurora
        </button>
        {!dark && (
          <span id="sighting-closed" className="small faint">
            Opens once the sky is dark here
          </span>
        )}
      </span>
    );

  if (st.kind === "done") {
    const others = Math.max(0, st.near.count - 1);
    return (
      <div className="sighting-box" role="status">
        <strong>Thanks — your report is on the map{st.replaced ? " (updated)" : ""}.</strong>
        <span className="small muted">
          {others > 0
            ? `${others} other visitor report${others === 1 ? "" : "s"} within 300 km in the last hour.`
            : "You're the first to report within 300 km in the last hour."}{" "}
          Shown to others as unverified.
        </span>
        <div className="place-line" style={{ marginTop: 6 }}>
          <ShareButton place={place} call={call} label="Tell friends it's out" className="button primary" />
          <button className="button ghost" type="button" onClick={() => setSt({ kind: "idle" })}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sighting-box">
      <div className="sighting-head">
        <strong>What do you see near {name}?</strong>
        <button className="button ghost" type="button" aria-label="Cancel" onClick={() => setSt({ kind: "idle" })}>
          <Icon name="x" />
        </button>
      </div>
      <div className="sighting-choices" role="group" aria-label="How strong is it?">
        {INTENSITIES.map((k) => (
          <button key={k} type="button" className={`sighting-choice s-${k}`} onClick={() => send(k)} disabled={st.kind === "sending"}>
            <b>{INTENSITY[k].label}</b>
            <span>{INTENSITY[k].hint}</span>
          </button>
        ))}
      </div>
      {st.kind === "error" && (
        <p className="small" role="alert" style={{ color: "var(--warn)", margin: 0 }}>
          {st.msg}
        </p>
      )}
      <p className="provenance" style={{ margin: 0 }}>
        Reported for the ~100 km area around {name}, now. Others see it as an unverified visitor report; it never changes the forecast. We keep only the area,
        the time and a random browser token, for 24 hours.
      </p>
    </div>
  );
}
