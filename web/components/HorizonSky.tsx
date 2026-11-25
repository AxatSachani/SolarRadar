import type { Verdict } from "@/lib/types";

// The view toward the pole from the chosen place. Glow height and brightness
// come ONLY from the verdict's modeled probabilities; sky brightness comes from
// the computed sun elevation. With no verdict, the sky has no aurora at all —
// the illustration never implies more than the data says.

const W = 800;
const H = 300;
const HORIZON = 236;

// Deterministic pseudo-random so server and client render identical SVG.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const starRand = rng(7);
const STARS = Array.from({ length: 70 }, () => ({
  x: starRand() * W,
  y: starRand() * (HORIZON - 30),
  r: starRand() < 0.15 ? 1.4 : 0.8,
  o: 0.35 + starRand() * 0.5,
}));

const rayRand = rng(42);
const RAYS = Array.from({ length: 34 }, (_, i) => ({
  x: (i / 34) * W + rayRand() * 18,
  w: 14 + rayRand() * 22,
  h: 0.55 + rayRand() * 0.45, // fraction of the glow height
}));

// A low treeline/hill silhouette along the horizon.
const GROUND =
  `M0 ${HORIZON} ` +
  Array.from({ length: 41 }, (_, i) => {
    const x = i * 20;
    const y = HORIZON - 4 - ((i * 37) % 11) - (i % 5 === 0 ? 9 : 0);
    return `L${x} ${y}`;
  }).join(" ") +
  ` L${W} ${HORIZON} L${W} ${H} L0 ${H} Z`;

export function HorizonSky({ verdict }: { verdict: Verdict | null }) {
  const over = verdict?.overheadProbability ?? 0;
  const near = verdict?.horizonProbability ?? 0;
  const strength = Math.max(over, near);
  const sky = verdict?.sky ?? "dark";

  // Height: horizon-only activity hugs the horizon; overhead activity climbs high.
  const glowHeight = over >= 20 ? HORIZON - 24 : 18 + (near / 100) * 150;
  // Brightness: probability-driven, and washed out by daylight/twilight.
  const daylight = sky === "bright" ? 0.12 : sky === "twilight" ? 0.55 : 1;
  const opacity = strength === 0 ? 0 : Math.min(1, 0.15 + strength / 55) * daylight;
  const redFringe = strength >= 50 && sky !== "bright";
  const wash = sky === "bright" ? 0.6 : sky === "twilight" ? 0.28 : 0;
  const toward = verdict?.hemisphere === "south" ? "south" : "north";

  const label = verdict
    ? `Illustration of the sky looking ${toward}: ${
        opacity === 0 ? "no aurora glow" : `aurora glow up to about ${Math.round((glowHeight / HORIZON) * 90)}° above the horizon`
      }, ${sky === "dark" ? "dark sky" : sky === "twilight" ? "twilight sky" : "bright sky"}.`
    : "Illustration of a night sky over a horizon. Choose a place to see the aurora outlook there.";

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--sky-top)" />
          <stop offset="1" stopColor="var(--sky-low)" />
        </linearGradient>
        <linearGradient id="ray" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--aurora)" stopOpacity="0" />
          <stop offset="0.55" stopColor="var(--aurora)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--aurora)" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="fringe" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--aurora-high)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--aurora-high)" stopOpacity="0.5" />
        </linearGradient>
        <radialGradient id="horizonGlow" cx="0.5" cy="1" r="0.75">
          <stop offset="0" stopColor="var(--aurora)" stopOpacity="0.6" />
          <stop offset="1" stopColor="var(--aurora)" stopOpacity="0" />
        </radialGradient>
        <filter id="soft" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>

      <rect width={W} height={H} fill="url(#sky)" />
      <g opacity={1 - wash}>
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="var(--text)" opacity={s.o} />
        ))}
      </g>

      {opacity > 0 && (
        <g
          className="curtain"
          style={{ ["--glow-opacity" as string]: opacity }}
          opacity={opacity}
          filter="url(#soft)"
        >
          <rect x={0} y={HORIZON - glowHeight * 0.6} width={W} height={glowHeight * 0.6} fill="url(#horizonGlow)" />
          {RAYS.map((r, i) => {
            const h = glowHeight * r.h;
            return <rect key={i} x={r.x} y={HORIZON - h} width={r.w} height={h} fill="url(#ray)" />;
          })}
          {redFringe && (
            <rect x={0} y={HORIZON - glowHeight - 30} width={W} height={50} fill="url(#fringe)" />
          )}
        </g>
      )}

      {wash > 0 && <rect width={W} height={H} fill="var(--day-wash, #6f8fbf)" opacity={wash} />}

      <path d={GROUND} fill="var(--ground)" />
      <text x={W / 2} y={H - 18} textAnchor="middle" fill="var(--muted)" fontSize="15" fontFamily="inherit">
        {toward === "north" ? "N" : "S"}
      </text>
    </svg>
  );
}
