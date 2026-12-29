import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./fonts/font.css";
import "./header.css";

export const metadata: Metadata = {
  title: "QuantumLens | Zcash Transaction Privacy Simulator",
  description:
    "Simulate a Zcash payment locally and see which addresses, amounts and fees would be visible on the blockchain.",
  referrer: "no-referrer",
  other: { "page-type": "software", "site-kind": "software" },
};
export const viewport: Viewport = { themeColor: "#0b0c0e", width: "device-width", initialScale: 1 };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-type="software">
      <body>{children}</body>
    </html>
  );
}
