"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { esAdmin, esDemo, supabase } from "@/lib/supabase";

type Estado = { tipo: "cargando" } | { tipo: "ok" | "denegado"; email: string } | { tipo: "error"; mensaje: string };
type Ctx = { email: string; cerrarSesion: () => Promise<void> };
const AdminCtx = createContext<Ctx | null>(null);

export function useAdmin() {
  const c = useContext(AdminCtx);
  if (!c) throw new Error("useAdmin fuera de AuthGate");
  return c;
}

// Guardia del cliente (export estático: no hay servidor). Solo decide qué se muestra; los datos los protegen RLS y los RPC.
export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });

  useEffect(() => {
    let sb;
    try {
      sb = supabase();
    } catch (e) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- falta de configuración: se informa una sola vez al montar
      setEstado({ tipo: "error", mensaje: (e as Error).message });
      return;
    }
    if (esDemo()) {
      // Modo prueba: sin JWT que verificar.
      setEstado({ tipo: "ok", email: "modo prueba" });
      return;
    }
    const aplicar = (s: { access_token: string; user: { email?: string } } | null) => {
      if (!s) return router.replace("/login/");
      setEstado({ tipo: esAdmin(s.access_token) ? "ok" : "denegado", email: s.user.email ?? "" });
    };
    sb.auth.getSession().then(({ data }) => aplicar(data.session));
    // Sin await dentro del callback: supabase-js lo ejecuta dentro de un lock de auth.
    const { data } = sb.auth.onAuthStateChange((_evento, s) => aplicar(s));
    return () => data.subscription.unsubscribe();
  }, [router]);

  const cerrarSesion = async () => {
    await supabase().auth.signOut();
    router.replace("/login/");
  };

  if (estado.tipo === "ok") return <AdminCtx value={{ email: estado.email, cerrarSesion }}>{children}</AdminCtx>;

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="card w-full max-w-md p-8 text-center" role={estado.tipo === "cargando" ? "status" : "alert"}>
        {estado.tipo === "cargando" && <p>Verificando sesión…</p>}
        {estado.tipo === "error" && <p className="msg-error">{estado.mensaje}</p>}
        {estado.tipo === "denegado" && (
          <>
            <h1 className="text-xl font-semibold">Tu cuenta no tiene permiso de administrador</h1>
            <p className="mt-2 text-text-muted">
              {estado.email} no es administradora del sindicato. Si acaban de darte el permiso, cierra sesión y vuelve a entrar.
            </p>
            <button type="button" className="btn-secondary mt-6" onClick={cerrarSesion}>Cerrar sesión</button>
          </>
        )}
      </div>
    </main>
  );
}
