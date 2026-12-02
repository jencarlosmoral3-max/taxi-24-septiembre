import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

// Contacto de confianza del pasajero: nombre y celular boliviano (8 digitos, sin +591).
export type TrustedContact = { name: string; phone: string };

type State = {
  contact: TrustedContact | null;
  setContact: (c: TrustedContact) => void;
  clear: () => void;
};

export const useTrustedContact = create<State>()(
  persist(
    (set) => ({ contact: null, setContact: (contact) => set({ contact }), clear: () => set({ contact: null }) }),
    { name: 'trusted-contact', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
