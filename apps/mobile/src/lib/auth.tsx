import { useQuery } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { onDemoChange, esDemo } from './demo';
import { supabase } from './supabase';

// undefined = leyendo la sesion guardada
const SessionContext = createContext<Session | null | undefined>(undefined);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    // Al entrar/salir de la demo getSession responde con la sesion falsa o con la real.
    const read = () => {
      const modo = esDemo();
      supabase.auth.getSession().then(({ data }) => {
        if (esDemo() === modo) setSession(data.session); // una lectura vieja (de antes de entrar/salir de la demo) no pisa la actual
      });
    };
    read();
    // Los eventos del cliente real no deben pisar la sesion falsa (p. ej. un INITIAL_SESSION tardio).
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      if (!esDemo()) setSession(s);
    });
    const off = onDemoChange(() => {
      if (!esDemo()) setSession(null); // sin esperar a read(): si no, Gate monta PushSync con la sesion falsa; la demo solo se alcanza desde el login
      read();
    });
    return () => {
      off();
      data.subscription.unsubscribe();
    };
  }, []);
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);

// Solo para mostrar u ocultar pantallas: la autorización real es private.require_admin en cada RPC. La demo nunca es admin.
export const useIsAdmin = () => useSession()?.user.app_metadata?.role === 'admin';

// get_my_phone puede devolver null aunque el tipo generado diga string.
export function useMyPhone(userId: string | undefined) {
  return useQuery({
    queryKey: ['my-phone', userId],
    enabled: !!userId,
    retry: 1,
    queryFn: async ({ signal }): Promise<string | null> => {
      const { data, error } = await supabase.rpc('get_my_phone').abortSignal(signal); // Reintentar cancela la lectura colgada
      if (error) throw error;
      return (data as string | null) || null;
    },
  });
}
