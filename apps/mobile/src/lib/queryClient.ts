// Cliente único de TanStack Query: signOut lo vacía para que otra cuenta no vea datos de la anterior.
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } }); // el default (3 reintentos x 15 s de tope) dejaba spinners de ~1 min
