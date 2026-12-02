"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

// Share a live card (app/card/[kind]): preview in three formats, send the
// IMAGE itself through the phone's share sheet (what spreads on WhatsApp /
// Instagram), download it, or post the link with a ready caption. All links
// below are opened by the user; we send nothing anywhere ourselves.
//
// Only the trigger <button> renders in place (valid inside <p>, <span>, …).
// The <dialog> is portalled to <body> and exists only while open, so where a
// caller puts the button can never produce invalid HTML nesting or a
// server/client hydration mismatch.

export type CardKind = "place" | "month" | "space" | "cme" | "now";
type Format = "og" | "square" | "story";
const FORMATS: { f: Format; label: string; hint: string; ratio: string }[] = [
  {
    f: "story",
    label: "Story",
    hint: "WhatsApp / Instagram status",
    ratio: "9 / 16",
  },
  { f: "square", label: "Square", hint: "Feeds and chats", ratio: "1 / 1" },
  {
    f: "og",
    label: "Wide",
    hint: "Link preview, X, Facebook",
    ratio: "1200 / 630",
  },
];

export function ShareSheet({
  kind,
  query = {},
  path,
  text,
  name,
  label = "Share",
  defaultFormat = "story",
  className = "button ghost",
}: {
  kind: CardKind;
  query?: Record<string, string>;
  /** Page the shared link opens (relative to this site). */
  path: string;
  /** Caption without the link. */
  text: string;
  /** For the downloaded file name. */
  name: string;
  label?: string;
  defaultFormat?: Format;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<Format>(defaultFormat);
  const [img, setImg] = useState<"loading" | "ok" | "error">("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [canFiles, setCanFiles] = useState(false);
  const [canCopyImg, setCanCopyImg] = useState(false);
  // One timestamp per opening, so the preview and the shared file match.
  const [stamp, setStamp] = useState(0);

  const qs = new URLSearchParams({
    ...query,
    f: format,
    t: String(stamp),
  }).toString();
  const src = `/card/${kind}?${qs}`;
  const url =
    typeof window !== "undefined"
      ? new URL(path, window.location.origin).toString()
      : path;
  const caption = `${text} ${url}`;
  const file = `solarradar-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${format}.png`;

  useEffect(() => {
    try {
      const probe = new File([new Uint8Array(1)], "x.png", {
        type: "image/png",
      });
      setCanFiles(
        typeof navigator.canShare === "function" &&
          navigator.canShare({ files: [probe] }),
      );
    } catch {
      setCanFiles(false);
    }
    setCanCopyImg(typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write);
  }, []);

  const show = () => {
    setStamp(Math.floor(Date.now() / 60_000)); // ≤ 1 request per minute per card on the CDN
    setImg("loading");
    setMsg(null);
    setOpen(true);
  };
  // The portalled dialog mounts after `open` flips; open it modally then.
  useEffect(() => {
    if (open && ref.current && !ref.current.open) ref.current.showModal();
  }, [open]);
  const close = () => {
    ref.current?.close();
    setOpen(false);
  };
  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 3000);
  };

  const getFile = async () => {
    const r = await fetch(src);
    if (!r.ok) throw new Error("card unavailable");
    return new File([await r.blob()], file, { type: "image/png" });
  };

  const shareImage = async () => {
    try {
      const f = await getFile();
      await navigator.share({ files: [f], text: caption, title: "SolarRadar" });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError")
        flash("Couldn't share the image — try Download");
    }
  };
  // Desktop: put the picture itself on the clipboard, to paste into WhatsApp
  // Web, Telegram Desktop, Slack… (the chat-app links below can only carry text).
  const copyImage = async () => {
    try {
      // Pass a promise so Safari keeps the click's user activation.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": getFile().then((f) => f as Blob) })]);
      flash("Image copied: paste it into any chat");
    } catch {
      flash("Couldn't copy the image — try Download");
    }
  };
  const download = async () => {
    try {
      const f = await getFile();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f);
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      flash("Image saved");
    } catch {
      flash("Couldn't make the image right now");
    }
  };
  const copy = async (s: string, what: string) => {
    try {
      await navigator.clipboard.writeText(s);
      flash(`${what} copied`);
    } catch {
      flash("Copy failed — select the text instead");
    }
  };

  const e = encodeURIComponent;
  const links = [
    { name: "WhatsApp", href: `https://wa.me/?text=${e(caption)}` },
    {
      name: "X",
      href: `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}`,
    },
    {
      name: "Telegram",
      href: `https://t.me/share/url?url=${e(url)}&text=${e(text)}`,
    },
    {
      name: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
    },
    {
      name: "Reddit",
      href: `https://www.reddit.com/submit?url=${e(url)}&title=${e(text)}`,
    },
    { name: "Email", href: `mailto:?subject=${e(text)}&body=${e(caption)}` },
  ];
  const fmt = FORMATS.find((x) => x.f === format)!;

  return (
    <>
      <button
        className={className}
        type="button"
        onClick={show}
        aria-haspopup="dialog"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v14" />
        </svg>
        {label}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={ref}
            className="share-sheet"
            aria-labelledby={titleId}
            onClose={() => setOpen(false)}
            onClick={(ev) => ev.target === ref.current && close()}
          >
            {open && (
              <div className="share-body">
                <div className="share-head">
                  <h2 id={titleId}>Share</h2>
                  <button
                    className="button ghost"
                    type="button"
                    onClick={close}
                    aria-label="Close"
                  >
                    ✕
                  </button>
                </div>
                <div className="seg" role="radiogroup" aria-label="Card format">
                  {FORMATS.map((x) => (
                    <button
                      key={x.f}
                      type="button"
                      role="radio"
                      aria-checked={format === x.f}
                      className={format === x.f ? "on" : ""}
                      onClick={() => {
                        setFormat(x.f);
                        setImg("loading");
                      }}
                    >
                      {x.label}
                    </button>
                  ))}
                </div>
                <p className="small faint" style={{ margin: "6px 0 10px" }}>
                  {fmt.hint} · drawn live from NOAA, NASA and Open-Meteo data
                  right now
                </p>
                <div
                  className="share-preview"
                  style={{ aspectRatio: fmt.ratio }}
                >
                  {img !== "ok" && (
                    <span className="small faint" role="status">
                      {img === "error"
                        ? "The card couldn't be drawn right now (a data feed may be down)."
                        : "Drawing the card…"}
                    </span>
                  )}
                  <img
                    key={src}
                    src={src}
                    alt={`Share card preview: ${text}`}
                    onLoad={() => setImg("ok")}
                    onError={() => setImg("error")}
                    style={{ opacity: img === "ok" ? 1 : 0 }}
                  />
                </div>
                {canFiles && (
                  <div className="share-native">
                    <button
                      className="button primary"
                      type="button"
                      onClick={shareImage}
                      disabled={img !== "ok"}
                    >
                      Share image to apps
                    </button>
                    <span className="small muted">
                      Opens your device&apos;s share menu: WhatsApp, Telegram, Instagram and every other app you have, with this picture and the
                      caption attached.
                    </span>
                  </div>
                )}
                <div className="share-actions">
                  {canCopyImg && (
                    <button className="button" type="button" onClick={copyImage} disabled={img !== "ok"}>
                      Copy image
                    </button>
                  )}
                  <button
                    className={`button ${canFiles ? "" : "primary"}`}
                    type="button"
                    onClick={download}
                    disabled={img !== "ok"}
                  >
                    Download
                  </button>
                  <button
                    className="button"
                    type="button"
                    onClick={() => copy(url, "Link")}
                  >
                    Copy link
                  </button>
                  <button
                    className="button"
                    type="button"
                    onClick={() => copy(caption, "Caption")}
                  >
                    Copy caption
                  </button>
                </div>
                <p className="small faint share-links-note">
                  Link + preview: these send the link and caption; WhatsApp, Telegram, X and Facebook then show the wide card as the link
                  preview.{canFiles ? " To attach the picture itself, use “Share image to apps”." : canCopyImg ? " To attach the picture itself, use “Copy image” and paste it." : ""}
                </p>
                <div className="share-links" aria-label="Post the link">
                  {links.map((l) => (
                    <a
                      key={l.name}
                      className="chip"
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {l.name}
                    </a>
                  ))}
                </div>
                <p className="share-caption small muted">{caption}</p>
                {msg && (
                  <p className="small" role="status" aria-live="polite">
                    {msg}
                  </p>
                )}
              </div>
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
