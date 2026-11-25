import type { FeedStatus } from "@/lib/types";

// Small shared pieces. Every status uses words as well as color (§2.7).

export function Logo({ size = 22 }: { size?: number }) {
  // A radar sweep over a horizon arc: drawn, not an image file.
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeOpacity="0.35" />
      <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeOpacity="0.25" />
      <path d="M12 12 L12 1.5 A10.5 10.5 0 0 1 21.6 7.7 Z" fill="var(--aurora)" fillOpacity="0.85" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    </svg>
  );
}

const STATUS_WORD: Record<FeedStatus, string> = { fresh: "live", stale: "out of date", down: "unavailable" };

export function StatusChip({ status, label }: { status: FeedStatus; label?: string }) {
  const cls = status === "fresh" ? "ok" : status === "stale" ? "warn" : "danger";
  return (
    <span className={`chip ${cls}`}>
      <span className={`dot ${status === "fresh" ? "live" : ""}`} aria-hidden="true" />
      {label ?? STATUS_WORD[status]}
    </span>
  );
}

export function SectionHead({
  id,
  kicker,
  title,
  lede,
  right,
}: {
  id: string;
  kicker: string;
  title: string;
  lede?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="section-head">
      <div>
        <div className="label kicker">{kicker}</div>
        <h2 id={id}>{title}</h2>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {right}
    </div>
  );
}

/** A compact sparkline. Gaps (null) break the line — never bridged. */
export function Sparkline({
  values,
  width = 120,
  height = 28,
  color = "var(--accent)",
  min,
  max,
  label,
}: {
  values: (number | null)[];
  width?: number;
  height?: number;
  color?: string;
  min?: number;
  max?: number;
  label: string;
}) {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length < 2) return null;
  const lo = min ?? Math.min(...nums);
  const hi = max ?? Math.max(...nums);
  const span = hi - lo || 1;
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) {
      pen = false;
      return;
    }
    const x = (i / (values.length - 1)) * width;
    const y = height - 2 - ((v - lo) / span) * (height - 4);
    d += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** Moon phase disc, drawn from the illuminated fraction (northern-sky view:
 *  waxing lit on the right). */
export function MoonIcon({ illumination, waxing, size = 18 }: { illumination: number; waxing: boolean; size?: number }) {
  const r = size / 2 - 1;
  const c = size / 2;
  const k = 2 * illumination - 1; // terminator ellipse x-scale
  const rx = Math.abs(k) * r;
  const lit = waxing ? 1 : -1; // +1 → lit limb on the right
  // Lit limb half-circle, then the terminator half-ellipse back.
  const limb = `M${c} ${c - r} A${r} ${r} 0 0 ${lit > 0 ? 1 : 0} ${c} ${c + r}`;
  const term = `A${rx} ${r} 0 0 ${k > 0 === lit > 0 ? 1 : 0} ${c} ${c - r}`;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={c} cy={c} r={r} fill="var(--line-2)" />
      <path d={`${limb} ${term} Z`} fill="var(--text)" />
    </svg>
  );
}
