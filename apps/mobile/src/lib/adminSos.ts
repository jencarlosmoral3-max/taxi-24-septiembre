// Datos de la pantalla SOS del admin. La autorización real es private.require_admin en cada RPC: la app solo oculta la pantalla.
import type { Database } from '@vyro/db-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isUuid } from './pushCore';
import { RideError } from './rideCore';
import { unwrap } from './rides';
import { supabase } from './supabase';

export type SosAlert = Database['public']['Functions']['admin_list_sos']['Returns'][number];
export const sosKey = (id: string) => ['admin-sos', id] as const;

// null = no está entre las últimas 200 alertas (muy vieja o inexistente).
export function useSosAlert(id: string) {
  return useQuery({
    queryKey: sosKey(id),
    enabled: isUuid(id),
    retry: 1,
    queryFn: async ({ signal }): Promise<SosAlert | null> => {
      const rows = await unwrap(supabase.rpc('admin_list_sos', { p_only_open: false }).abortSignal(signal)); // Reintentar cancela la lectura colgada
      return rows.find((r) => r.id === id) ?? null;
    },
  });
}

// Contacto de confianza de quien pidió ayuda; [] = no registró uno.
export function useSosContact(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin-sos-contact', id],
    enabled: enabled && isUuid(id),
    retry: 1,
    queryFn: async ({ signal }) => {
      const rows = await unwrap(supabase.rpc('admin_get_sos_contact', { p_sos_id: id }).abortSignal(signal));
      return rows[0] ?? null;
    },
  });
}

// Conductor y vehículo del viaje: el admin los lee por RLS (rides, profiles, vehicles).
export function useSosRide(rideId: string | null | undefined) {
  return useQuery({
    queryKey: ['admin-sos-ride', rideId],
    enabled: !!rideId,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from('rides').select('driver_id,vehicle_id').eq('id', rideId!).maybeSingle();
      if (error) throw new RideError(error);
      return { driverId: data?.driver_id ?? null, vehicleId: data?.vehicle_id ?? null };
    },
  });
}

export function useResolveSos(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(supabase.rpc('admin_resolve_sos', { p_sos_id: id })),
    onSuccess: () => {
      qc.setQueryData<SosAlert | null>(sosKey(id), (a) => (a && a.id === id ? { ...a, handled_at: a.handled_at ?? new Date().toISOString() } : a)); // solo esta alerta
      void qc.refetchQueries({ queryKey: sosKey(id) }); // sin esperar
    },
  });
}
