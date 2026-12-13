// Historial: viajes terminados o cancelados del usuario (como pasajero o, en modo conductor, como conductor), por RLS sobre `rides` (ultimos 50).
import { useQuery } from '@tanstack/react-query';

import { useSession } from './auth';
import { RideError } from './rideCore';
import { supabase } from './supabase';
import { useAppMode } from '@/store/appMode';

export function useTrips() {
  const uid = useSession()?.user.id;
  const mode = useAppMode((s) => s.mode);
  return useQuery({
    queryKey: ['trips', uid, mode],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rides')
        .select('id,status,origin_text,destination_text,final_fare_cents,completed_at,cancelled_at,cancel_reason,driver_id,vehicle_id,created_at,payment_method')
        .eq(mode === 'driver' ? 'driver_id' : 'passenger_id', uid!)
        .in('status', ['completed', 'cancelled_passenger', 'cancelled_driver'])
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw new RideError(error);
      return data;
    },
  });
}

// Estrellas que el pasajero dio a ese viaje (ratings: solo ve las suyas).
export function useMyStars(rideId: string | undefined) {
  const uid = useSession()?.user.id;
  return useQuery({
    queryKey: ['my-stars', rideId, uid],
    enabled: !!rideId && !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.from('ratings').select('stars').eq('ride_id', rideId!).eq('rater_id', uid!).maybeSingle();
      if (error) throw new RideError(error);
      return data?.stars ?? null;
    },
  });
}
