import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { LESSONS } from "@/lib/lessons";

export const metadata: Metadata = {
  title: "Learn: aurora and space weather, explained | SolarRadar",
  description: "Short, accurate explainers on the Kp index, Bz, how aurora forecasts work and why they miss.",
  alternates: { canonical: "/learn" },
};

export default function Learn() {
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 48 }}>
        <section className="section" style={{ paddingTop: 28 }}>
          <div className="label">Learn</div>
          <h1 style={{ fontSize: "var(--step-3)", margin: "8px 0 18px" }}>Aurora and space weather, explained</h1>
          <div className="grid two">
            {LESSONS.map((l) => (
              <a key={l.slug} className="panel" href={`/learn/${l.slug}`} style={{ textDecoration: "none", color: "inherit" }}>
                <h2 style={{ fontSize: "var(--step-1)", marginBottom: 6 }}>{l.title}</h2>
                <p className="small muted">{l.description}</p>
              </a>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
