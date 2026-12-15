import * as Haptics from 'expo-haptics';

// Toque suave al confirmar; sin soporte (emulador, iOS en ahorro) no pasa nada.
export function hapticSoft() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft).catch(() => {});
}

// Aviso (llegó el conductor, entró un pedido): más marcado que el toque suave.
export function hapticWarn() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}
