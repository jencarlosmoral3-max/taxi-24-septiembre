import { Alert, Linking } from 'react-native';

import { rideErrorCode, rideErrorMessage } from './rideCore';

// WhatsApp del sindicato: aún no está en la base. Sin la variable no se muestra el botón (no se manda a un número inventado).
export const UNION_WHATSAPP = process.env.EXPO_PUBLIC_UNION_WHATSAPP || null;

export function unionWhatsAppUrl(text?: string): string | null {
  const number = UNION_WHATSAPP?.replace(/\D/g, '');
  if (!number) return null;
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

// Alerta de error del conductor. Documentos vencidos: no hay otra oferta que elegir, se manda al sindicato.
export function alertDriverError(title: string, e: unknown) {
  if (rideErrorCode(e) !== 'documents_expired') return Alert.alert(title, rideErrorMessage(e));
  const url = unionWhatsAppUrl('Hola, mi SOAT o mi inspección vehicular venció y necesito actualizar mis documentos en Vyro.');
  const message = 'Tu SOAT o tu inspección vehicular venció. Escribe al sindicato para actualizar tus documentos.';
  const open = () => Linking.openURL(url!).catch(() => Alert.alert('No pudimos abrirlo', 'Inténtalo de nuevo.'));
  Alert.alert(title, message, url ? [{ text: 'OK', style: 'cancel' }, { text: 'Escribir al sindicato', onPress: open }] : [{ text: 'OK' }]);
}
