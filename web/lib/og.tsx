// Server-side share-image rendering (next/og). Every card is drawn from live
// data at request time — no stock art. Used by app/opengraph-image.tsx and
// app/aurora/[city]/opengraph-image.tsx.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { CELLS, LATS, decodeGrid } from "./auroraMap";
import type { AuroraGridResponse } from "./types";

export const OG_SIZE = { width: 1200, height: 630 };

const FONT_DIR = join(process.cwd(), "node_modules/@fontsource/atkinson-hyperlegible/files");
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 700; style: "normal" }[]> | null = null;
export function loadFonts() {
  fonts ??= Promise.all([
    readFile(join(FONT_DIR, "atkinson-hyperlegible-latin-400-normal.woff")).then((data) => ({ name: "Atkinson", data, weight: 400 as const, style: "normal" as const })),
    readFile(join(FONT_DIR, "atkinson-hyperlegible-latin-700-normal.woff")).then((data) => ({ name: "Atkinson", data, weight: 700 as const, style: "normal" as const })),
  ]);
  return fonts;
}

export const polar = (r: number) => (lon: number, lat: number) => {
  const rr = ((90 - lat) / 50) * r;
  const th = (lon * Math.PI) / 180;
  return `${(r + rr * Math.sin(th)).toFixed(1)} ${(r + rr * Math.cos(th)).toFixed(1)}`;
};

let landCache: Promise<string> | null = null;
/** Northern-hemisphere coastlines (our vendored Natural Earth file) as one path. */
export function landPath(r: number): Promise<string> {
  landCache ??= readFile(join(process.cwd(), "public/geo/land-110m.v1.json"), "utf8")
    .then((t) => {
      const pt = polar(r);
      let d = "";
      for (const ring of (JSON.parse(t) as { rings: number[][] }).rings) {
        let north = false;
        for (let i = 1; i < ring.length; i += 2) if (ring[i] > 300) north = true;
        if (!north) continue;
        for (let i = 0; i < ring.length; i += 2) d += `${i === 0 ? "M" : "L"}${pt(ring[i] / 10, Math.max(ring[i + 1] / 10, 25))}`;
        d += "Z";
      }
      return d;
    })
    .catch(() => "");
  return landCache;
}

/** SVG paths of the northern auroral oval in a polar disk of radius r centred
 *  at (r, r), edge at 40°N, 0° longitude at the bottom: exact 1° cells, in the
 *  map legend's bands (faint: 5–9%, main: 10%+). */
export function ovalPath(grid: AuroraGridResponse | null, r: number): { faint: string; main: string } | null {
  if (!grid?.data || grid.status === "down") return null;
  let cells: Uint8Array;
  try {
    cells = decodeGrid(grid.data);
  } catch {
    return null;
  }
  if (cells.length !== CELLS) return null;
  const pt = polar(r);
  let faint = "";
  let main = "";
  for (let lon = 0; lon < 360; lon++) {
    for (let lat = 41; lat <= 89; lat++) {
      const p = cells[lon * LATS + lat + 90];
      if (p < 5) continue;
      const quad = `M${pt(lon - 0.5, lat - 0.5)}L${pt(lon + 0.5, lat - 0.5)}L${pt(lon + 0.5, lat + 0.5)}L${pt(lon - 0.5, lat + 0.5)}Z`;
      if (p >= 10) main += quad;
      else faint += quad;
    }
  }
  return { faint, main };
}

export type CardLevel = "likely" | "possible" | "low" | "unlikely" | "not_now" | "storm" | "quiet" | "active";

const LEVEL_COLOR: Record<CardLevel, string> = {
  likely: "#5ef0a0",
  possible: "#b9f5d3",
  low: "#f2b95c",
  unlikely: "#a3aec0",
  not_now: "#a3aec0",
  storm: "#ff6f8e",
  active: "#f2b95c",
  quiet: "#a3aec0",
};

export async function renderCard({
  kicker,
  title,
  level,
  levelText,
  stats,
  footer,
  oval,
  call,
}: {
  kicker: string;
  title: string;
  level: CardLevel;
  levelText: string;
  /** Optional second pill: tonight's go/maybe/stay (lib/decision). */
  call?: { text: string; level: CardLevel } | null;
  stats: { label: string; value: string }[];
  footer: string;
  oval: { faint: string; main: string } | null;
}) {
  const land = await landPath(230);
  const color = LEVEL_COLOR[level];
  const R = 230;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#05070c", color: "#e1e7f0", fontFamily: "Atkinson", padding: 56 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 40 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 26, fontWeight: 700 }}>
            <svg width="34" height="34" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="10.5" fill="none" stroke="#e1e7f0" strokeOpacity="0.35" />
              <path d="M12 12 L12 1.5 A10.5 10.5 0 0 1 21.6 7.7 Z" fill="#5ef0a0" />
              <circle cx="12" cy="12" r="1.6" fill="#e1e7f0" />
            </svg>
            SolarRadar
          </div>
          <div style={{ display: "flex", marginTop: 44, fontSize: 24, color: "#7d889c", letterSpacing: 2, textTransform: "uppercase" }}>{kicker}</div>
          <div style={{ display: "flex", marginTop: 12, fontSize: call ? 54 : 60, fontWeight: 700, lineHeight: 1.05 }}>{title}</div>
          <div style={{ display: "flex", marginTop: call ? 20 : 26, gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", border: `3px solid ${color}`, color, borderRadius: 999, padding: "8px 24px", fontSize: 34, fontWeight: 700 }}>
              {levelText}
            </div>
            {call ? (
              <div
                style={{
                  display: "flex",
                  background: LEVEL_COLOR[call.level],
                  color: "#05070c",
                  borderRadius: 999,
                  padding: "6px 22px",
                  fontSize: 30,
                  fontWeight: 700,
                }}
              >
                {call.text}
              </div>
            ) : null}
          </div>
          <div style={{ display: "flex", gap: 36, marginTop: "auto", paddingTop: 20 }}>
            {stats.map((s) => (
              <div key={s.label} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ fontSize: 20, color: "#7d889c" }}>{s.label}</div>
                <div style={{ fontSize: 36, fontWeight: 700 }}>{s.value}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 19, color: "#7d889c" }}>{footer}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <svg width={R * 2} height={R * 2} viewBox={`0 0 ${R * 2} ${R * 2}`}>
            <circle cx={R} cy={R} r={R} fill="#0a0e17" stroke="#263043" strokeWidth="2" />
            {land ? <path d={land} fill="#1a2232" stroke="#3a4660" strokeWidth="1" /> : null}
            {[50, 60, 70, 80].map((a) => (
              <circle key={a} cx={R} cy={R} r={((90 - a) / 50) * R} fill="none" stroke="#263043" strokeWidth="1.2" />
            ))}
            {oval ? <path d={oval.faint} fill="#5ef0a0" fillOpacity="0.32" /> : null}
            {oval ? <path d={oval.main} fill="#5ef0a0" fillOpacity="0.9" /> : null}
            {/* Mask everything outside the disc (satori has no clip paths). */}
            <circle cx={R} cy={R} r={R * 1.5} fill="none" stroke="#05070c" strokeWidth={R} />
            <circle cx={R} cy={R} r={R - 1} fill="none" stroke="#263043" strokeWidth="2" />
          </svg>
          <div style={{ display: "flex", marginTop: 12, fontSize: 18, color: "#7d889c" }}>
            {oval == null ? "aurora model unavailable" : "NOAA OVATION · northern oval now · faint 5–9%, bright 10%+"}
          </div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: await loadFonts() },
  );
}
