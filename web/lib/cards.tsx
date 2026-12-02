// Share cards in three formats, drawn per request from live data (no stock
// art): "og" 1200×630 link preview, "square" 1080×1080 for feeds, "story"
// 1080×1920 for WhatsApp/Instagram/Snapchat status. Every card states its
// data time and sources; missing data is shown as missing (CLAUDE.md §2–3).
/* eslint-disable @next/next/no-img-element */

import { ImageResponse } from "next/og";
import { landPath, loadFonts, ovalPath, polar } from "./og";
import type { CmeCardData, MonthCardData, NowCardData, PlaceCardData, SpaceCardData } from "./cardData";

export type Format = "og" | "square" | "story";
export const SIZES: Record<Format, { width: number; height: number }> = {
  og: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};
export const isFormat = (f: string | null): f is Format => f === "og" || f === "square" || f === "story";

// Same "Mission Control" palette as the site (D-040).
const C = {
  bg: "#010306",
  text: "#d6f7ff",
  dim: "#9cc3cf",
  faint: "#7ba6b3",
  line: "#1b4855",
  go: "#39ff88",
  maybe: "#ffb000",
  stay: "#9cc3cf",
  storm: "#ff3d6e",
};
const CALL_COLOR = { go: C.go, maybe: C.maybe, stay: C.stay } as const;
const CALL_WORD = { go: "GO", maybe: "MAYBE", stay: "STAY IN" } as const;
const LEVEL_COLOR: Record<string, string> = {
  good: C.go,
  likely: C.go,
  possible: "#a8f0c8",
  camera: C.maybe,
  low: C.maybe,
  unlikely: "#3d4759",
  daylight: "#2a3344",
  not_now: "#3d4759",
};

const utc = (iso: string) => `${iso.slice(11, 16)} UTC`;

// ---------- shared pieces ----------

function Brand({ size, host }: { size: number; host?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: size * 0.5, fontSize: size, fontWeight: 700 }}>
        <svg width={size * 1.3} height={size * 1.3} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="10.5" fill="none" stroke={C.text} strokeOpacity="0.35" />
          <path d="M12 12 L12 1.5 A10.5 10.5 0 0 1 21.6 7.7 Z" fill={C.go} />
          <circle cx="12" cy="12" r="1.6" fill={C.text} />
        </svg>
        SolarRadar
      </div>
      {host ? <div style={{ display: "flex", fontSize: size * 0.72, color: C.dim }}>{host}</div> : null}
    </div>
  );
}

function Footer({ size, lines }: { size: number; lines: string[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {lines.map((l) => (
        <div key={l} style={{ display: "flex", fontSize: size, color: C.dim }}>
          {l}
        </div>
      ))}
    </div>
  );
}

/** Polar disk of the northern oval (live OVATION), optional place marker. */
async function Disk({ r, grid, marker }: { r: number; grid: PlaceCardData["grid"]; marker?: { lat: number; lon: number } | null }) {
  const land = await landPath(r);
  const oval = ovalPath(grid, r);
  const at = marker && marker.lat >= 40 ? polar(r)(marker.lon, marker.lat).split(" ").map(Number) : null;
  return (
    <div style={{ display: "flex", width: r * 2, height: r * 2, borderRadius: r, overflow: "hidden", flexShrink: 0 }}>
      <svg width={r * 2} height={r * 2} viewBox={`0 0 ${r * 2} ${r * 2}`}>
        <circle cx={r} cy={r} r={r} fill="#04121a" stroke={C.line} strokeWidth="2" />
        {land ? <path d={land} fill="#0d2f3a" stroke="#2f7d91" strokeWidth="1" /> : null}
        {[50, 60, 70, 80].map((a) => (
          <circle key={a} cx={r} cy={r} r={((90 - a) / 50) * r} fill="none" stroke={C.line} strokeWidth="1.2" />
        ))}
        {oval ? <path d={oval.faint} fill={C.go} fillOpacity="0.32" /> : null}
        {oval ? <path d={oval.main} fill={C.go} fillOpacity="0.9" /> : null}
        <circle cx={r} cy={r} r={r - 1} fill="none" stroke={C.line} strokeWidth="2" />
        {at ? <circle cx={at[0]} cy={at[1]} r={Math.max(7, r / 26)} fill="none" stroke="#ffffff" strokeWidth={Math.max(3, r / 80)} /> : null}
        {at ? <circle cx={at[0]} cy={at[1]} r={Math.max(3, r / 70)} fill="#ffffff" /> : null}
      </svg>
    </div>
  );
}

function Pill({ text, color, filled, size }: { text: string; color: string; filled?: boolean; size: number }) {
  return (
    <div
      style={{
        display: "flex",
        border: `${Math.max(2, size / 11)}px solid ${color}`,
        background: filled ? color : "transparent",
        color: filled ? C.bg : color,
        borderRadius: 999,
        padding: `${size * 0.22}px ${size * 0.7}px`,
        fontSize: size,
        fontWeight: 700,
      }}
    >
      {text}
    </div>
  );
}

function HourChart({ hours, width, height, label }: { hours: PlaceCardData["hours"]; width: number; height: number; label: number }) {
  if (!hours.length) return null;
  const n = hours.length;
  const col = width / n;
  const barMax = height - label * 2.6;
  const every = n > 12 ? 3 : n > 6 ? 2 : 1;
  return (
    <div style={{ display: "flex", width, height, alignItems: "flex-end" }}>
      {hours.map((h, i) => {
        const bh = h.kp == null ? 0 : Math.max(6, (h.kp / 9) * barMax);
        return (
          <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: col, height }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
                alignItems: "center",
                height: barMax,
                width: col - 4,
                borderRadius: 8,
                border: h.best ? `3px solid ${C.go}` : "3px solid transparent",
                background: h.best ? "rgba(94,240,160,0.08)" : "transparent",
                paddingBottom: 3,
              }}
            >
              <div style={{ display: "flex", width: Math.max(6, col * 0.42), height: bh, background: LEVEL_COLOR[h.level] ?? C.faint, borderRadius: 4 }} />
            </div>
            <div
              style={{
                display: "flex",
                width: col - 6,
                height: label * 0.5,
                marginTop: label * 0.25,
                borderRadius: 3,
                background: h.cloud == null ? "transparent" : `rgba(150,163,184,${0.12 + (h.cloud / 100) * 0.7})`,
              }}
            />
            <div style={{ display: "flex", fontSize: label, color: h.best ? C.go : C.dim, marginTop: label * 0.3, height: label * 1.3 }}>
              {i % every === 0 || h.best ? h.label : ""}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Stats({ items, size, gap }: { items: { label: string; value: string }[]; size: number; gap: number }) {
  return (
    <div style={{ display: "flex", gap, flexWrap: "wrap" }}>
      {items.map((s) => (
        <div key={s.label} style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: size * 0.55, color: C.dim }}>{s.label}</div>
          <div style={{ display: "flex", fontSize: size, fontWeight: 700 }}>{s.value}</div>
        </div>
      ))}
    </div>
  );
}

function Nights({ nights, size, width }: { nights: PlaceCardData["nights"]; size: number; width: number }) {
  const w = (width - 2 * size * 0.8) / 3;
  return (
    <div style={{ display: "flex", gap: size * 0.8 }}>
      {nights.map((n) => (
        <div
          key={n.name}
          style={{
            display: "flex",
            flexDirection: "column",
            width: w,
            padding: size * 0.7,
            border: `2px solid ${LEVEL_COLOR[n.level] === "#3d4759" || n.level === "daylight" ? C.line : LEVEL_COLOR[n.level]}`,
            borderRadius: size * 0.8,
          }}
        >
          <div style={{ display: "flex", fontSize: size * 0.75, color: C.dim }}>{n.name}</div>
          <div style={{ display: "flex", fontSize: size, fontWeight: 700, color: LEVEL_COLOR[n.level] === "#3d4759" ? C.text : LEVEL_COLOR[n.level] }}>
            {n.word}
          </div>
          <div style={{ display: "flex", fontSize: size * 0.7, color: C.dim }}>
            {n.window ?? "no window"}
            {n.cloud != null ? ` · ${n.cloud}% cloud` : ""}
          </div>
        </div>
      ))}
    </div>
  );
}

function glow(color: string, at = "85% 0%") {
  return `radial-gradient(circle at ${at}, ${color}33 0%, ${color}00 58%), radial-gradient(circle at 50% 120%, #00e5ff1f 0%, #00e5ff00 55%), linear-gradient(180deg, #03090e 0%, #010306 60%)`;
}

const chartable = (d: PlaceCardData) => d.hours.length >= 5;

async function respond(node: React.ReactElement, f: Format) {
  return new ImageResponse(node, { ...SIZES[f], fonts: await loadFonts() });
}

// ---------- place ----------

export async function placeImage(d: PlaceCardData, f: Format, host: string) {
  const call = d.call;
  const color = call ? CALL_COLOR[call.call] : C.stay;
  const kicker = `${d.lat < 0 ? "Southern" : "Northern"} lights${d.region ? ` · ${d.region}` : ""}`;
  const callText = call ? `Tonight: ${CALL_WORD[call.call]}${call.call !== "stay" && call.best ? ` · best ${call.best}` : ""}` : "Forecast unavailable";
  const foot = [
    `NOAA OVATION & Kp · Open-Meteo · as of ${utc(d.asOf)}${d.stale ? " · ⚠ some data out of date" : ""}`,
    `Times ${d.zone}. Forecasts are probabilities, not promises.`,
  ];
  const marker = { lat: d.lat, lon: d.lon };

  if (f === "og") {
    return respond(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: C.bg,
          backgroundImage: glow(color, "20% 0%"),
          color: C.text,
          fontFamily: "Atkinson",
          padding: 52,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 32 }}>
          <Brand size={26} />
          <div style={{ display: "flex", flexShrink: 0, marginTop: 30, fontSize: 22, color: C.dim, letterSpacing: 2, textTransform: "uppercase" }}>
            {kicker}
          </div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: 8, fontSize: d.name.length > 16 ? 46 : 54, fontWeight: 700, lineHeight: 1.05 }}>
            Aurora tonight in {d.name}
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 18, flexWrap: "wrap" }}>
            <Pill text={callText} color={color} filled size={28} />
            {d.verdict ? <Pill text={d.verdict.word} color={LEVEL_COLOR[d.verdict.level] ?? C.stay} size={28} /> : null}
          </div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: "auto" }}>
            {chartable(d) ? <HourChart hours={d.hours} width={640} height={130} label={16} /> : <Stats items={d.stats} size={34} gap={32} />}
          </div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: 10 }}>
            <Footer size={16} lines={[`${host}${d.path} · ${foot[0]}`]} />
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center" }}>{await Disk({ r: 200, grid: d.grid, marker })}</div>
      </div>,
      f,
    );
  }

  if (f === "square") {
    return respond(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: C.bg,
          backgroundImage: glow(color),
          color: C.text,
          fontFamily: "Atkinson",
          padding: 64,
        }}
      >
        <Brand size={30} host={host} />
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 36, flexShrink: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 640 }}>
            <div style={{ display: "flex", fontSize: 24, color: C.dim, letterSpacing: 2, textTransform: "uppercase" }}>{kicker}</div>
            <div style={{ display: "flex", fontSize: d.name.length > 14 ? 60 : 72, fontWeight: 700, lineHeight: 1.02, marginTop: 8 }}>{d.name}</div>
            <div style={{ display: "flex", fontSize: 34, color: C.dim, marginTop: 6 }}>aurora tonight</div>
          </div>
          {await Disk({ r: 130, grid: d.grid, marker })}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 24, marginTop: 30, flexShrink: 0 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 150,
              height: 150,
              borderRadius: 999,
              background: color,
              color: C.bg,
              fontSize: call?.call === "stay" ? 32 : 46,
              fontWeight: 700,
            }}
          >
            {call ? CALL_WORD[call.call] : "—"}
          </div>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ display: "flex", fontSize: 36, fontWeight: 700, lineHeight: 1.15 }}>{call?.title ?? "Forecast unavailable right now"}</div>
            <div style={{ display: "flex", fontSize: 26, color: C.dim, marginTop: 6 }}>
              {[call?.best ? `Best hour ${call.best} ${d.zone}` : null, d.dress ? `dress for ${d.dress}` : null].filter(Boolean).join(" · ") || " "}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexShrink: 0, marginTop: 30 }}>
          {chartable(d) ? <HourChart hours={d.hours} width={952} height={190} label={20} /> : <Stats items={d.stats} size={40} gap={44} />}
        </div>
        <div style={{ display: "flex", flexShrink: 0, marginTop: 24 }}>
          <Nights nights={d.nights} size={24} width={952} />
        </div>
        <div style={{ display: "flex", flexShrink: 0, marginTop: "auto" }}>
          <Footer size={18} lines={foot} />
        </div>
      </div>,
      f,
    );
  }

  // story
  return respond(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.bg,
        backgroundImage: glow(color, "50% 0%"),
        color: C.text,
        fontFamily: "Atkinson",
        padding: 80,
      }}
    >
      <Brand size={38} />
      <div style={{ display: "flex", flexShrink: 0, marginTop: 56, fontSize: 32, color: C.dim, letterSpacing: 3, textTransform: "uppercase" }}>{kicker}</div>
      <div style={{ display: "flex", fontSize: d.name.length > 12 ? 92 : 116, fontWeight: 700, lineHeight: 1, marginTop: 12 }}>{d.name}</div>
      <div style={{ display: "flex", fontSize: 44, color: C.dim, marginTop: 10 }}>aurora tonight</div>
      <div style={{ display: "flex", alignItems: "center", gap: 30, marginTop: 40, flexShrink: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 210,
            height: 210,
            borderRadius: 999,
            background: color,
            color: C.bg,
            fontSize: call?.call === "stay" ? 44 : 64,
            fontWeight: 700,
          }}
        >
          {call ? CALL_WORD[call.call] : "—"}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", fontSize: 48, fontWeight: 700, lineHeight: 1.12 }}>{call?.title ?? "Forecast unavailable right now"}</div>
          {call?.best ? (
            <div style={{ display: "flex", fontSize: 34, color: C.go, marginTop: 10 }}>
              Best hour {call.best} {d.zone}
            </div>
          ) : null}
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 44, flexShrink: 0 }}>
        {await Disk({ r: chartable(d) ? 230 : 280, grid: d.grid, marker })}
      </div>
      {chartable(d) ? (
        <div style={{ display: "flex", flexShrink: 0, marginTop: 40 }}>
          <HourChart hours={d.hours} width={920} height={210} label={24} />
        </div>
      ) : null}
      <div style={{ display: "flex", flexShrink: 0, marginTop: 30 }}>
        <Nights nights={d.nights} size={28} width={920} />
      </div>
      <div style={{ display: "flex", flexShrink: 0, marginTop: 34 }}>
        <Stats items={d.dress ? [...d.stats.slice(0, 3), { label: "Dress for", value: d.dress.split(" · ")[0] }] : d.stats} size={46} gap={56} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
        <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>Check yours → {host}</div>
        <div style={{ display: "flex", flexShrink: 0, marginTop: 12 }}>
          <Footer size={22} lines={foot} />
        </div>
      </div>
    </div>,
    f,
  );
}

// ---------- space weather now ----------

export async function spaceImage(d: SpaceCardData, f: Format, host: string) {
  const kp = d.kp?.value ?? null;
  const color = kp == null ? C.stay : kp >= 5 ? C.storm : kp >= 4 ? C.maybe : C.go;
  const foot = [`NOAA SWPC real-time data · as of ${utc(d.asOf)}${d.stale ? " · ⚠ some feeds out of date" : ""}`];
  const kpBlock = (size: number) => (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.4 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: size * 2.4,
          height: size * 2.4,
          borderRadius: 999,
          border: `${size / 9}px solid ${color}`,
          fontSize: size * 1.2,
          fontWeight: 700,
          color,
        }}
      >
        {kp == null ? "—" : kp.toFixed(1)}
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: size * 0.45, color: C.dim }}>Kp now ({d.kp?.kind ?? "unavailable"})</div>
        <div style={{ display: "flex", fontSize: size * 0.7, fontWeight: 700 }}>{d.gScale ?? "Unavailable"}</div>
        {d.cme ? (
          <div style={{ display: "flex", fontSize: size * 0.42, color: C.storm, marginTop: 4 }}>
            CME modeled to arrive {d.cme.hoursAway > 0 ? `in ~${d.cme.hoursAway} h` : "about now"} (±10 h)
          </div>
        ) : null}
      </div>
    </div>
  );
  const statBlock = (size: number, gap: number) => (
    <div style={{ display: "flex", gap, flexWrap: "wrap" }}>
      {d.stats.map((s) => (
        <div key={s.label} style={{ display: "flex", flexDirection: "column", width: size * 8.2 }}>
          <div style={{ display: "flex", fontSize: size * 0.5, color: C.dim }}>{s.label}</div>
          <div style={{ display: "flex", fontSize: size, fontWeight: 700 }}>{s.value}</div>
          <div style={{ display: "flex", fontSize: size * 0.48, color: C.dim }}>{s.note}</div>
        </div>
      ))}
    </div>
  );
  if (f === "og") {
    return respond(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: C.bg,
          backgroundImage: glow(color, "20% 0%"),
          color: C.text,
          fontFamily: "Atkinson",
          padding: 52,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 30 }}>
          <Brand size={26} />
          <div style={{ display: "flex", flexShrink: 0, marginTop: 28, fontSize: 52, fontWeight: 700, lineHeight: 1.05 }}>{d.headline}</div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: 24 }}>{kpBlock(52)}</div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: "auto" }}>{statBlock(30, 28)}</div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: 12 }}>
            <Footer size={16} lines={[`${host} · ${foot[0]}`]} />
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center" }}>{await Disk({ r: 200, grid: d.grid })}</div>
      </div>,
      f,
    );
  }
  const story = f === "story";
  return respond(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.bg,
        backgroundImage: glow(color, "50% 0%"),
        color: C.text,
        fontFamily: "Atkinson",
        padding: story ? 80 : 64,
      }}
    >
      <Brand size={story ? 38 : 30} host={story ? undefined : host} />
      <div
        style={{
          display: "flex",
          flexShrink: 0,
          marginTop: story ? 80 : 40,
          fontSize: story ? 32 : 24,
          color: C.dim,
          letterSpacing: 3,
          textTransform: "uppercase",
        }}
      >
        Space weather now
      </div>
      <div style={{ display: "flex", fontSize: story ? 96 : 66, fontWeight: 700, lineHeight: 1.02, marginTop: 10 }}>{d.headline}</div>
      <div style={{ display: "flex", flexShrink: 0, marginTop: story ? 60 : 34 }}>{kpBlock(story ? 80 : 58)}</div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: story ? 60 : 24 }}>{await Disk({ r: story ? 300 : 150, grid: d.grid })}</div>
      <div style={{ display: "flex", flexShrink: 0, marginTop: story ? 60 : 24 }}>{statBlock(story ? 50 : 36, story ? 40 : 30)}</div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
        {story ? <div style={{ display: "flex", fontSize: 36, fontWeight: 700, marginBottom: 12 }}>Can you see the aurora tonight? → {host}</div> : null}
        <Footer size={story ? 22 : 18} lines={[...foot, "Northern oval: NOAA OVATION model now."]} />
      </div>
    </div>,
    f,
  );
}

// ---------- CME countdown ----------

function Transit({ d, width, height }: { d: NonNullable<CmeCardData["cme"]>; width: number; height: number }) {
  // Progress from the model's own launch and arrival times — geometry, not a new estimate.
  const total = Date.parse(d.arrival) - Date.parse(d.launched);
  const p = total > 0 ? Math.min(1, Math.max(0, (Date.now() - Date.parse(d.launched)) / total)) : 1;
  const h = height;
  const sunR = h * 0.36;
  const sx = sunR * 2 + h * 0.15;
  const ex = width - h * 0.2;
  const x = sx + (ex - sx) * p;
  return (
    <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`}>
      <line x1={sx} y1={h / 2} x2={ex} y2={h / 2} stroke="#3a4660" strokeWidth="3" strokeDasharray="10 10" />
      <circle cx={sunR + 2} cy={h / 2} r={sunR} fill="#f5c76b" />
      <path
        d={`M${x - h * 0.1} ${h * 0.14} A ${h * 0.46} ${h * 0.46} 0 0 1 ${x - h * 0.1} ${h * 0.86}`}
        fill="none"
        stroke={C.storm}
        strokeWidth={h * 0.07}
        strokeLinecap="round"
      />
      <circle cx={ex} cy={h / 2} r={h * 0.13} fill="#5d8cc7" />
    </svg>
  );
}

export async function cmeImage(d: CmeCardData, f: Format, host: string) {
  const c = d.cme;
  const src = `NASA CCMC DONKI · WSA-Enlil model · as of ${utc(d.asOf)}`;
  const caveat = "Model arrivals are uncertain by about ±10 hours; the storm depends on the CME's magnetic orientation.";
  const big = c ? (c.hoursAway > 0 ? `${c.hoursAway} h` : "Arriving") : "None";
  const title = c ? (c.glancing ? "A CME is modeled to graze Earth" : "A CME is heading for Earth") : "No Earth-directed CME modeled right now";
  const when = c ? `Modeled arrival ${new Date(c.arrival).toUTCString().slice(0, 22)} UTC` : "The countdown appears when NASA's model has one.";
  const facts = c
    ? [
        { label: "Launched", value: `${new Date(c.launched).toUTCString().slice(5, 11)} ${c.launched.slice(11, 16)} UTC` },
        { label: "Speed", value: c.speed ? `${Math.round(c.speed)} km/s` : "—" },
        { label: "Model Kp", value: c.kpRange ? `${c.kpRange[0]}–${c.kpRange[1]}` : "—" },
      ]
    : [];
  const bg = { background: C.bg, backgroundImage: glow(c ? C.storm : C.stay, "15% 0%"), color: C.text, fontFamily: "Atkinson" };
  const S = (o: React.CSSProperties) => ({ display: "flex", flexShrink: 0, ...o }) as React.CSSProperties;
  const countdown = (size: number, stack: boolean) => (
    <div style={S({ flexDirection: stack ? "column" : "row", alignItems: stack ? "flex-start" : "flex-end", gap: stack ? 0 : 18 })}>
      <div style={S({ fontSize: size, fontWeight: 700, color: c ? C.storm : C.dim, lineHeight: 1.15 })}>{big}</div>
      {c && c.hoursAway > 0 ? (
        <div style={S({ fontSize: size * 0.26, color: C.dim, paddingBottom: stack ? 0 : size * 0.16 })}>until modeled arrival</div>
      ) : null}
    </div>
  );

  if (f === "og") {
    return respond(
      <div style={{ width: "100%", height: "100%", display: "flex", ...bg, padding: 52 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 28 }}>
          <Brand size={26} />
          <div style={S({ marginTop: 26, fontSize: 20, color: C.dim, letterSpacing: 2, textTransform: "uppercase" })}>Coronal mass ejection</div>
          <div style={S({ marginTop: 6, fontSize: 42, fontWeight: 700, lineHeight: 1.1 })}>{title}</div>
          <div style={S({ marginTop: 10 })}>{countdown(104, false)}</div>
          <div style={S({ fontSize: 24 })}>{when}</div>
          {c ? <div style={S({ marginTop: 14 })}>{Transit({ d: c, width: 600, height: 84 })}</div> : null}
          <div style={S({ marginTop: "auto" })}>
            <Footer size={15} lines={[`${host} · ${src}`, caveat]} />
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 22, width: 400 }}>
          {facts.length ? <Stats items={facts} size={34} gap={18} /> : null}
          {await Disk({ r: 130, grid: d.grid })}
        </div>
      </div>,
      f,
    );
  }

  if (f === "square") {
    return respond(
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", ...bg, padding: 64 }}>
        <Brand size={30} host={host} />
        <div style={S({ marginTop: 40, fontSize: 24, color: C.dim, letterSpacing: 2, textTransform: "uppercase" })}>Coronal mass ejection</div>
        <div style={S({ marginTop: 8, fontSize: 56, fontWeight: 700, lineHeight: 1.1 })}>{title}</div>
        <div style={S({ marginTop: 18 })}>{countdown(150, false)}</div>
        <div style={S({ fontSize: 30 })}>{when}</div>
        {c ? <div style={S({ marginTop: 30 })}>{Transit({ d: c, width: 952, height: 170 })}</div> : null}
        {facts.length ? (
          <div style={S({ marginTop: 34 })}>
            <Stats items={facts} size={40} gap={56} />
          </div>
        ) : null}
        <div style={S({ marginTop: "auto" })}>
          <Footer size={18} lines={[src, caveat]} />
        </div>
      </div>,
      f,
    );
  }

  return respond(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", ...bg, padding: 80 }}>
      <Brand size={38} />
      <div style={S({ marginTop: 80, fontSize: 32, color: C.dim, letterSpacing: 3, textTransform: "uppercase" })}>Coronal mass ejection</div>
      <div style={S({ marginTop: 12, fontSize: 80, fontWeight: 700, lineHeight: 1.08 })}>{title}</div>
      <div style={S({ marginTop: 40 })}>{countdown(230, true)}</div>
      <div style={S({ marginTop: 20, fontSize: 40 })}>{when}</div>
      {c ? <div style={S({ marginTop: 50 })}>{Transit({ d: c, width: 920, height: 220 })}</div> : null}
      {facts.length ? (
        <div style={S({ marginTop: 50 })}>
          <Stats items={facts} size={50} gap={60} />
        </div>
      ) : null}
      <div style={S({ justifyContent: "center", marginTop: 50 })}>{await Disk({ r: 190, grid: d.grid })}</div>
      <div style={S({ flexDirection: "column", marginTop: "auto" })}>
        <div style={S({ fontSize: 36, fontWeight: 700, marginBottom: 12 })}>Will you see the aurora? → {host}</div>
        <Footer size={22} lines={[src, caveat]} />
      </div>
    </div>,
    f,
  );
}

// ---------- where it is right now ----------

export async function nowImage(d: NowCardData, f: Format, host: string) {
  const story = f === "story";
  const s = story ? 1.5 : f === "square" ? 1.15 : 1;
  const rows = d.spots.slice(0, f === "og" ? 5 : f === "square" ? 7 : 8);
  const WORD: Record<string, string> = { likely: "Likely", possible: "Possible", low: "Low" };
  const list = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 * s, width: "100%" }}>
      {rows.length ? (
        rows.map((r) => (
          // Name flexes; level and % keep their size, so a row never runs off the card.
          <div key={r.name} style={{ display: "flex", alignItems: "center", gap: 14 * s, width: "100%" }}>
            <div style={{ display: "flex", flexShrink: 0, width: 16 * s, height: 16 * s, borderRadius: 99, background: LEVEL_COLOR[r.level] }} />
            <div style={{ display: "flex", flex: 1, minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", fontSize: 30 * s, fontWeight: 700 }}>{r.name}</div>
            <div style={{ display: "flex", flexShrink: 0, fontSize: 24 * s, color: LEVEL_COLOR[r.level], width: 120 * s }}>{WORD[r.level]}</div>
            <div style={{ display: "flex", flexShrink: 0, width: 190 * s, justifyContent: "flex-end", fontSize: 24 * s, color: C.dim }}>
              {r.overhead}% overhead
            </div>
          </div>
        ))
      ) : (
        <div style={{ display: "flex", fontSize: 30 * s, color: C.dim }}>Nowhere on our list right now — the oval is quiet or in daylight.</div>
      )}
    </div>
  );
  const foot = [`NOAA OVATION model for ${utc(d.asOf)} · ${d.total} of our places have a chance and a dark sky`];
  if (f === "og") {
    return respond(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: C.bg,
          backgroundImage: glow(C.go, "20% 0%"),
          color: C.text,
          fontFamily: "Atkinson",
          padding: 52,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 28 }}>
          <Brand size={26} />
          <div style={{ display: "flex", flexShrink: 0, marginTop: 26, fontSize: 48, fontWeight: 700, lineHeight: 1.05 }}>Where the aurora is right now</div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: 22 }}>{list}</div>
          <div style={{ display: "flex", flexShrink: 0, marginTop: "auto" }}>
            <Footer size={16} lines={[`${host} · ${foot[0]}`]} />
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center" }}>{await Disk({ r: 200, grid: d.grid })}</div>
      </div>,
      f,
    );
  }
  return respond(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.bg,
        backgroundImage: glow(C.go, "50% 0%"),
        color: C.text,
        fontFamily: "Atkinson",
        padding: story ? 80 : 64,
      }}
    >
      <Brand size={story ? 38 : 30} host={story ? undefined : host} />
      <div style={{ display: "flex", fontSize: story ? 96 : 64, fontWeight: 700, lineHeight: 1.02, marginTop: story ? 80 : 40 }}>
        Where the aurora is right now
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: story ? 60 : 28 }}>{await Disk({ r: story ? 300 : 150, grid: d.grid })}</div>
      <div style={{ display: "flex", flexShrink: 0, width: "100%", marginTop: story ? 60 : 28 }}>{list}</div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
        {story ? <div style={{ display: "flex", fontSize: 36, fontWeight: 700, marginBottom: 12 }}>Check your sky → {host}</div> : null}
        <Footer size={story ? 22 : 18} lines={foot} />
      </div>
    </div>,
    f,
  );
}

// ---------- best nights, next 4 weeks ----------

function MonthStrip({ days, width, height, label }: { days: MonthCardData["days"]; width: number; height: number; label: number }) {
  const col = width / days.length;
  const barMax = height - label * 1.8;
  return (
    <div style={{ display: "flex", width, height, alignItems: "flex-end" }}>
      {days.map((d, i) => (
        <div key={d.date} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: col, height }}>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", height: barMax }}>
            {d.top ? <div style={{ display: "flex", fontSize: label * 0.9, fontWeight: 700, color: C.go, marginBottom: 4 }}>{d.top}</div> : null}
            <div
              style={{
                display: "flex",
                width: Math.max(5, col * 0.6),
                height: Math.max(4, (d.maxKp / 9) * (barMax - label * 1.4)),
                background: LEVEL_COLOR[d.level] ?? C.faint,
                opacity: d.top ? 1 : 0.55,
                borderRadius: 3,
              }}
            />
          </div>
          <div style={{ display: "flex", fontSize: label * 0.75, color: C.dim, marginTop: 4 }}>{i % 3 === 0 ? d.label : ""}</div>
        </div>
      ))}
    </div>
  );
}

export async function monthImage(d: MonthCardData, f: Format, host: string) {
  const S = (o: React.CSSProperties) => ({ display: "flex", flexShrink: 0, ...o }) as React.CSSProperties;
  const W = SIZES[f].width;
  const pad = f === "story" ? 80 : f === "square" ? 64 : 52;
  const k = f === "story" ? 1.45 : f === "square" ? 1.1 : 0.9;
  const foot = [
    `NOAA 27-day outlook${d.issued ? ` issued ${d.issued.slice(0, 10)}` : ""} × darkness and Moon here${d.stale ? " · ⚠ outlook out of date" : ""}`,
    "Long-range guide with low skill — check the 3-night forecast nearer the date.",
  ];
  const list = (
    <div style={S({ flexDirection: "column", gap: 10 * k })}>
      {d.top.length ? (
        d.top.slice(0, f === "og" ? 3 : 5).map((n, i) => (
          <div key={n.label} style={S({ alignItems: "center", gap: 16 * k })}>
            <div
              style={S({
                width: 44 * k,
                height: 44 * k,
                borderRadius: 99,
                background: C.go,
                color: C.bg,
                fontSize: 24 * k,
                fontWeight: 700,
                alignItems: "center",
                justifyContent: "center",
              })}
            >
              {i + 1}
            </div>
            <div style={S({ fontSize: 32 * k, fontWeight: 700, width: 230 * k })}>{n.label}</div>
            <div style={S({ fontSize: 24 * k, color: C.dim })}>
              Kp {n.maxKp} · Moon {Math.round(n.moon * 100)}% · {n.darkHours} h dark
            </div>
          </div>
        ))
      ) : (
        <div style={S({ fontSize: 30 * k, color: C.dim })}>No night in the outlook reaches what this place needs.</div>
      )}
    </div>
  );
  return respond(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.bg,
        backgroundImage: glow(C.go, "85% 0%"),
        color: C.text,
        fontFamily: "Atkinson",
        padding: pad,
      }}
    >
      <Brand size={f === "story" ? 38 : f === "square" ? 30 : 26} host={f === "story" ? undefined : host} />
      <div style={S({ marginTop: 34 * k, fontSize: 24 * k, color: C.dim, letterSpacing: 2, textTransform: "uppercase" })}>
        Next 4 weeks{d.region ? ` · ${d.region}` : ""}
      </div>
      <div style={S({ marginTop: 6, fontSize: (d.name.length > 14 ? 54 : 64) * k, fontWeight: 700, lineHeight: 1.05 })}>Best aurora nights in {d.name}</div>
      <div style={S({ marginTop: 28 * k })}>{list}</div>
      <div style={S({ marginTop: f === "og" ? "auto" : 40 * k })}>
        <MonthStrip days={d.days} width={W - pad * 2} height={f === "og" ? 120 : f === "square" ? 230 : 330} label={22 * k} />
      </div>
      <div style={S({ flexDirection: "column", marginTop: f === "og" ? 10 : "auto" })}>
        {f === "story" ? <div style={S({ fontSize: 36, fontWeight: 700, marginBottom: 12 })}>Plan your trip → {host}</div> : null}
        <Footer size={f === "og" ? 15 : f === "square" ? 18 : 22} lines={f === "og" ? [`${host} · ${foot[0]}`, foot[1]] : foot} />
      </div>
    </div>,
    f,
  );
}
