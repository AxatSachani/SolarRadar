import type { FeedStatus } from "@/lib/types";
import { formatUTC, relativeTime } from "@/lib/format";
import { Icon } from "./Icon";

// ---------- provenance line, used under every value (§2.3) ----------

export function AsOf({
  time,
  status,
  now,
  prefix = "as of",
  source,
}: {
  time: string | null | undefined;
  status: FeedStatus;
  now: Date | null;
  prefix?: string;
  source?: string;
}) {
  if (status === "down" || !time) {
    return (
      <span className="asof down">
        <Icon name="warn" size={12} /> Unavailable: no recent data from the source
      </span>
    );
  }
  const rel = now ? ` (${relativeTime(time, now)})` : "";
  if (status === "stale") {
    return (
      <span className="asof stale">
        <Icon name="warn" size={12} /> Out of date: last reading {formatUTC(time, now ?? undefined)}
        {rel}
      </span>
    );
  }
  return (
    <span className="asof">
      {prefix} {formatUTC(time, now ?? undefined)}
      {rel}
      {source ? `, ${source}` : ""}
    </span>
  );
}
