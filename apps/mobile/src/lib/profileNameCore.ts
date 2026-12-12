// Lógica pura del nombre local: solo cuenta si lo escribió la misma cuenta que está en sesión.
// Datos persistidos sin uid (versiones anteriores) no se pueden atribuir a nadie: se ignoran, nunca se escriben en un perfil.
// El registro cuenta como completo solo para la cuenta que lo hizo (datos viejos sin nameUid o de otra cuenta: se vuelve a pasar por /registro).
export const profileDoneFor = (uid: string | undefined, nameUid: string | null | undefined, done: boolean): boolean => done && !!uid && nameUid === uid;

export const localNameFor = (uid: string | undefined, nameUid: string | null | undefined, name: string): string => (uid && nameUid === uid ? name : '');
