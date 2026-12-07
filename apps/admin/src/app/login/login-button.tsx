"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { activarDemo, desactivarDemo } from "@/lib/demo";
import { BASE_PATH, mensajeError, supabase } from "@/lib/supabase";

export function LoginButton() {
  const router = useRouter();
  const [error, setError] = useState<string>();

  async function ingresar() {
    setError(undefined);
    desactivarDemo(); // si quedó el modo prueba activo en la pestaña, supabase() devolvería el cliente falso
    try {
      const { error } = await supabase().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}${BASE_PATH}/solicitudes/` },
      });
      if (error) setError(mensajeError(error));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <button type="button" onClick={ingresar} className="btn-primary mt-8 h-14 w-full text-base">
        <Icon name="google" />
        Ingresar con Google
      </button>
      <button
        type="button"
        onClick={() => {
          activarDemo();
          router.push("/solicitudes/");
        }}
        className="btn-secondary mt-3 w-full"
      >
        Probar el panel (demo)
      </button>
      <p className="mt-2 text-center text-xs text-text-muted">Datos ficticios. Nada se guarda.</p>
      {error && <p role="alert" className="msg-error mt-4 text-sm">{error}</p>}
    </>
  );
}
