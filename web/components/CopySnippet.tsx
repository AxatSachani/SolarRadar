"use client";

import { useState } from "react";
import { useOrigin } from "@/lib/useOrigin";

// A copyable code snippet whose `{origin}` placeholders become the domain the
// page is served from (see lib/useOrigin).
export function CopySnippet({ template, label = "Copy" }: { template: string; label?: string }) {
  const origin = useOrigin("https://your-site");
  const text = template.replaceAll("{origin}", origin);
  const [done, setDone] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone("Copied");
    } catch {
      setDone("Select and copy manually");
    }
    setTimeout(() => setDone(null), 2500);
  };
  return (
    <div className="snippet-wrap">
      <pre className="snippet">{text}</pre>
      <button className="button ghost snippet-copy" type="button" onClick={copy} aria-live="polite">
        {done ?? label}
      </button>
    </div>
  );
}
