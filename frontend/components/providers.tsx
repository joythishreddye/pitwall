"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import { useState, type ReactNode } from "react";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            refetchOnWindowFocus: false,
            retry: false,
            // Every load is tried, even when the browser says it's offline. The default ("online") pauses a load
            // started offline with no error, so a season picked with no connection showed an empty list as if it
            // held nothing (Drivers read "NO DRIVERS MATCH FILTER"). Now it fails and the page shows its error and
            // Retry.
            networkMode: "always",
            // ...and the load runs again on its own when the connection is back. TanStack turns this off by default
            // under networkMode "always" (defaultQueryOptions), so it's set here, as it was before by default.
            refetchOnReconnect: true,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <LazyMotion features={domAnimation}>
        {children}
      </LazyMotion>
    </QueryClientProvider>
  );
}
