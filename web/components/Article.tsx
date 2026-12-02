import { SiteHeader } from "./SiteHeader";
import { LESSONS } from "@/lib/lessons";

// Explainer layout: a readable column (≈74ch) centred with a sticky rail of
// the other lessons and the live tools, so wide screens aren't two-thirds
// empty. One column on phones (rail after the article).
export function Article({ slug, kicker, children }: { slug: string; kicker: string; children: React.ReactNode }) {
  const l = LESSONS.find((x) => x.slug === slug)!;
  return (
    <div className="app">
      <SiteHeader />
      <main id="main" className="wrap" style={{ paddingBottom: 48 }}>
        <div className="article-layout">
          <article className="section article">
            <nav className="small faint" aria-label="Breadcrumb" style={{ marginBottom: 12 }}>
              <a href="/learn">Learn</a> / {l.title}
            </nav>
            <div className="label">{kicker}</div>
            <h1 style={{ fontSize: "var(--step-3)", margin: "8px 0 14px" }}>{l.title}</h1>
            {children}
          </article>
          <ArticleRail current={slug} />
        </div>
      </main>
    </div>
  );
}

export function ArticleRail({ current }: { current?: string }) {
  return (
    <aside className="article-rail" aria-label="More from SolarRadar">
      <nav className="panel rail-card" aria-labelledby="rail-lessons">
        <div className="label" id="rail-lessons">
          Learn
        </div>
        <ol className="rail-list">
          {LESSONS.map((x) => (
            <li key={x.slug}>
              <a href={`/learn/${x.slug}`} aria-current={x.slug === current ? "page" : undefined}>
                {x.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <nav className="panel rail-card" aria-labelledby="rail-tools">
        <div className="label" id="rail-tools">
          Use it tonight
        </div>
        <ul className="rail-list rail-tools">
          <li>
            <a href="/">
              <strong>Check your sky</strong>
              <span>Verdict, best hour and clouds for your place</span>
            </a>
          </li>
          <li>
            <a href="/now">
              <strong>Where is it right now?</strong>
              <span>Every place with a chance and a dark sky</span>
            </a>
          </li>
          <li>
            <a href="/aurora">
              <strong>City forecasts</strong>
              <span>Tonight&apos;s odds for aurora towns and cities</span>
            </a>
          </li>
        </ul>
      </nav>
    </aside>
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
