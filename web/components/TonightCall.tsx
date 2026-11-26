import type { Decision } from "@/lib/decision";

// The single answer most visitors came for. Every reason quotes a value shown
// elsewhere on the page; the colour is always backed by the word (§2.7).
const WORD = { go: "Go", maybe: "Maybe", stay: "Stay in" } as const;
const ICON = { go: "✦", maybe: "◐", stay: "○" } as const;

export function TonightCall({ d, action }: { d: Decision; action?: React.ReactNode }) {
  return (
    <section className={`tonight call-${d.call}`} aria-label={`Tonight's call: ${WORD[d.call]}. ${d.title}`}>
      <div className="tonight-badge">
        <span aria-hidden="true">{ICON[d.call]}</span>
        <b>{WORD[d.call]}</b>
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="tonight-top">
          <div className="label">Tonight&apos;s call</div>
          {action}
        </div>
        <p className="tonight-title">{d.title}</p>
        <ul className="tonight-reasons">
          {d.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
          {d.dress && <li className="dress">{d.dress}</li>}
        </ul>
      </div>
    </section>
  );
}
