// Lógica pura del nombre local: solo cuenta si lo escribió la misma cuenta que está en sesión.
// Datos persistidos sin uid (versiones anteriores) no se pueden atribuir a nadie: se ignoran, nunca se escriben en un perfil.
export const localNameFor = (uid: string | undefined, nameUid: string | null | undefined, name: string): string => (uid && nameUid === uid ? name : '');
