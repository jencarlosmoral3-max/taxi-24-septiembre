"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { BASE_PATH, mensajeError, supabase } from "@/lib/supabase";

export function LoginButton() {
  const [error, setError] = useState<string>();

  async function ingresar() {
    setError(undefined);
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
      {error && <p role="alert" className="msg-error mt-4 text-sm">{error}</p>}
    </>
  );
}
