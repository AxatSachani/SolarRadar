import { Logo } from "./ui";

// Header for content pages (cities, explainers). The live dashboard has its own.
export function SiteHeader() {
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
          <nav style={{ display: "flex", gap: 6 }} aria-label="Site">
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
