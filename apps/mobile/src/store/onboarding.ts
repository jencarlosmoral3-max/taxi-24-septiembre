import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { toursFrom, type TourId, type TourSeen } from '@/lib/tourCore';

// locationAsked: el usuario ya descarto la explicacion de ubicacion (por dispositivo, sobrevive al cierre de sesion).
type Onboarding = {
  seen: boolean;
  locationAsked: boolean;
  tours: TourSeen; // tours guiados ya vistos (por dispositivo)
  hydrated: boolean;
  markSeen: () => void;
  markLocationAsked: () => void;
  markTour: (id: TourId) => void;
  resetTours: () => void;
};

export const useOnboarding = create<Onboarding>()(
  persist(
    (set) => ({
      seen: false,
      locationAsked: false,
      tours: {},
      hydrated: false,
      markSeen: () => set({ seen: true }),
      markLocationAsked: () => set({ locationAsked: true }),
      markTour: (id) => set((s) => ({ tours: { ...s.tours, [id]: true } })),
      resetTours: () => set({ tours: {} }),
    }),
    {
      name: 'onboarding',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ seen: s.seen, locationAsked: s.locationAsked, tours: s.tours }),
      merge: (saved, current) => {
        const s = (saved ?? {}) as Partial<Onboarding>;
        return { ...current, ...s, tours: toursFrom(s.tours) };
      },
      onRehydrateStorage: () => () => useOnboarding.setState({ hydrated: true }),
    },
  ),
);
