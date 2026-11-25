"use client";

import { useEffect, useRef, useState } from "react";

// One way to load data on the client: same-origin API only (§2.2), polling
// only while the tab is visible, optional lazy start when an element nears
// the viewport, and the LAST GOOD value kept (with its own timestamps) when
// a refresh fails — never replaced by anything invented.

export type Resource<T> = { data: T | null; error: boolean; loading: boolean };

export function useResource<T>(
  path: string | null,
  { every = 0, initial = null, lazyRef }: { every?: number; initial?: T | null; lazyRef?: React.RefObject<Element | null> } = {},
): Resource<T> {
  // Data is tagged with the path it came from: after the path changes (a new
  // place), the old place's answer is never shown under the new place's name.
  const [state, setState] = useState<Resource<T> & { path: string | null }>({ data: initial, error: false, loading: !initial && !!path, path });
  const [visible, setVisible] = useState(!lazyRef);
  const pathRef = useRef(path);
  pathRef.current = path;

  useEffect(() => {
    if (!lazyRef) return;
    const el = lazyRef.current;
    if (!el || !("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [lazyRef]);

  useEffect(() => {
    if (!path || !visible) return;
    let live = true;
    const load = async () => {
      try {
        const r = await fetch(`/api${path}`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as T;
        if (live && pathRef.current === path) setState({ data: d, error: false, loading: false, path });
      } catch {
        if (live) setState((s) => ({ ...s, error: true, loading: false }));
      }
    };
    setState((s) => (s.path === path ? { ...s, loading: !s.data } : { data: null, error: false, loading: true, path }));
    load();
    if (!every) return () => void (live = false);
    let id = setInterval(load, every);
    const onVis = () => {
      clearInterval(id);
      if (!document.hidden) {
        load();
        id = setInterval(load, every);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [path, every, visible]);

  return state.path === path ? state : { data: null, error: false, loading: !!path };
}
