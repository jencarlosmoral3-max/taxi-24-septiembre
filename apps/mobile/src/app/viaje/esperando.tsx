import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';

import { Button, CountdownBar, Dots, MapSheet, OfferCard, Rise, Text, Tour, type ViewRef } from '@/components';
import { useSession } from '@/lib/auth';
import { offerRemainingMs, reanchorOffer, type OfferAnchor } from '@/lib/driverCore';
import { hapticSoft } from '@/lib/haptics';
import { KIND_LABEL } from '@/lib/labels';
import { formatMoney } from '@/lib/money';
import { rideErrorMessage } from '@/lib/rideCore';
import { RideMap, useHardwareBack, useNow, useGoToCancel, useRideGuard, useTripPoints } from '@/lib/rideUi';
import { acceptOffer, raiseRideFare } from '@/lib/rides';
import { rideKey, useActiveRide, useOffers, useRefreshRide, type ActiveRide } from '@/lib/useRide';
import { theme } from '@/theme/theme';

export default function Esperando() {
  const { origin } = useTripPoints();
  const { ride } = useActiveRide();
  const refreshRide = useRefreshRide();
  const qc = useQueryClient();
  const uid = useSession()?.user.id;
  const ok = useRideGuard(['requested']);
  const offersQ = useOffers(ride?.id, ok);
  const now = useNow();
  const [rejected, setRejected] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null); // oferta abierta: se fija al mostrar la primera
  const [lockUntil, setLockUntil] = useState(0); // "Aceptar" bloqueado un instante si la abierta cambia sola
  const [lastRaiseAt, setLastRaiseAt] = useState(0);
  const focused = useIsFocused();
  const offersRef = useRef<ViewRef>(null);
  const raiseRef = useRef<ViewRef>(null);
  const cancelRef = useRef<ViewRef>(null);
  const goToCancel = useGoToCancel();
  useHardwareBack(goToCancel);
  // Vigencia inmune al reloj del telefono: duracion segun el servidor (expires_at - created_at) menos lo transcurrido localmente.
  // Al renovarse expires_at (subir tarifa) se reancla con la misma duracion.
  const [anchor, setAnchor] = useState<{ exp: number; at: number; ttl: number } | null>(null);
  if (ride && anchor?.exp !== ride.expiresAt) setAnchor({ exp: ride.expiresAt, at: now, ttl: anchor?.ttl ?? ride.expiresAt - ride.createdAt });

  const accept = useMutation({
    mutationFn: acceptOffer,
    onSuccess: () => void refreshRide(), // el guarda de ruta lleva a en-camino; las ofertas siguen inactivas mientras (accept.isSuccess)
    onError: (e) => {
      Alert.alert('No se pudo aceptar', rideErrorMessage(e));
      void offersQ.refetch();
      void refreshRide();
    },
  });
  // Atómico en el servidor: sube la tarifa, vence las ofertas y renueva el pedido sin cancelarlo.
  const raise = useMutation({
    mutationFn: (fareCents: number) => raiseRideFare(ride!.id, fareCents),
    onSuccess: (_, fareCents) => {
      qc.setQueryData<ActiveRide | null>(rideKey(uid), (r) => (r ? { ...r, fareCents } : r)); // un segundo toque sube desde la nueva tarifa, no la vieja
      setLastRaiseAt(Date.now());
    },
    onError: (e) => Alert.alert('No se pudo subir la tarifa', rideErrorMessage(e)),
    onSettled: () => {
      setRejected([]);
      void offersQ.refetch();
      void refreshRide();
    },
  });

  const offers = (offersQ.data ?? []).filter((o) => !rejected.includes(o.id));
  // La abierta no cambia sola: una oferta nueva (aunque sea mas barata) entra como fila compacta. Solo si desaparece se pasa a la primera.
  const open = offers.find((o) => o.id === selected) ?? offers[0];
  if (open && open.id !== selected) {
    setSelected(open.id);
    if (selected !== null) setLockUntil(now + 1500); // `now` va hasta 1 s atrasado: el bloqueo real es de 0,5 a 1,5 s
  }
  const openId = open?.id;
  // Vigencia con la que se vio la oferta abierta (100 % de su barra); se reancla solo si el servidor la renueva.
  const [seen, setSeen] = useState<Record<string, OfferAnchor>>({});
  const anchorNow = open ? reanchorOffer(seen[open.id], open.expiresAt, now) : undefined;
  if (open && anchorNow !== seen[open.id]) setSeen({ ...seen, [open.id]: anchorNow! });
  // Háptica suave cuando llega una oferta nueva (no en la primera lectura vacía).
  const offerCount = offers.length;
  const prevCount = useRef(0);
  useEffect(() => {
    if (offerCount > prevCount.current) hapticSoft();
    prevCount.current = offerCount;
  }, [offerCount]);
  const openText = open ? `Ahora se muestra la oferta de ${open.driverName}, ${formatMoney(open.priceCents)}` : null;
  const shownBefore = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (shownBefore.current && openId && openId !== shownBefore.current && openText) AccessibilityInfo.announceForAccessibility(openText);
    shownBefore.current = openId;
  }, [openId, openText]);

  if (!ok || !ride) return null;
  const kind = ride.kind;
  const offersDown = offersQ.isError;
  const empty = !offersDown && offers.length === 0 && now - Math.max(ride.createdAt, lastRaiseAt) > 15_000;
  const left = anchor ? Math.ceil(offerRemainingMs(0, anchor.ttl, anchor.at, now) / 1000) : null;
  // isError ya implica 2 fallos seguidos (retry: 1 por defecto): sin lectura no se afirma "sin ofertas"; sigue "Buscando…" y el aviso va aparte.
  const status = offers.length
    ? `${offers.length} ${offers.length === 1 ? 'oferta' : 'ofertas'} para tu ${KIND_LABEL[kind].toLowerCase()}`
    : empty
      ? 'Sin ofertas por ahora. Sube la tarifa o cancela.'
      : `Buscando ${kind === 'moto' ? 'motos' : 'taxis'} cercanos…`;

  const expiresIn = (o: (typeof offers)[number]) => Math.max(0, Math.ceil((o.expiresAt - now) / 1000));
  const busy = accept.isPending || accept.isSuccess;
  const locked = now < lockUntil;

  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const openLeft = open ? expiresIn(open) : 0;

  return (
    <View style={styles.root}>
      {/* Con ofertas la hoja llega al 75 % (MapSheet): el mapa reserva lo mismo. */}
      <RideMap origin={origin} kind={kind} pulse panel={offers.length ? 0.75 : 0.5} />
      <MapSheet
        footer={
          open ? (
            <>
              <CountdownBar remainingMs={Math.max(0, open.expiresAt - now)} totalMs={anchorNow?.totalMs ?? 0} resetKey={`${open.id}:${anchorNow?.gen}`} />
              <Button label={`Aceptar · ${formatMoney(open.priceCents)}`} accessibilityLabel={`Aceptar la oferta de ${open.driverName} por ${formatMoney(open.priceCents)}`} loading={accept.isPending && accept.variables === open.id} disabled={busy || locked} onPress={() => { hapticSoft(); accept.mutate(open.id); }} />
              <View style={styles.actions}>
                <Button label="Subir +1 Bs" variant="text" accessibilityLabel="Subir tarifa un boliviano" loading={raise.isPending} disabled={busy} onPress={() => raise.mutate(ride.fareCents + 100)} style={styles.side} />
                <Text variant="body14" muted style={styles.expires} accessibilityLabel={`La oferta expira en ${Math.floor(openLeft / 60)} minutos ${openLeft % 60} segundos`}>
                  Expira en {mmss(openLeft)}
                </Text>
                <Button label="Cancelar" variant="text" labelColor={theme.colors.danger} disabled={accept.isPending || raise.isPending} onPress={goToCancel} style={styles.side} />
              </View>
            </>
          ) : (
            <View style={styles.actions}>
              <View ref={cancelRef} collapsable={false} style={styles.flex}>
                <Button label="Cancelar" variant="secondary" disabled={accept.isPending || raise.isPending} onPress={goToCancel} />
              </View>
              <View ref={raiseRef} collapsable={false} style={styles.flex}>
                <Button label="Subir +1 Bs" accessibilityLabel="Subir tarifa un boliviano" loading={raise.isPending} disabled={busy} onPress={() => raise.mutate(ride.fareCents + 100)} />
              </View>
            </View>
          )
        }
      >
        <View ref={offersRef} collapsable={false} style={styles.top}>
          <View style={styles.head}>
            <Text variant="title20" accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.flex}>
              {status}
            </Text>
            <Text variant="body14" muted>
              Tu tarifa: {formatMoney(ride.fareCents)}
            </Text>
          </View>
          {offersDown ? (
            <>
              <Text variant="body14" muted>
                {rideErrorMessage(offersQ.error)}
              </Text>
              <Button label="Reintentar" variant="secondary" onPress={() => offersQ.refetch()} />
            </>
          ) : null}
          {!offers.length && (
            <View style={styles.search}>
              {!empty && <Dots />}
              {left !== null && (
                <Text variant="body14" muted accessibilityLabel={left > 0 ? `La búsqueda termina en ${Math.floor(left / 60)} minutos ${left % 60} segundos` : 'La búsqueda terminó'}>
                  {left > 0 ? `La búsqueda termina en ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : 'La búsqueda terminó'}
                </Text>
              )}
            </View>
          )}
        </View>
        {offers.map((o, i) => (
          <Rise key={o.id} index={i}>
            <OfferCard
              compact={o !== open}
              inlineAccept={false}
              onSelect={() => setSelected(o.id)}
              driverName={o.driverName}
              rating={o.rating}
              carModel={`${o.brand} ${o.model}`.trim()}
              carColor={o.color}
              plate={o.plate}
              unionNumber={o.unionNumber}
              priceCents={o.priceCents}
              expiresInS={expiresIn(o)}
              kind={o.kind}
              ownership={o.ownership}
              badges={o.badges}
              disabled={busy}
              onAccept={() => accept.mutate(o.id)}
              onReject={() => setRejected((r) => [...r, o.id])}
            />
          </Rise>
        ))}
      </MapSheet>

      {/* Solo sin ofertas (ya leídas): al llegar una se cierra y nunca tapa "Aceptar". */}
      <Tour
        id="waiting-offers"
        active={focused && offersQ.data?.length === 0}
        steps={[
          { target: offersRef, title: 'Aquí llegan las ofertas', text: 'Compara precio, calificación y vehículo antes de aceptar.' },
          { target: raiseRef, title: 'Subir +1 Bs', text: 'Si nadie responde, sube tu tarifa para animar a más conductores.' },
          { target: cancelRef, title: 'Cancelar', text: 'Si cambias de planes, cancela el pedido aquí.' },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  flex: { flex: 1 },
  top: { gap: theme.spacing.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: theme.spacing.sm },
  search: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  side: { paddingHorizontal: theme.spacing['2xs'], flexShrink: 1 },
  expires: { flex: 1, textAlign: 'center' },
});
