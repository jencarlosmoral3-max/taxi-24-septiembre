// Contacto de confianza del pasajero: vive en el backend (private.trusted_contacts). La consulta es la cache local.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useSession } from './auth';
import { clearTrustedContact, getTrustedContact, setTrustedContact, type TrustedContact } from './rides';

export type { TrustedContact };

export function useTrustedContact() {
  const session = useSession();
  const uid = session?.user.id;
  const qc = useQueryClient();
  const key = ['trusted-contact', uid];
  const query = useQuery({ queryKey: key, enabled: !!uid, staleTime: 5 * 60_000, queryFn: getTrustedContact });
  const save = useMutation({ mutationFn: setTrustedContact, onSuccess: (_d, c) => qc.setQueryData(key, c) });
  const clear = useMutation({ mutationFn: clearTrustedContact, onSuccess: () => qc.setQueryData(key, null) });
  return { contact: query.data ?? null, loading: query.isPending && !!uid, error: query.isError && !query.data, refetch: query.refetch, fetching: query.isFetching, save, clear };
}
