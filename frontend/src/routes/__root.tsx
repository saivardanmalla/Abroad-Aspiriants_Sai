import { useEffect } from "react";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { fetchBackendStudents } from "@/lib/backend-sync";
import { STUDENTS_QUERY_KEY, queryClient } from "@/lib/query-client";
import { useAppStore } from "@/lib/store";
import { useAuth } from "@/lib/auth-rbac";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { StoreHydration, ThemeSync } from "@/components/theme-sync";
import { Toaster } from "sonner";
import { AppErrorComponent } from "@/lib/error-component";
import appCss from "../styles.css?url";
import faviconUrl from "../../public/brand/logo-mark.svg?url";

const APP_NAME = "Abroad Aspirants";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      { name: "theme-color", content: "#FFFFFF" },
      {
        name: "description",
        content:
          "Abroad Aspirants — student operations, applications, and payments in one workspace.",
      },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: faviconUrl },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  component: RootComponent,
  errorComponent: AppErrorComponent,
  notFoundComponent: NotFound,
});

function BackendStudentSync() {
  const { isAuthenticated, user } = useAuth();
  const reconcileBackendStudents = useAppStore((s) => s.reconcileBackendStudents);
  const { data } = useQuery({
    queryKey: [...STUDENTS_QUERY_KEY, user?.id ?? "anon"],
    queryFn: fetchBackendStudents,
    enabled: isAuthenticated,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => {
    if (isAuthenticated && data) {
      reconcileBackendStudents(data);
    }
  }, [isAuthenticated, data, reconcileBackendStudents]);

  return null;
}

function RootComponent() {
  return (
    <html lang="en" className="antialiased" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <PreviewHostBridge />
          <StoreHydration />
          <ThemeSync />
          <AuthProvider>
            <BackendStudentSync />
            <Outlet />
          </AuthProvider>
        </QueryClientProvider>
        <Toaster position="bottom-right" closeButton richColors />
        <Scripts />
      </body>
    </html>
  );
}

function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">This route doesn't exist in Abroad Aspirants.</p>
      <a href="/" className="mt-3 text-sm font-medium text-primary">
        Back to workspace
      </a>
    </main>
  );
}
