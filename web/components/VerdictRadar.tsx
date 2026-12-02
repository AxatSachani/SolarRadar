// The primary readout gauge. Both arcs are NOAA OVATION's own numbers for
// this place — chance overhead (inner, bright) and the best chance toward the
// horizon (outer, dim) — and the caption carries the model time (§2.3). The
// rotating sweep is decoration only (paused with the motion toggle / reduced
// motion via CSS).

const LEVEL_TAG: Record<string, string> = {
  likely: "LIKELY",
  possible: "POSSIBLE",
  low: "LOW",
  unlikely: "UNLIKELY",
  daylight: "DAYLIGHT",
};

export function VerdictRadar({ overhead, horizon, level, time }: { overhead: number; horizon: number; level: string; time: string | null }) {
  const o = Math.max(0, Math.min(100, Math.round(overhead)));
  const h = Math.max(0, Math.min(100, Math.round(horizon)));
  const hm = time ? new Date(time).toISOString().slice(11, 16) + " UTC" : null;
  const arc = (r: number, pct: number) => {
    const c = 2 * Math.PI * r;
    return { strokeDasharray: `${(c * pct) / 100} ${c}` };
  };
  const ticks = Array.from({ length: 40 }, (_, i) => i);
  return (
    <figure className={`radar lvl-${level}`}>
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label={`NOAA OVATION model: ${o}% chance overhead, up to ${h}% toward the horizon${hm ? `, model time ${hm}` : ""}.`}
      >
        <defs>
          <linearGradient id="radar-sweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.28" />
          </linearGradient>
        </defs>
        <g className="radar-grid">
          <circle cx="100" cy="100" r="92" />
          <circle cx="100" cy="100" r="62" />
          <circle cx="100" cy="100" r="32" />
          <path d="M100 6V194M6 100H194" />
        </g>
        <g className="radar-ticks">
          {ticks.map((i) => {
            const a = (i / 40) * Math.PI * 2 - Math.PI / 2;
            const r1 = i % 10 === 0 ? 86 : 90;
            return <line key={i} x1={100 + Math.cos(a) * r1} y1={100 + Math.sin(a) * r1} x2={100 + Math.cos(a) * 96} y2={100 + Math.sin(a) * 96} />;
          })}
        </g>
        <g className="radar-sweep">
          <path d="M100 100 L100 8 A92 92 0 0 1 165 35 Z" fill="url(#radar-sweep)" />
        </g>
        <circle className="radar-track" cx="100" cy="100" r="78" />
        <circle className="radar-arc horizon" cx="100" cy="100" r="78" style={arc(78, h)} transform="rotate(-90 100 100)" />
        <circle className="radar-track" cx="100" cy="100" r="68" />
        <circle className="radar-arc overhead" cx="100" cy="100" r="68" style={arc(68, o)} transform="rotate(-90 100 100)" />
        <text x="100" y="96" className="radar-value" textAnchor="middle">
          {o}
          <tspan className="radar-pct">%</tspan>
        </text>
        <text x="100" y="116" className="radar-sub" textAnchor="middle">
          OVERHEAD
        </text>
        <text x="100" y="134" className="radar-tag" textAnchor="middle">
          {LEVEL_TAG[level] ?? level.toUpperCase()}
        </text>
      </svg>
      <figcaption>
        <span>
          <i className="sw overhead" aria-hidden="true" /> overhead {o}%
        </span>
        <span>
          <i className="sw horizon" aria-hidden="true" /> horizon {h}%
        </span>
        {hm && <span className="faint">OVATION · {hm}</span>}
      </figcaption>
    </figure>
  );
}
