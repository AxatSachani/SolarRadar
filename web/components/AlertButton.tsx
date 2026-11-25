"use client";

import { useEffect, useState } from "react";
import type { Place } from "@/lib/types";

// "Tell me when aurora may be visible here" — Web Push (D-017). We store only
// the push endpoint/keys, this place rounded to 1°, and the chosen threshold.

type Saved = { endpoint: string; lat: number; lon: number; level: string; label: string };
type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "busy";

const LEVELS = [
  { v: "low", t: "Any chance (incl. camera-only)" },
  { v: "possible", t: "Possible or better" },
  { v: "likely", t: "Only when likely" },
];

function loadSaved(): Saved | null {
  try {
    const v = localStorage.getItem("sr.push");
    return v ? (JSON.parse(v) as Saved) : null;
  } catch {
    return null;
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

export function AlertButton({ place }: { place: Place }) {
  const [state, setState] = useState<State>("loading");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [level, setLevel] = useState("possible");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    if (!ok) {
      setState(ios && !standalone ? "ios-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    const s = loadSaved();
    setSaved(s);
    if (s) setLevel(s.level);
    setState(s ? "on" : "off");
  }, []);

  const here = saved && saved.lat === place.lat && saved.lon === place.lon;

  const enable = async () => {
    setState("busy");
    setMsg(null);
    try {
      const keyRes = await fetch("/api/v1/push/key");
      const key = (await keyRes.json()) as { enabled: boolean; publicKey?: string };
      if (!key.enabled || !key.publicKey) throw new Error("Alerts aren't enabled on this server.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "denied" : "off");
        return;
      }
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.publicKey) }));
      const j = sub.toJSON();
      await post("subscribe", { endpoint: j.endpoint, keys: j.keys, expirationTime: j.expirationTime ?? null, lat: place.lat, lon: place.lon, level, label: place.label.split("(")[0].trim() });
      const s = { endpoint: j.endpoint!, lat: place.lat, lon: place.lon, level, label: place.label };
      localStorage.setItem("sr.push", JSON.stringify(s));
      setSaved(s);
      setState("on");
      setMsg("Alerts are on. Send a test to check they arrive.");
    } catch (e) {
      setState(saved ? "on" : "off");
      setMsg(`Couldn't turn on alerts: ${(e as Error).message}`);
    }
  };

  const disable = async () => {
    if (!saved) return;
    setState("busy");
    try {
      await post("unsubscribe", { endpoint: saved.endpoint });
      const reg = await navigator.serviceWorker.getRegistration();
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
    } catch {
      /* server copy is removed by the endpoint anyway once the browser drops it */
    }
    localStorage.removeItem("sr.push");
    setSaved(null);
    setState("off");
    setMsg("Alerts are off. We deleted your subscription.");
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
        For aurora alerts on iPhone: tap <strong>Share → Add to Home Screen</strong>, open SolarRadar from there, then tap
        &quot;Alert me&quot;.
      </p>
    );
  if (state === "denied")
    return <p className="small muted">Notifications are blocked for this site. Allow them in your browser settings to get aurora alerts.</p>;

  return (
    <div className="alertbox">
      {state === "on" && saved ? (
        <>
          <p className="small">
            <span className="chip aurora">● Alerts on</span>{" "}
            {here ? "for this place" : `for ${saved.label}`} · {LEVELS.find((l) => l.v === saved.level)?.t.toLowerCase()}
          </p>
          <div className="place-line" style={{ marginTop: 8 }}>
            {!here && (
              <button className="button" type="button" onClick={enable}>
                Move alerts here
              </button>
            )}
            <button className="button" type="button" onClick={test}>
              Send a test
            </button>
            <button className="button ghost" type="button" onClick={disable}>
              Turn off
            </button>
          </div>
        </>
      ) : (
        <div className="place-line" style={{ marginTop: 0 }}>
          <label className="visually-hidden" htmlFor="alert-level">
            Alert threshold
          </label>
          <select id="alert-level" className="select" value={level} onChange={(e) => setLevel(e.target.value)}>
            {LEVELS.map((l) => (
              <option key={l.v} value={l.v}>
                {l.t}
              </option>
            ))}
          </select>
          <button className="button primary" type="button" onClick={enable} disabled={state === "busy"}>
            {state === "busy" ? "Working…" : "🔔 Alert me"}
          </button>
        </div>
      )}
      {msg && (
        <p className="small muted" role="status" style={{ marginTop: 8 }}>
          {msg}
        </p>
      )}
      <p className="provenance" style={{ marginTop: 6 }}>
        Checked every 5 minutes against NOAA&apos;s model, only when your sky is dark; at most one alert per 6 hours unless it gets
        stronger. Plus one advance notice when NOAA issues a storm watch strong enough to reach your place. We store your browser&apos;s push address, this place rounded to ~100 km, and your threshold — nothing else.
      </p>
    </div>
  );
}
