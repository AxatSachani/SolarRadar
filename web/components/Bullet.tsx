// A measured value against labelled ranges (bullet chart). The value and the
// band's name are always printed, so colour/position is never the only cue.
// `diverging` draws the fill from zero (for signed values like Bz).

export type Band = { upTo: number; label: string; tone?: "good" | "warn" | "alert" };

export function Bullet({
  label,
  value,
  unit,
  min,
  max,
  bands,
  decimals = 0,
  diverging = false,
}: {
  label: string;
  value: number | null;
  unit: string;
  min: number;
  max: number;
  bands: Band[];
  decimals?: number;
  diverging?: boolean;
}) {
  const pos = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100;
  const band = value == null ? null : (bands.find((b) => value < b.upTo) ?? bands[bands.length - 1]);
  const zero = diverging ? pos(0) : 0;
  const vp = value == null ? null : pos(value);
  const shown = value == null ? "—" : `${value > 0 && diverging ? "+" : ""}${value.toFixed(decimals)}`;
  let prev = min;
  return (
    <div
      className="bullet"
      role="img"
      aria-label={`${label}: ${value == null ? "unavailable" : `${shown}${unit ? ` ${unit}` : ""}, ${band?.label}`} (scale ${min} to ${max})`}
    >
      <div className="bullet-top">
        <span className="bullet-label">{label}</span>
        <span className="bullet-value">
          {shown}
          {value != null && <small> {unit}</small>}
        </span>
        <span className={`bullet-band ${band?.tone ?? ""}`}>{band?.label ?? "unavailable"}</span>
      </div>
      <div className="bullet-track" aria-hidden="true">
        {bands.map((b) => {
          const a = pos(prev);
          const w = pos(Math.min(b.upTo, max)) - a;
          prev = b.upTo;
          return <span key={b.label} className={`bullet-seg ${b.tone ?? ""}`} style={{ left: `${a}%`, width: `${w}%` }} title={b.label} />;
        })}
        {vp != null && <span className={`bullet-fill ${band?.tone ?? ""}`} style={{ left: `${Math.min(zero, vp)}%`, width: `${Math.abs(vp - zero)}%` }} />}
        {diverging && <span className="bullet-zero" style={{ left: `${zero}%` }} />}
        {vp != null && <span className="bullet-mark" style={{ left: `${vp}%` }} />}
      </div>
    </div>
  );
}

// Shared scales (aurora-relevant wording).
export const SCALES = {
  kp: {
    min: 0,
    max: 9,
    unit: "",
    decimals: 1,
    bands: [
      { upTo: 4, label: "quiet" },
      { upTo: 5, label: "active", tone: "good" },
      { upTo: 6, label: "G1 storm", tone: "good" },
      { upTo: 7, label: "G2 storm", tone: "warn" },
      { upTo: 1e9, label: "G3+ storm", tone: "alert" },
    ] as Band[],
  },
  speed: {
    min: 200,
    max: 900,
    unit: "km/s",
    bands: [
      { upTo: 400, label: "slow" },
      { upTo: 500, label: "moderate" },
      { upTo: 700, label: "fast", tone: "good" },
      { upTo: 1e9, label: "very fast", tone: "alert" },
    ] as Band[],
  },
  density: {
    min: 0,
    max: 30,
    unit: "p/cm³",
    decimals: 1,
    bands: [
      { upTo: 3, label: "thin" },
      { upTo: 10, label: "normal" },
      { upTo: 20, label: "dense", tone: "good" },
      { upTo: 1e9, label: "very dense", tone: "alert" },
    ] as Band[],
  },
  bz: {
    min: -20,
    max: 20,
    unit: "nT",
    decimals: 1,
    diverging: true,
    bands: [
      { upTo: -10, label: "strongly south", tone: "alert" },
      { upTo: -2, label: "south — good", tone: "good" },
      { upTo: 2, label: "near zero" },
      { upTo: 1e9, label: "north — quiet" },
    ] as Band[],
  },
  bt: {
    min: 0,
    max: 30,
    unit: "nT",
    decimals: 1,
    bands: [
      { upTo: 5, label: "weak" },
      { upTo: 10, label: "moderate" },
      { upTo: 20, label: "strong", tone: "good" },
      { upTo: 1e9, label: "very strong", tone: "alert" },
    ] as Band[],
  },
  coupling: {
    min: 0,
    max: 30,
    unit: "kNewell",
    decimals: 1,
    bands: [
      { upTo: 6, label: "weak" },
      { upTo: 15, label: "moderate", tone: "good" },
      { upTo: 1e9, label: "strong — aurora likely", tone: "good" },
    ] as Band[],
  },
  power: {
    min: 0,
    max: 150,
    unit: "GW",
    bands: [
      { upTo: 20, label: "quiet" },
      { upTo: 50, label: "moderate", tone: "good" },
      { upTo: 100, label: "active", tone: "warn" },
      { upTo: 1e9, label: "storm", tone: "alert" },
    ] as Band[],
  },
};
