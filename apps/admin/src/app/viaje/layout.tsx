import type { Metadata } from "next";

// Pages no deja fijar cabeceras: el referrer se corta con meta y el token va en el fragmento, que nunca viaja al servidor.
export const metadata: Metadata = {
  title: "Viaje en vivo — Vyro",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function ViajeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
