import type { Metadata, Viewport } from "next";
import { Anek_Bangla, Anek_Devanagari } from "next/font/google";
import "./globals.css";

const bangla = Anek_Bangla({ subsets: ["bengali", "latin"], variable: "--font-bangla" });
const devanagari = Anek_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari" });

export const metadata: Metadata = {
  title: "Call Maa",
  description: "Remember what your family told you, so the next call starts in the right place.",
};

export const viewport: Viewport = { themeColor: "#b5122e" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bangla.variable} ${devanagari.variable}`}>
      <body>{children}</body>
    </html>
  );
}
