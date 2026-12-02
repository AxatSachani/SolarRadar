import { Logo } from "./ui";

// Header for content pages (cities, explainers). The live dashboard has its own.
// `share`: a page-specific Share button kept in the sticky header, so it's
// one tap away however far down the page you are.
export function SiteHeader({ share }: { share?: React.ReactNode } = {}) {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="wrap">
          <div className="topbar-row">
            <a className="brand" href="/" aria-label="SolarRadar home">
              <Logo />
              SolarRadar <small>aurora &amp; space weather</small>
            </a>
            <div className="spacer" />
            {share && <div className="header-share">{share}</div>}
            <nav className="site-nav" style={{ display: "flex", gap: 6 }} aria-label="Site">
              <a className="button ghost" href="/">
                Live dashboard
              </a>
              <a className="button ghost" href="/now">
                Right now
              </a>
              <a className="button ghost" href="/aurora">
                Cities
              </a>
              <a className="button ghost" href="/learn">
                Learn
              </a>
            </nav>
          </div>
        </div>
      </header>
    </>
  );
}
