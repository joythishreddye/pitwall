"use client";

import { useEffect } from "react";
import { BarePage } from "@/components/bare-page";
import { TryAgain } from "@/components/race/try-again";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    console.error("[PitWall error page]", error);
  }, [error]);

  return (
    <BarePage headline="This page broke down." line="Something went wrong. Try again, or go to another page.">
      <TryAgain busy={false} onClick={retry} />
    </BarePage>
  );
}
