import type { KpResponse, NowResponse, SolarWindResponse } from "./types";

// Server-side only: the Next.js server talks to Go over the internal network.
// The browser always uses same-origin /api/v1/* (never upstream providers, §2.2).
const INGEST_URL = process.env.INGEST_URL ?? "http://localhost:8080";

export type Loaded<T> = { ok: true; data: T } | { ok: false; error: string };

async function getJSON<T>(path: string, revalidate: number): Promise<Loaded<T>> {
  try {
    const res = await fetch(`${INGEST_URL}${path}`, {
      next: { revalidate },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { ok: false, error: `Data service returned ${res.status}` };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    // Never substitute data. The page renders an explicit "unavailable" state.
    return { ok: false, error: "Data service unreachable" };
  }
}

export const getNow = () => getJSON<NowResponse>("/v1/now", 30);
export const getKp = () => getJSON<KpResponse>("/v1/kp", 60);
export const getSolarWind = () => getJSON<SolarWindResponse>("/v1/solarwind?hours=6", 60);
