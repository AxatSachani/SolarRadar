"use client";

import { useEffect, useState } from "react";
import type { Place } from "@/lib/types";
import { Icon } from "./Icon";

// "Tell me when aurora may be visible here" — Web Push (D-017, D-024), for up
// to 5 places per browser (home, cabin, trip). We store only the push
// endpoint/keys, each place rounded to 1°, and the chosen threshold.

// Optional conditions (D-043); absent on places saved before they existed.
type AlertOpts = { clearOnly?: boolean; quietFrom?: number | null; quietTo?: number | null; evening?: boolean };
type AlertPlace = { lat: number; lon: number; label: string; level: string } & AlertOpts;
type Saved = { endpoint: string; places: AlertPlace[] };
type State = "loading" | "unsupported" | "ios-install" | "denied" | "ready" | "busy";

const LEVELS = [
  { v: "low", t: "Any chance (incl. camera-only)" },
  { v: "possible", t: "Possible or better" },
  { v: "likely", t: "Only when likely" },
];
const MAX_PLACES = 5;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

function optsText(p: AlertPlace): string {
  const parts = [LEVELS.find((l) => l.v === p.level)?.t ?? p.level];
  if (p.clearOnly) parts.push("clear skies only");
  if (p.quietFrom != null && p.quietTo != null) parts.push(`quiet ${hh(p.quietFrom)}–${hh(p.quietTo)}`);
  if (p.evening) parts.push("evening heads-up");
  return parts.join(" · ");
}

function loadSaved(): Saved | null {
  try {
    const v = localStorage.getItem("sr.push");
    if (!v) return null;
    const o = JSON.parse(v);
    // Migrate the earlier single-place format.
    if (o && typeof o.endpoint === "string" && !Array.isArray(o.places)) {
      return { endpoint: o.endpoint, places: [{ lat: o.lat, lon: o.lon, label: o.label, level: o.level }] };
    }
    return o as Saved;
  } catch {
    return null;
  }
}

function store(s: Saved | null) {
  try {
    if (s && s.places.length) localStorage.setItem("sr.push", JSON.stringify(s));
    else localStorage.removeItem("sr.push");
  } catch {
    /* storage blocked: alerts still work, the list just won't persist here */
  }
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function post(path: string, body: unknown) {
  const r = await fetch(`/api/v1/push/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error ?? `HTTP ${r.status}`);
}

const short = (l: string) => l.split("(")[0].split(",")[0].trim();

export function AlertButton({ place }: { place: Place & { tz?: string } }) {
  const [state, setState] = useState<State>("loading");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [level, setLevel] = useState("possible");
  const [msg, setMsg] = useState<string | null>(null);
  const [clearOnly, setClearOnly] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [quietFrom, setQuietFrom] = useState(23);
  const [quietTo, setQuietTo] = useState(7);
  const [evening, setEvening] = useState(false);

  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    if (!ok) return setState(ios && !standalone ? "ios-install" : "unsupported");
    if (Notification.permission === "denied") return setState("denied");
    setSaved(loadSaved());
    setState("ready");
    // The server is the source of truth: if this browser has a push
    // subscription, rebuild the list from what the server holds (recovers a
    // cleared local list, drops places the server no longer has).
    (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (!sub) return;
        const r = await fetch("/api/v1/push/places", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        if (!r.ok) return;
        const { places: server } = (await r.json()) as { places: AlertPlace[] };
        const next: Saved | null = server.length ? { endpoint: sub.endpoint, places: server } : null;
        store(next);
        setSaved(next);
      } catch {
        /* offline: keep the local list */
      }
    })();
  }, []);

  const places = saved?.places ?? [];
  const here = places.find((p) => p.lat === place.lat && p.lon === place.lon);
  // Show this place's saved options when it already has alerts.
  useEffect(() => {
    if (!here) return;
    setClearOnly(!!here.clearOnly);
    setQuiet(here.quietFrom != null && here.quietTo != null);
    if (here.quietFrom != null) setQuietFrom(here.quietFrom);
    if (here.quietTo != null) setQuietTo(here.quietTo);
    setEvening(!!here.evening);
  }, [here]);
  const current: AlertOpts = { clearOnly, evening, quietFrom: quiet ? quietFrom : null, quietTo: quiet ? quietTo : null };

  const add = async () => {
    setState("busy");
    setMsg(null);
    try {
      const keyRes = await fetch("/api/v1/push/key");
      const key = (await keyRes.json()) as { enabled: boolean; publicKey?: string };
      if (!key.enabled || !key.publicKey) throw new Error("alerts aren't enabled on this server");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "denied" : "ready");
        return;
      }
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.publicKey) }));
      const j = sub.toJSON();
      const label = short(place.label);
      const reg1 = (p: AlertPlace, tz?: string) =>
        post("subscribe", {
          endpoint: j.endpoint,
          keys: j.keys,
          expirationTime: j.expirationTime ?? null,
          lat: p.lat,
          lon: p.lon,
          level: p.level,
          label: p.label,
          clearOnly: !!p.clearOnly,
          quietFrom: p.quietFrom ?? null,
          quietTo: p.quietTo ?? null,
          evening: !!p.evening,
          tz: tz ?? "",
        });
      // The browser's push endpoint can change (e.g. permissions reset): move
      // every saved place to the new endpoint so none is silently orphaned.
      const carried = saved && saved.endpoint !== j.endpoint ? places.filter((p) => !(p.lat === place.lat && p.lon === place.lon)) : [];
      for (const p of carried) await reg1(p);
      const mine: AlertPlace = { lat: place.lat, lon: place.lon, label, level: here?.level ?? level, ...current };
      await reg1(mine, place.tz);
      const next: Saved = {
        endpoint: j.endpoint!,
        places: [...places.filter((p) => !(p.lat === place.lat && p.lon === place.lon)), mine],
      };
      store(next);
      setSaved(next);
      setMsg(here ? `Saved alert options for ${label}.` : `Alerts on for ${label}. Send a test to check they arrive.`);
    } catch (e) {
      setMsg(`Couldn't turn on alerts: ${(e as Error).message}`);
    }
    setState("ready");
  };

  const remove = async (p: AlertPlace | null) => {
    if (!saved) return;
    setState("busy");
    try {
      await post("unsubscribe", p ? { endpoint: saved.endpoint, lat: p.lat, lon: p.lon } : { endpoint: saved.endpoint });
      const left = p ? places.filter((x) => x !== p) : [];
      if (!left.length) {
        const reg = await navigator.serviceWorker.getRegistration();
        await (await reg?.pushManager.getSubscription())?.unsubscribe();
      }
      const next = left.length ? { endpoint: saved.endpoint, places: left } : null;
      store(next);
      setSaved(next);
      setMsg(p ? `Stopped alerts for ${p.label}.` : "All alerts are off. We deleted your subscription.");
    } catch (e) {
      setMsg(`Couldn't update alerts: ${(e as Error).message}`);
    }
    setState("ready");
  };

  const test = async () => {
    if (!saved) return;
    try {
      await post("test", { endpoint: saved.endpoint });
      setMsg("Test sent. It should arrive within a few seconds.");
    } catch (e) {
      setMsg(`Test failed: ${(e as Error).message}`);
    }
  };

  if (state === "loading") return null;
  if (state === "unsupported") return <p className="small faint">This browser can&apos;t receive aurora alerts.</p>;
  if (state === "ios-install")
    return (
      <p className="small muted">
        For aurora alerts on iPhone: tap <strong>Share → Add to Home Screen</strong>, open SolarRadar from there, then tap &quot;Alert me&quot;.
      </p>
    );
  if (state === "denied")
    return <p className="small muted">Notifications are blocked for this site. Allow them in your browser settings to get aurora alerts.</p>;

  return (
    <div className="alertbox">
      {places.length > 0 && (
        <div className="place-line" style={{ marginTop: 0, marginBottom: 8 }}>
          <span className="chip aurora">
            <Icon name="live" size={10} /> Alerts on
          </span>
          {places.map((p) => (
            <span key={`${p.lat},${p.lon}`} className="chip" title={optsText(p)}>
              {p.label}
              <button type="button" className="chip-x" aria-label={`Stop alerts for ${p.label}`} onClick={() => remove(p)} disabled={state === "busy"}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="place-line" style={{ marginTop: 0 }}>
        {(!here && places.length < MAX_PLACES) || here ? (
          <>
            <label className="visually-hidden" htmlFor="alert-level">
              Alert threshold
            </label>
            <select id="alert-level" className="select" value={here?.level ?? level} onChange={(e) => setLevel(e.target.value)} disabled={!!here}>
              {LEVELS.map((l) => (
                <option key={l.v} value={l.v}>
                  {l.t}
                </option>
              ))}
            </select>
          </>
        ) : null}
        {!here && places.length < MAX_PLACES && (
          <button className={`button ${places.length ? "" : "primary"}`} type="button" onClick={add} disabled={state === "busy"}>
            {state === "busy" ? (
              "Working…"
            ) : places.length ? (
              `+ Add ${short(place.label)}`
            ) : (
              <>
                <Icon name="bell" /> Alert me
              </>
            )}
          </button>
        )}
        {here && (
          <button className="button" type="button" onClick={add} disabled={state === "busy"}>
            {state === "busy" ? "Working…" : "Save options"}
          </button>
        )}
        {!here && places.length >= MAX_PLACES && <span className="small faint">Up to {MAX_PLACES} places per device.</span>}
        {places.length > 0 && (
          <>
            <button className="button" type="button" onClick={test}>
              Send a test
            </button>
            <button className="button ghost" type="button" onClick={() => remove(null)} disabled={state === "busy"}>
              Turn off all
            </button>
          </>
        )}
      </div>
      {(here || places.length < MAX_PLACES) && (
        <fieldset className="alert-opts">
          <legend className="visually-hidden">Alert options for {short(place.label)}</legend>
          <label>
            <input type="checkbox" checked={clearOnly} onChange={(e) => setClearOnly(e.target.checked)} /> Only when skies are mostly clear
            <span className="faint"> (cloud forecast ≤ 50% that hour)</span>
          </label>
          <label>
            <input type="checkbox" checked={evening} onChange={(e) => setEvening(e.target.checked)} /> Evening heads-up around 17:00 if tonight looks good
          </label>
          <div className="quiet-row">
            <label>
              <input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} /> Quiet hours
            </label>
            <label className="visually-hidden" htmlFor="quiet-from">
              Quiet from
            </label>
            <select id="quiet-from" className="select" value={quietFrom} onChange={(e) => setQuietFrom(+e.target.value)} disabled={!quiet}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hh(h)}
                </option>
              ))}
            </select>
            <span aria-hidden="true">to</span>
            <label className="visually-hidden" htmlFor="quiet-to">
              Quiet until
            </label>
            <select id="quiet-to" className="select" value={quietTo} onChange={(e) => setQuietTo(+e.target.value)} disabled={!quiet}>
              {HOURS.map((h) => (
                <option key={h} value={h} disabled={h === quietFrom}>
                  {hh(h)}
                </option>
              ))}
            </select>
            <span className="faint small">local time there</span>
          </div>
        </fieldset>
      )}
      {msg && (
        <p className="small muted" role="status" style={{ marginTop: 8 }}>
          {msg}
        </p>
      )}
      <details className="howto">
        <summary>How alerts work · what we store</summary>
        <p className="provenance">
          Checked every 5 minutes against NOAA&apos;s model, only when the sky there is dark; at most one alert per place per 6 hours unless it gets stronger.
          Plus one advance notice when NOAA issues a storm watch strong enough to reach you. &quot;Clear skies only&quot; holds an alert while the Open-Meteo
          forecast for that hour is over 50% cloud (if the forecast is unavailable you still get it, marked so). The evening heads-up uses NOAA&apos;s 3-day Kp
          forecast for tonight. We store your browser&apos;s push address, each place rounded to ~100 km, your threshold and these options — nothing else.
        </p>
      </details>
    </div>
  );
}
