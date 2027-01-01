// Lógica pura del nombre local: solo cuenta si lo escribió la misma cuenta que está en sesión.
// Datos persistidos sin uid (versiones anteriores) no se pueden atribuir a nadie: se ignoran, nunca se escriben en un perfil.
// El registro cuenta como completo solo para la cuenta que lo hizo (datos viejos sin nameUid o de otra cuenta: se vuelve a pasar por /registro).
export const profileDoneFor = (uid: string | undefined, nameUid: string | null | undefined, done: boolean): boolean => done && !!uid && nameUid === uid;

export const localNameFor = (uid: string | undefined, nameUid: string | null | undefined, name: string): string => (uid && nameUid === uid ? name : '');

// Conductor: el sindicato verifica el nombre (con su CI) y el celular. Espejo de name_locked y phone_locked del servidor.
export const lockedFields = (driver: 'none' | 'pending' | 'approved' | 'rejected' | 'suspended') => ({
  name: driver === 'pending' || driver === 'approved' || driver === 'suspended',
  phone: driver === 'approved' || driver === 'suspended',
});

// Solo lo que cambió y no está bloqueado.
export function profileChanges(saved: { name: string; phone: string }, draft: { name: string; phone: string }, locked: { name: boolean; phone: boolean }): { name?: string; phone?: string } {
  const name = draft.name.trim();
  return {
    ...(!locked.name && name !== saved.name.trim() && { name }),
    ...(!locked.phone && draft.phone !== saved.phone && { phone: draft.phone }),
  };
}
