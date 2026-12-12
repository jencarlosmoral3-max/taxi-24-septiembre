import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

// El nombre del registro vive en el dispositivo solo hasta que se guarda en profiles.full_name (registro.tsx / ProfileNameSync).
// nameUid ata el nombre a la cuenta que lo escribió: si la sesión cae sin signOut(), otra cuenta no lo hereda (ver profileNameCore).
type ProfileSetup = { done: boolean; name: string; nameUid: string | null; hydrated: boolean; finish: (name: string | undefined, uid: string) => void; reset: () => void };

export const useProfileSetup = create<ProfileSetup>()(
  persist(
    (set) => ({
      done: false,
      name: '',
      nameUid: null,
      hydrated: false,
      finish: (name = '', uid) => set({ done: true, name, nameUid: uid }),
      reset: () => set({ done: false, name: '', nameUid: null }),
    }),
    {
      name: 'profile-setup',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ done: s.done, name: s.name, nameUid: s.nameUid }),
      onRehydrateStorage: () => () => useProfileSetup.setState({ hydrated: true }),
    },
  ),
);
