"use client";

import { useEffect, useRef } from "react";

// Grows the preview to the email's own height, so a long email is never cut off and a short one leaves no grey gap.
export function EmailFrame({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const fit = () => {
      const doc = frame.contentDocument;
      if (!doc || doc.URL === "about:blank") return;
      const height = `${Math.ceil(doc.documentElement.getBoundingClientRect().height)}px`;
      if (height !== "0px" && frame.style.height !== height) frame.style.height = height;
    };
    fit();
    frame.addEventListener("load", fit);
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => { frame.removeEventListener("load", fit); observer.disconnect(); };
  }, []);
  // No scripts run inside. Same-origin lets the page measure the email, and a click may only move the page itself to the lesson.
  return <iframe ref={ref} className="email-frame" title={title} srcDoc={html} sandbox="allow-same-origin allow-top-navigation-by-user-activation" />;
}
