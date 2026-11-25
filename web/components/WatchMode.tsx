"use client";

import { useEffect, useRef, useState } from "react";

// Watch mode: for people waiting outside. Keeps the screen awake (Screen Wake
// Lock), switches to night vision, and when the live verdict for this place
// improves it vibrates and plays a soft chime synthesized with Web Audio (no
// audio files). It only reacts to real verdict changes from the API.

const RANK: Record<string, number> = { unlikely: 0, not_now: 0, low: 1, possible: 2, likely: 3 };

function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    // Two soft sine notes (a rising fifth), quick attack, long decay.
    [659.25, 987.77].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.28;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 1.5);
    });
    setTimeout(() => ctx.close(), 2500);
  } catch {
    /* audio unavailable: vibration and the on-screen notice still work */
  }
}

export function WatchMode({ level, headline, setRed }: { level: string | null; headline: string | null; setRed: () => void }) {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lock = useRef<WakeLockSentinel | null>(null);
  const last = useRef<number | null>(null);

  // React to verdict improvements while watching.
  useEffect(() => {
    if (!on || level == null) return;
    const r = RANK[level] ?? 0;
    if (last.current != null && r > last.current && r >= 1) {
      navigator.vibrate?.([200, 120, 200]);
      chime();
      setNote(`${new Date().toISOString().slice(11, 16)} UTC — ${headline ?? "the forecast improved"}`);
      document.title = "✦ Aurora: " + (headline ?? "forecast improved");
    }
    last.current = r;
  }, [on, level, headline]);

  // Re-acquire the wake lock when the tab becomes visible again.
  useEffect(() => {
    if (!on) return;
    const acquire = async () => {
      try {
        lock.current = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {
        lock.current = null;
      }
    };
    acquire();
    const vis = () => document.visibilityState === "visible" && acquire();
    document.addEventListener("visibilitychange", vis);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      lock.current?.release().catch(() => {});
      lock.current = null;
    };
  }, [on]);

  const toggle = () => {
    if (!on) {
      setRed();
      last.current = level != null ? RANK[level] ?? 0 : null;
      chime(); // also unlocks audio on iOS (needs a user gesture)
      setNote("Watching. The screen stays on; you'll hear a chime if the forecast here improves.");
    } else {
      setNote(null);
      document.title = "SolarRadar: can I see the aurora tonight?";
    }
    setOn(!on);
  };

  return (
    <div className="watch">
      <button className="button" type="button" aria-pressed={on} onClick={toggle}>
        {on ? "◉ Watching…" : "◎ Watch mode"}
      </button>
      <span className="small faint">{on ? "Tap to stop" : "Screen on, red light, chime when it improves"}</span>
      {note && (
        <p className="small" role="status" aria-live="assertive" style={{ flexBasis: "100%", marginTop: 6 }}>
          {note}
        </p>
      )}
    </div>
  );
}
