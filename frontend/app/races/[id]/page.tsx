import type { Viewport } from "next";
import { RacePage } from "@/components/race";

// Light top to bottom like the homepage, so a phone's browser bar takes the page's colour (--color-map-chalk)
export const viewport: Viewport = {
  themeColor: "#E6E8E8",
  colorScheme: "light",
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RacePage raceId={Number(id)} />;
}
