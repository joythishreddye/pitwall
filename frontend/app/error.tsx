"use client";

import { useEffect } from "react";
import { BrokenPage } from "@/components/bare-page";
import { TryAgain } from "@/components/race/try-again";

// `retry` is Next's own (stable since 16.3): it fetches the page again, where `reset` only draws it again
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    console.error("[PitWall error page]", error);
  }, [error]);

  return (
    <BrokenPage headline="This page broke down." line="Something went wrong. Try again, or go to another page.">
      <TryAgain busy={false} onClick={retry} />
    </BrokenPage>
  );
}
