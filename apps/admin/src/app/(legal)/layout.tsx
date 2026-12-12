import type { Metadata, Viewport } from "next";

// Páginas públicas que exige Google Play: indexables (el layout raíz del panel es noindex).
export const metadata: Metadata = { robots: { index: true, follow: true } };
export const viewport: Viewport = { themeColor: "#191919", colorScheme: "dark" };

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
