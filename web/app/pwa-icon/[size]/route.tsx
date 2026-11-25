import { ImageResponse } from "next/og";

// App icons drawn on the server from the logo geometry (no image files).
const SIZES = new Set([96, 192, 512]);

export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const n = Number((await params).size);
  if (!SIZES.has(n)) return new Response("not found", { status: 404 });
  return new ImageResponse(<Mark size={n} />, {
    width: n,
    height: n,
    headers: { "Cache-Control": "public, max-age=604800, immutable" },
  });
}

export function Mark({ size }: { size: number }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#05070c" }}>
      <svg width={size * 0.78} height={size * 0.78} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10.5" fill="none" stroke="#e1e7f0" strokeOpacity="0.45" strokeWidth="1.2" />
        <circle cx="12" cy="12" r="6" fill="none" stroke="#e1e7f0" strokeOpacity="0.3" />
        <path d="M12 12 L12 1.5 A10.5 10.5 0 0 1 21.6 7.7 Z" fill="#5ef0a0" />
        <circle cx="12" cy="12" r="1.8" fill="#e1e7f0" />
      </svg>
    </div>
  );
}
