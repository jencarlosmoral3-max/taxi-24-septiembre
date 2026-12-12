import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { PaymentMethod, PendingPayments } from '@/lib/qrCore';

// Cobros que el conductor declaró y el servidor aún no confirmó (sin red). Solo guarda id de viaje, forma de cobro y hora.
type Store = { items: PendingPayments; set: (items: PendingPayments) => void; add: (rideId: string, method: PaymentMethod) => void; wipe: () => void };

export const usePendingPayments = create<Store>()(
  persist(
    (set) => ({
      items: {},
      set: (items) => set({ items }),
      add: (rideId, method) => set((s) => ({ items: { ...s.items, [rideId]: { method, at: Date.now() } } })),
      wipe: () => set({ items: {} }),
    }),
    { name: 'pending-payments', storage: createJSONStorage(() => AsyncStorage), partialize: ({ items }) => ({ items }) },
  ),
);
