import Link from "next/link";
import type { ReactNode } from "react";
import { DATOS, type Dato, esPendiente, hayPendientes, LEGAL_FECHA, LEGAL_FECHA_ISO, LEGAL_VERSION } from "@/lib/legal";

// Valor de un dato del sindicato: si falta, se ve resaltado como pendiente.
export function D({ k }: { k: Dato }) {
  const v = DATOS[k];
  return esPendiente(v) ? <mark className="rounded bg-primary px-1 font-medium text-on-primary">{v}</mark> : <>{v}</>;
}

export type Seccion = { id: string; titulo: string; cuerpo: ReactNode };

const DOCS = [
  { href: "/privacidad/", label: "Política de privacidad" },
  { href: "/terminos/", label: "Términos de uso" },
  { href: "/eliminar-cuenta/", label: "Eliminar mi cuenta" },
] as const;

const PROSA =
  "space-y-4 leading-7 [&_a]:text-primary [&_a]:underline [&_h3]:pt-2 [&_h3]:text-lg [&_h3]:font-semibold [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6";

export function LegalPage({ titulo, intro, secciones, actual }: { titulo: string; intro: ReactNode; secciones: Seccion[]; actual: string }) {
  return (
    <>
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-10 focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-on-primary">
        Ir al contenido
      </a>
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4">
          <p className="text-xl font-semibold text-primary">Vyro</p>
          <p className="text-sm text-text-muted">Sindicato 24 de Septiembre</p>
        </div>
      </header>
      <main id="contenido" className="mx-auto max-w-3xl px-4 py-8">
        {hayPendientes && (
          <aside role="note" className="card mb-8 border-primary">
            <p className="font-semibold">Borrador: aún no es el texto oficial</p>
            <p className="mt-1 text-text-muted">
              El sindicato y un abogado deben revisar este documento. Los datos marcados como{" "}
              <mark className="rounded bg-primary px-1 font-medium text-on-primary">[Pendiente]</mark> todavía no están confirmados.
            </p>
          </aside>
        )}
        <h1 className="text-3xl font-semibold leading-tight">{titulo}</h1>
        <p className="mt-2 text-sm text-text-muted">
          Versión {LEGAL_VERSION} · <time dateTime={LEGAL_FECHA_ISO}>{LEGAL_FECHA}</time>
        </p>
        <div className={`mt-6 ${PROSA}`}>{intro}</div>

        <nav aria-label="Índice" className="card mt-8">
          <h2 className="text-base font-semibold">Índice</h2>
          <ol className="mt-3 list-decimal space-y-1 pl-6 text-sm marker:text-text-muted">
            {secciones.map((s) => (
              <li key={s.id} className="pl-1">
                <a href={`#${s.id}`} className="inline-block min-h-8 py-1 underline">{s.titulo}</a>
              </li>
            ))}
          </ol>
        </nav>

        {secciones.map((s, i) => (
          <section key={s.id} aria-labelledby={s.id} className="mt-10 scroll-mt-4">
            <h2 id={s.id} className="text-2xl font-semibold leading-snug">
              {i + 1}. {s.titulo}
            </h2>
            <div className={`mt-4 ${PROSA}`}>{s.cuerpo}</div>
          </section>
        ))}
      </main>
      <footer className="mt-12 border-t border-border">
        <nav aria-label="Documentos legales" className="mx-auto flex max-w-3xl flex-wrap gap-x-6 gap-y-1 px-4 py-6 text-sm">
          {DOCS.map((d) => (
            <Link key={d.href} href={d.href} aria-current={d.label === actual ? "page" : undefined} className="inline-flex min-h-10 items-center underline aria-[current=page]:text-primary">
              {d.label}
            </Link>
          ))}
        </nav>
      </footer>
    </>
  );
}
