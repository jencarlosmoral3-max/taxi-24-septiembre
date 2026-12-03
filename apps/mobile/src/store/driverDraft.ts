import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

// Borrador del registro de conductor: sobrevive a que Android mate la app mientras esta la camara abierta.
// Solo guarda datos locales (uris de foto, no rutas del servidor). `uid` evita mezclar borradores entre cuentas.
export type DraftPhoto = { uri: string; mime?: string };
export type DriverDraft = {
  uid: string | null;
  step: number;
  form: Record<string, string> | null;
  dates: { soat: string | null; inspection: string | null }; // YYYY-MM-DD
  photos: Record<string, DraftPhoto>;
  capturing: string | null; // slot cuya camara/galeria esta abierta
  savedAt: number; // ms; el borrador caduca a los 7 dias
};
type Store = DriverDraft & { hydrated: boolean; save: (d: Partial<DriverDraft>) => void; clear: () => void };

const EMPTY: DriverDraft = { uid: null, step: 0, form: null, dates: { soat: null, inspection: null }, photos: {}, capturing: null, savedAt: 0 };

export const useDriverDraft = create<Store>()(
  persist(
    (set) => ({ ...EMPTY, hydrated: false, save: (d) => set({ ...d, savedAt: Date.now() }), clear: () => set(EMPTY) }),
    {
      name: 'driver-draft',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ uid, step, form, dates, photos, capturing, savedAt }) => ({ uid, step, form, dates, photos, capturing, savedAt }),
      onRehydrateStorage: () => () => useDriverDraft.setState({ hydrated: true }),
    },
  ),
);
