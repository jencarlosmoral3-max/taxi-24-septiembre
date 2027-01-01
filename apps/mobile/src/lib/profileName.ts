// Nombre del usuario: la verdad es profiles.full_name (el conductor lo lee por RLS); el dispositivo solo guarda el que se escribió en el registro.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useProfileSetup } from '@/store/profileSetup';
import { getMyName } from './driver';
import { useSession } from './auth';
import { localNameFor } from './profileNameCore';
import { RideError } from './rideCore';
import { supabase } from './supabase';

export const NAME_MAX = 60; // profiles.full_name no tiene límite en la base: el tope vive aquí y en el campo del registro
export const myNameKey = (uid: string | undefined) => ['my-name', uid] as const;

export function useMyName(uid: string | undefined) {
  return useQuery({ queryKey: myNameKey(uid), enabled: !!uid, staleTime: Infinity, queryFn: () => getMyName(uid!) });
}

// Escribe el nombre solo si el servidor no tiene uno (UPDATE condicional: nunca pisa un nombre existente). Lanza RideError.
export async function fillMyName(uid: string, name: string): Promise<void> {
  const clean = name.trim().slice(0, NAME_MAX);
  if (clean.length < 2) return;
  const { error } = await supabase.from('profiles').update({ full_name: clean }).eq('id', uid).or('full_name.is.null,full_name.eq.');
  if (error) throw new RideError(error);
}

// Corrección desde Perfil: sí pisa el nombre existente. Lanza el error crudo: la pantalla mira su código.
export async function updateMyName(uid: string, name: string): Promise<void> {
  // select + single: un UPDATE que no toca ninguna fila no da error por sí solo.
  const { error } = await supabase.from('profiles').update({ full_name: name.trim().slice(0, NAME_MAX) }).eq('id', uid).select('id').single();
  if (error) throw error;
}

// Una vez por sesión de la app y cuenta: completa el nombre vacío del servidor con el del dispositivo. No bloquea nada; si falla se reintenta al abrir la app.
export function ProfileNameSync(): null {
  const uid = useSession()?.user.id;
  const qc = useQueryClient();
  const local = useProfileSetup((s) => localNameFor(uid, s.nameUid, s.name));
  const server = useMyName(uid).data;
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!uid || server === undefined || server.trim() || !local.trim() || done.current === uid) return;
    done.current = uid;
    fillMyName(uid, local).then(
      () => qc.setQueryData(myNameKey(uid), local.trim().slice(0, NAME_MAX)),
      (e) => {
        done.current = null; // permite reintentar cuando cambie el nombre local o se reabra la app
        console.warn('[perfil] no se pudo completar el nombre', e);
      },
    );
  }, [uid, server, local, qc]);
  return null;
}
