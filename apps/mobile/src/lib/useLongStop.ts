// Parada larga durante el viaje: si la posicion del telefono no se mueve > 30 m en app_config.long_stop_s, avisa y vuelve a vigilar cuando el pasajero responde "Estoy bien".
// Sin permiso de ubicacion no hay forma de saberlo: no avisa. shortcut: usa el GPS del pasajero (va en el vehiculo).
import { useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { nextAnchor, stoppedLongEnough, type StopAnchor } from './rideCore';
import { getLongStopS } from './rides';

const CHECK_MS = 5000;

export function useLongStop(active: boolean): { stopped: boolean; minutes: number; noPermission: boolean; dismiss: () => void; rearm: () => void } {
  const longStopS = useQuery({ queryKey: ['long-stop-s'], staleTime: 10 * 60_000, queryFn: getLongStopS }).data ?? 300;
  const [stopped, setStopped] = useState(false);
  const [done, setDone] = useState(false); // tras avisar, espera a rearm() ("Estoy bien") para volver a vigilar
  const [granted, setGranted] = useState<boolean | null>(null); // null = aun sin comprobar

  // El permiso se revisa al montar y cada vez que la app vuelve a primer plano (el usuario pudo activarlo en ajustes).
  useEffect(() => {
    const read = () => Location.getForegroundPermissionsAsync().then((p) => setGranted(p.granted), () => setGranted(false));
    read();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && read());
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!active || done || !granted) return;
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
  }, [active, done, granted, longStopS]);

  return { stopped, minutes: Math.max(1, Math.round(longStopS / 60)), noPermission: granted === false, dismiss: () => setStopped(false), rearm: () => setDone(false) };
}
