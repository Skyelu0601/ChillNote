"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { attributedStoreLink } from "@/lib/links";

const DISMISS_KEY = "chillscript_mobile_banner_dismissed";

export function StickyAppBanner() {
  const [visible, setVisible] = useState(false);
  const [platform, setPlatform] = useState<"appStore" | "googlePlay">("appStore");

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {
      /* ignore */
    }
    const ua = navigator.userAgent || "";
    if (/android/i.test(ua)) setPlatform("googlePlay");
    setVisible(true);
  }, []);

  if (!visible) return null;

  return (
    <div className="mobile-sticky-banner" role="region" aria-label="Download ChillScript App">
      <button
        type="button"
        className="mobile-sticky-close"
        aria-label="Dismiss banner"
        onClick={() => {
          setVisible(false);
          try {
            window.sessionStorage.setItem(DISMISS_KEY, "1");
          } catch {
            /* ignore */
          }
        }}
      >
        <X size={15} aria-hidden />
      </button>
      <img src="/assets/chillscript-logo.png" alt="" width={32} height={32} className="mobile-sticky-icon" />
      <div className="mobile-sticky-copy">
        <strong>ChillScript App</strong>
        <span>Save &amp; transcribe videos · 7-day free trial</span>
      </div>
      <a
        className="mobile-sticky-cta"
        href={attributedStoreLink(platform, "sticky_banner", "mobile")}
      >
        Try Free
      </a>
    </div>
  );
}
