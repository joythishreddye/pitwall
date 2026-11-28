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
            // A load is tried once even when the browser says it's offline. The default ("online") pauses a load
            // started offline with no error, so a season picked with no connection showed an empty list as if it
            // held nothing (Drivers read "NO DRIVERS MATCH FILTER"). Now it fails, the page shows its error and
            // Retry, and the load runs again on its own when the connection is back (refetchOnReconnect, on by
            // default here; "always" would turn it off). Retries, if a query ever allows them, still wait offline.
            networkMode: "offlineFirst",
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
