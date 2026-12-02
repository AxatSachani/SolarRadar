import type { ViewId } from "@/lib/views";

// Stroke icons for the five categories (SVG, not emoji — consistent weight,
// themable with currentColor, decorative: the label always accompanies them).
const PATHS: Record<ViewId, React.ReactNode> = {
  tonight: <path d="M3 18c3-6 6-9 9-9s6 3 9 9M12 3v2M5.6 5.6l1.4 1.4M18.4 5.6 17 7M3 21h18" />,
  map: (
    <g>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" />
    </g>
  ),
  plan: (
    <g>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4M14.5 15.5a2.5 2.5 0 1 1-2-3.4 2 2 0 0 0 2 3.4z" />
    </g>
  ),
  space: (
    <g>
      <circle cx="6" cy="12" r="3" />
      <path d="M10 9.5c2 .8 2 4.2 0 5M13.5 8c3 1.6 3 6.4 0 8M17 6.5c4 2.4 4 8.6 0 11" />
    </g>
  ),
  forecast: <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />,
};

export function ViewIcon({ id, size = 18 }: { id: ViewId; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[id]}
    </svg>
  );
}
