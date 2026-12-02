// Parada larga durante el viaje: si la posicion del telefono no se mueve > 30 m en app_config.long_stop_s, avisa una vez.
// Sin permiso de ubicacion no hay forma de saberlo: no avisa. shortcut: usa el GPS del pasajero (va en el vehiculo).
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import { nextAnchor, stoppedLongEnough, type StopAnchor } from './rideCore';
import { getLongStopS } from './rides';

const CHECK_MS = 5000;

export function useLongStop(active: boolean): { stopped: boolean; minutes: number; dismiss: () => void } {
  const longStopS = useQuery({ queryKey: ['long-stop-s'], staleTime: 10 * 60_000, queryFn: getLongStopS }).data ?? 300;
  const [stopped, setStopped] = useState(false);
  const [done, setDone] = useState(false); // una sola alerta por viaje

  useEffect(() => {
    if (!active || done) return;
    let anchor: StopAnchor | null = null;
    let sub: Location.LocationSubscription | undefined;
    let gone = false;
    const check = () => {
      if (stoppedLongEnough(anchor, Date.now(), longStopS)) {
        setDone(true);
        setStopped(true);
      }
    };
    (async () => {
      try {
        if (!(await Location.getForegroundPermissionsAsync()).granted) return;
        const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: CHECK_MS, distanceInterval: 0 }, ({ coords }) => {
          anchor = nextAnchor(anchor, { lat: coords.latitude, lng: coords.longitude }, Date.now());
          check();
        });
        if (gone) s.remove();
        else sub = s;
      } catch {
        /* sin GPS no hay alerta */
      }
    })();
    const id = setInterval(check, CHECK_MS); // iOS no emite sin movimiento: el reloj revisa igual
    return () => {
      gone = true;
      clearInterval(id);
      sub?.remove();
    };
  }, [active, done, longStopS]);

  return { stopped, minutes: Math.max(1, Math.round(longStopS / 60)), dismiss: () => setStopped(false) };
}
