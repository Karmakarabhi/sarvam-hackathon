import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Call Maa",
    short_name: "Call Maa",
    description: "Remember what your family told you, so the next call starts in the right place.",
    start_url: "/",
    display: "standalone",
    background_color: "#fcfcfe",
    theme_color: "#b5122e",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
