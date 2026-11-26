"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Place, PlaceResult } from "@/lib/types";
import { roundCoord } from "@/lib/format";
import { PLACES } from "@/lib/places";
import { Logo } from "./ui";

const SECTIONS = [
  ["sky", "Your sky"],
  ["nights", "Next 3 nights"],
  ["map", "Aurora map"],
  ["chain", "Sun → Earth"],
  ["sun", "The Sun"],
  ["cme", "CMEs"],
  ["field", "Magnetosphere"],
  ["forecast", "Forecast"],
] as const;

export type SelectedPlace = Place & { tz?: string };

export function TopBar({
  theme,
  setTheme,
  onPlace,
  onLocate,
  dataAgeSec,
}: {
  theme: "night" | "red";
  setTheme: (t: "night" | "red") => void;
  onPlace: (p: SelectedPlace) => void;
  onLocate: () => void;
  dataAgeSec: number | null;
}) {
  const [clock, setClock] = useState<string | null>(null);
  const [active, setActive] = useState<string>("sky");

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setClock(`${d.toISOString().slice(11, 19)}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // Highlight the section in view.
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (es) => {
        const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id.replace(/^s-/, ""));
      },
      { rootMargin: "-120px 0px -60% 0px" },
    );
    SECTIONS.forEach(([id]) => {
      const el = document.getElementById(`s-${id}`);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, []);

  const stale = dataAgeSec != null && dataAgeSec > 900;

  return (
    <>
    <header className="topbar">
      <div className="wrap">
        <div className="topbar-row">
          <a className="brand" href="/" aria-label="SolarRadar home">
            <Logo />
            SolarRadar <small>aurora &amp; space weather</small>
          </a>
          <PlaceSearch onPlace={onPlace} onLocate={onLocate} />
          <div className="spacer" />
          <span className={`livebadge ${stale ? "stale" : ""}`} title="Age of the newest solar wind measurement">
            <span className={`dot ${stale ? "" : "live"}`} aria-hidden="true" />
            {dataAgeSec == null ? "connecting" : stale ? `data ${Math.round(dataAgeSec / 60)} min old` : "live"}
          </span>
          <span className="clock" aria-label="Current time, UTC">
            {clock ?? "--:--:--"} <span className="faint">UTC</span>
          </span>
          <button
            className="button ghost"
            type="button"
            aria-pressed={theme === "red"}
            onClick={() => setTheme(theme === "red" ? "night" : "red")}
            title="Red light keeps your eyes adapted to the dark"
            aria-label="Night vision (red light)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z" fill="currentColor" />
            </svg>
            <span className="nv-text">Night vision</span>
          </button>
        </div>
        <nav className="secnav" aria-label="Sections">
          {SECTIONS.map(([id, name]) => (
            <a key={id} href={`#s-${id}`} aria-current={active === id ? "true" : undefined}>
              {name}
            </a>
          ))}
        </nav>
      </div>
    </header>
    <nav className="tabbar" aria-label="Sections (quick)">
      {TABS.map(([id, name, icon]) => (
        <a key={id} href={`#s-${id}`} aria-current={active === id || (id === "chain" && SPACE.has(active)) ? "true" : undefined}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            {icon}
          </svg>
          <span>{name}</span>
        </a>
      ))}
    </nav>
    </>
  );
}

// Thumb-reach tabs on phones (CSS shows them under 640 px). Five stops; the
// space-weather sections share "Space".
const SPACE = new Set(["chain", "sun", "cme", "field"]);
const TABS: [string, string, React.ReactNode][] = [
  ["sky", "Sky", <path key="a" d="M3 18c3-6 6-9 9-9s6 3 9 9M12 3v2M5.6 5.6l1.4 1.4M18.4 5.6 17 7M3 21h18" />],
  ["nights", "Nights", <path key="a" d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />],
  ["map", "Map", <g key="a"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" /></g>],
  ["chain", "Space", <g key="a"><circle cx="6" cy="12" r="3" /><path d="M10 12h4M17 9l3 3-3 3" /></g>],
  ["forecast", "Forecast", <path key="a" d="M4 19V9M10 19V5M16 19v-7M22 19H2" />],
];

function PlaceSearch({ onPlace, onLocate }: { onPlace: (p: SelectedPlace) => void; onLocate: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [sel, setSel] = useState(0);
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  // Debounced server-side search (our API proxies and caches; §2.2).
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      try {
        const r = await fetch(`/api/v1/places/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        if (!r.ok) throw new Error();
        const j = (await r.json()) as { results: PlaceResult[] };
        setResults(j.results);
        setSel(0);
        setStatus("idle");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setStatus("error");
      }
    }, 250);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const quick = PLACES.map((p) => ({ name: p.label, lat: p.lat, lon: p.lon }) as PlaceResult);
  const shown: PlaceResult[] = q.trim().length >= 2 ? results : quick;

  const choose = (r: PlaceResult) => {
    // Round to whole degrees before it goes anywhere (D-006).
    const sub = [r.admin1, r.country].filter(Boolean).join(", ");
    onPlace({
      lat: roundCoord(r.lat),
      lon: roundCoord(r.lon),
      label: sub && !r.name.includes(",") ? `${r.name}, ${r.country ?? r.admin1}` : r.name,
      tz: r.timezone,
    });
    setQ("");
    setOpen(false);
  };

  return (
    <div className="search" ref={boxRef}>
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Search any town or city"
        placeholder="Search any town or city…"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          const n = shown.length + 1; // + "use my location"
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSel((s) => (s + 1) % n);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSel((s) => (s - 1 + n) % n);
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (sel === 0) {
              onLocate();
              setOpen(false);
            } else if (shown[sel - 1]) choose(shown[sel - 1]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Places">
          <li
            role="option"
            aria-selected={sel === 0}
            onMouseDown={(e) => {
              e.preventDefault();
              onLocate();
              setOpen(false);
            }}
          >
            <span>⌖ Use my location</span>
            <span className="sub">Rounded to ~100 km on your device before it is sent</span>
          </li>
          {status === "loading" && <li className="sub">Searching…</li>}
          {status === "error" && <li className="sub">Search is unavailable right now. Try a quick pick or your location.</li>}
          {status === "idle" && q.trim().length >= 2 && results.length === 0 && <li className="sub">No matches.</li>}
          {shown.map((r, i) => (
            <li
              key={`${r.name}-${r.lat}-${r.lon}`}
              role="option"
              aria-selected={sel === i + 1}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(r);
              }}
            >
              <span>{r.name}</span>
              <span className="sub">
                {[r.admin1, r.country].filter(Boolean).join(", ") || `${Math.round(r.lat)}°, ${Math.round(r.lon)}°`}
                {q.trim().length < 2 && " · quick pick"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
