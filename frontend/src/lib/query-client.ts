import { QueryClient } from "@tanstack/react-query";

export const STUDENTS_QUERY_KEY = ["students"] as const;
export const DOCUMENTS_QUERY_KEY = ["documents"] as const;
export const EMPLOYEES_QUERY_KEY = ["employees"] as const;
export const PAYMENTS_DASHBOARD_QUERY_KEY = ["payments-dashboard"] as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      staleTime: 60_000,
      gcTime: 10 * 60_000,
    },
  },
});
