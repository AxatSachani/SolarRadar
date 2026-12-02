import type { FeedStatus, Now } from "@/lib/types";
import { kpThirds, relativeTime } from "@/lib/format";
import { LiveValue } from "./LiveValue";
import { Icon } from "./Icon";

// The instrument strip: every headline number at a glance, each with a
// one-word state. A missing value shows "—" plus why, never a placeholder.

type Cell = {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  state: string;
  tone?: "good" | "alert";
  status: FeedStatus;
  title: string;
};

export function Ticker({ data, now, stale = false }: { data: Now; now: Date | null; stale?: boolean }) {
  const sw = data.solarWind;
  const d = data.drivers;
  const kpE = data.kpEstimate.latest;
  const age = (iso: string | null | undefined) => (iso && now ? relativeTime(iso, now) : "");

  const cells: Cell[] = [
    {
      key: "kp",
      label: "Kp now (est.)",
      value: kpE ? kpThirds(kpE.kp) : null,
      state: kpE ? (kpE.kp >= 5 ? `G${Math.min(5, Math.floor(kpE.kp) - 4)} storm` : kpE.kp >= 4 ? "active" : "quiet") : "unavailable",
      tone: kpE && kpE.kp >= 5 ? "alert" : undefined,
      status: data.kpEstimate.status,
      title: `NOAA 1-minute estimated Kp, ${age(kpE?.time)}`,
    },
    {
      key: "bz",
      label: "Bz (GSM)",
      value: sw.bzGsm != null ? `${sw.bzGsm > 0 ? "+" : ""}${sw.bzGsm.toFixed(1)}` : null,
      unit: "nT",
      state:
        sw.bzGsm == null
          ? "unavailable"
          : d.southward.minutes >= 10
            ? `south for ${d.southward.minutes} min`
            : sw.bzGsm <= -5
              ? "strongly south"
              : sw.bzGsm < 0
                ? "south"
                : sw.bzGsm < 2
                  ? "near zero"
                  : "north (quiet)",
      tone: sw.bzGsm != null && sw.bzGsm <= -5 ? "good" : undefined,
      status: sw.mag.status,
      title: `Interplanetary magnetic field, north–south component, measured ${age(sw.magTime)}`,
    },
    {
      key: "v",
      label: "Wind speed",
      value: sw.speed != null ? String(Math.round(sw.speed)) : null,
      unit: "km/s",
      state: sw.speed == null ? "unavailable" : sw.speed >= 600 ? "fast" : sw.speed >= 450 ? "elevated" : "slow",
      tone: sw.speed != null && sw.speed >= 600 ? "good" : undefined,
      status: sw.plasma.status,
      title: `Solar wind speed at L1 (${sw.spacecraft ?? "spacecraft"}), ${age(sw.plasmaTime)}`,
    },
    {
      key: "n",
      label: "Density",
      value: sw.density != null ? sw.density.toFixed(1) : null,
      unit: "p/cm³",
      state: sw.density == null ? "unavailable" : sw.density >= 20 ? "dense" : sw.density >= 8 ? "moderate" : "thin",
      status: sw.plasma.status,
      title: "Solar wind proton density at L1",
    },
    {
      key: "c",
      label: "Coupling",
      value: d.coupling != null ? d.coupling.toFixed(1) : null,
      unit: "kNewell",
      state: d.coupling == null ? "unavailable" : d.coupling >= 10 ? "strong" : d.coupling >= 4 ? "moderate" : "weak",
      tone: d.coupling != null && d.coupling >= 10 ? "good" : undefined,
      status: sw.mag.status === "fresh" && sw.plasma.status === "fresh" ? "fresh" : "stale",
      title: "Newell (2007) solar wind–magnetosphere coupling, computed from the measured speed, By and Bz",
    },
    {
      key: "hp",
      label: "Aurora power N",
      value: data.hemiPower.north != null ? String(Math.round(data.hemiPower.north)) : null,
      unit: "GW",
      state: data.hemiPower.north == null ? "unavailable" : data.hemiPower.north >= 50 ? "strong" : data.hemiPower.north >= 20 ? "moderate" : "low",
      tone: data.hemiPower.north != null && data.hemiPower.north >= 50 ? "good" : undefined,
      status: data.hemiPower.status,
      title: "NOAA OVATION modeled total auroral power, northern hemisphere",
    },
    {
      key: "dst",
      label: "Dst",
      value: data.dst.latest ? String(Math.round(data.dst.latest.dst)) : null,
      unit: "nT",
      state: !data.dst.latest
        ? "unavailable"
        : data.dst.latest.dst <= -100
          ? "intense storm"
          : data.dst.latest.dst <= -50
            ? "storm"
            : data.dst.latest.dst <= -30
              ? "weak storm"
              : "quiet",
      tone: data.dst.latest && data.dst.latest.dst <= -50 ? "alert" : undefined,
      status: data.dst.status,
      title: `Kyoto quick-look Dst index (ring current), ${age(data.dst.latest?.time)}`,
    },
    {
      key: "x",
      label: "X-ray",
      value: data.xray.class ?? null,
      state: !data.xray.class ? "unavailable" : /^[MX]/.test(data.xray.class) ? "flaring" : /^C/.test(data.xray.class) ? "active" : "calm",
      tone: data.xray.class && /^[MX]/.test(data.xray.class) ? "alert" : undefined,
      status: data.xray.status,
      title: `GOES-${data.xray.satellite ?? ""} long-channel X-ray class`,
    },
    {
      key: "p",
      label: "Protons ≥10 MeV",
      value: data.protons.p10 != null ? (data.protons.p10 < 1 ? data.protons.p10.toFixed(2) : data.protons.p10.toPrecision(2)) : null,
      unit: "pfu",
      state: data.protons.sScale == null ? "unavailable" : data.protons.sScale > 0 ? `S${data.protons.sScale} storm` : "background",
      tone: (data.protons.sScale ?? 0) > 0 ? "alert" : undefined,
      status: data.protons.status,
      title: "GOES integral proton flux (NOAA S-scale channel)",
    },
    {
      key: "f",
      label: "F10.7",
      value: data.f107.flux != null ? String(Math.round(data.f107.flux)) : null,
      unit: "sfu",
      state: data.f107.flux == null ? "unavailable" : data.f107.flux >= 150 ? "high" : data.f107.flux >= 100 ? "moderate" : "low",
      status: data.f107.status,
      title: "10.7 cm solar radio flux (overall solar activity)",
    },
  ];

  return (
    <div className="ticker" role="list" aria-label="Live space weather readings">
      {cells.map((c) => (
        <div key={c.key} role="listitem" className={`tick ${c.tone ?? ""} ${c.status !== "fresh" || stale ? "stale" : ""}`} title={c.title}>
          <span className="label">{c.label}</span>
          <span className="v">
            <LiveValue value={c.value} />
            {c.value && c.unit && <small>{c.unit}</small>}
          </span>
          <span className="s">
            {c.status === "down" ? (
              "unavailable"
            ) : c.status === "stale" || stale ? (
              <>
                <Icon name="warn" size={11} /> out of date
              </>
            ) : (
              c.state
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
