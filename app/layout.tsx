import type { Metadata, Viewport } from "next";
import { Anek_Bangla, Anek_Devanagari } from "next/font/google";
import { Pwa } from "@/components/Pwa";
import "./globals.css";

const bangla = Anek_Bangla({ subsets: ["bengali", "latin"], variable: "--font-bangla" });
const devanagari = Anek_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari" });

export const metadata: Metadata = {
  title: "Call Maa",
  description: "Remember what your family told you, so the next call starts in the right place.",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
  appleWebApp: { capable: true, title: "Call Maa", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#b5122e" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bangla.variable} ${devanagari.variable}`}>
      <body>
        {children}
        <Pwa />
      </body>
    </html>
  );
}
