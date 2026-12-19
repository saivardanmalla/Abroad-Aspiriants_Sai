import { QueryClient } from "@tanstack/react-query";

export const STUDENTS_QUERY_KEY = ["students"] as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      staleTime: 0,
    },
  },
});
