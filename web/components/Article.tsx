import { SiteHeader } from "./SiteHeader";
import { LESSONS } from "@/lib/lessons";

export function Article({ slug, kicker, children }: { slug: string; kicker: string; children: React.ReactNode }) {
  const l = LESSONS.find((x) => x.slug === slug)!;
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 48 }}>
        <article className="section article" style={{ maxWidth: "var(--measure)", paddingTop: 28 }}>
          <nav className="small faint" aria-label="Breadcrumb" style={{ marginBottom: 12 }}>
            <a href="/learn">Learn</a> / {l.title}
          </nav>
          <div className="label">{kicker}</div>
          <h1 style={{ fontSize: "var(--step-3)", margin: "8px 0 14px" }}>{l.title}</h1>
          {children}
          <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "32px 0 16px" }} />
          <p className="small muted">More:</p>
          <ul className="small">
            {LESSONS.filter((x) => x.slug !== slug).map((x) => (
              <li key={x.slug}>
                <a href={`/learn/${x.slug}`}>{x.title}</a>
              </li>
            ))}
          </ul>
        </article>
      </main>
    </div>
  );
}

export function LiveBox({ children }: { children: React.ReactNode }) {
  return (
    <aside className="panel" style={{ margin: "18px 0" }} aria-label="Live value">
      <div className="label" style={{ marginBottom: 6 }}>
        Live right now
      </div>
      {children}
    </aside>
  );
}
