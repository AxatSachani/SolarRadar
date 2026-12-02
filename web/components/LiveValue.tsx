"use client";

import { useEffect, useRef, useState } from "react";

// A measured value that MOVES when a new reading arrives: the number eases
// from the previous reading to the new one (~0.7 s) and a ▲/▼ shows the
// direction for a few seconds. Only real readings are ever shown at rest;
// the in-between frames are the transition, not data. Text values (e.g.
// "B1.4", "3+") just flash. Reduced motion: no easing, flash only.

const NUM = /^([+−-]?)(\d+(?:\.\d+)?)$/;

function parse(s: string | null) {
  const m = s ? s.trim().match(NUM) : null;
  if (!m) return null;
  const n = Number(m[2]) * (m[1] === "-" || m[1] === "−" ? -1 : 1);
  return { n, dp: m[2].split(".")[1]?.length ?? 0, plus: m[1] === "+" };
}

const fmt = (n: number, dp: number, plus: boolean) => `${n > 0 && plus ? "+" : ""}${n.toFixed(dp)}`;

export function LiveValue({ value }: { value: string | null }) {
  const [shown, setShown] = useState(value);
  const [dir, setDir] = useState<"up" | "down" | "same" | null>(null);
  const prev = useRef(value);

  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value) return;
    const a = parse(from);
    const b = parse(value);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setDir(a && b ? (b.n > a.n ? "up" : b.n < a.n ? "down" : "same") : "same");
    const clear = setTimeout(() => setDir(null), 4000);
    if (!a || !b || reduce || a.dp !== b.dp) {
      setShown(value);
      return () => clearTimeout(clear);
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 700);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(k < 1 ? fmt(a.n + (b.n - a.n) * e, b.dp, b.plus) : value);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(clear);
      setShown(value);
    };
  }, [value]);

  return (
    <span className={`live-value${dir ? " changed" : ""}`}>
      {shown ?? "—"}
      {dir === "up" && (
        <i className="live-dir up" aria-hidden="true">
          ▲
        </i>
      )}
      {dir === "down" && (
        <i className="live-dir down" aria-hidden="true">
          ▼
        </i>
      )}
    </span>
  );
}
