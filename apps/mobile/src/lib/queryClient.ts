// Cliente único de TanStack Query: signOut lo vacía para que otra cuenta no vea datos de la anterior.
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient();
