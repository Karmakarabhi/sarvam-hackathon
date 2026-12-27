"use client";

import { useEffect } from "react";

/** Registers the service worker so Call Maa can be installed and show reminders. */
export function Pwa() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // The app still works without service worker support.
      });
    }
  }, []);
  return null;
}
