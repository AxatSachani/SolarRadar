"use client";

import { Component, useEffect, useRef, useState } from "react";

// Mounts children only when the placeholder nears the viewport, so code split
// with next/dynamic is fetched on demand — on 3G the first view (verdict, sky,
// map) loads without the below-the-fold sections' code.
//
// Two guards (from code review): a deep link (#section) mounts every section at
// once so the browser lands in the right place; and a section whose code can't
// load (offline, never cached) shows an honest message instead of taking the
// whole page down.
export function LazyMount({ children, minHeight = 400 }: { children: React.ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window) || window.location.hash) {
      setShow(true);
      return;
    }
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShow(true), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return show ? (
    <SectionBoundary minHeight={minHeight}>{children}</SectionBoundary>
  ) : (
    <div ref={ref} style={{ minHeight }} aria-busy="true" />
  );
}

/** Placeholder shown while a split chunk downloads: keeps the height. */
export function Loading({ minHeight = 400 }: { minHeight?: number }) {
  return (
    <div style={{ minHeight }} className="small faint" aria-busy="true">
      Loading…
    </div>
  );
}

class SectionBoundary extends Component<{ children: React.ReactNode; minHeight: number }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidMount() {
    window.addEventListener("online", this.retry);
  }
  componentWillUnmount() {
    window.removeEventListener("online", this.retry);
  }
  retry = () => this.setState({ failed: false });
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="unavailable" role="status" style={{ minHeight: Math.min(this.props.minHeight, 160) }}>
        This section couldn&apos;t load{typeof navigator !== "undefined" && !navigator.onLine ? " while you're offline" : ""}. It
        will retry when the connection is back.{" "}
        <button className="button ghost" type="button" onClick={this.retry}>
          Retry now
        </button>
      </div>
    );
  }
}
