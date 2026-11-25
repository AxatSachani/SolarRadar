"use client";

import { useEffect, useRef, useState } from "react";

// Mounts children only when the placeholder nears the viewport, so code
// split with next/dynamic is fetched on demand — on 3G the first view
// (verdict, sky, map) loads without the below-the-fold sections' code.
export function LazyMount({ children, minHeight = 400 }: { children: React.ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) {
      setShow(true);
      return;
    }
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShow(true), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return show ? <>{children}</> : <div ref={ref} style={{ minHeight }} aria-busy="true" />;
}
