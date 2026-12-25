import type { Metadata, ResolvingMetadata, Viewport } from "next";
import { RacePage } from "@/components/race";
import { raceCard } from "@/lib/race/card";
import { loadRace } from "@/lib/race/load";

// Light top to bottom like the homepage, so a phone's browser bar takes the page's colour (--color-map-chalk)
export const viewport: Viewport = {
  themeColor: "#E6E8E8",
  colorScheme: "light",
};

type Props = { params: Promise<{ id: string }> };

/**
 * The tab, a search result and a shared link's card name the race and its winner. When the API can't answer, the page
 * keeps the section's title and the site's card.
 */
export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const { id } = await params;
  try {
    const race = await loadRace(id);
    if (!race) return {};
    const { title, description, picture } = raceCard(race);
    const images = picture ? [{ ...picture, url: `/races/${Number(id)}/card` }] : (await parent).openGraph?.images;
    // A page's own card replaces the site's whole, its picture included
    return { title, description, openGraph: { type: "website", siteName: "PitWall", title, description, images } };
  } catch {
    return {};
  }
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  return <RacePage raceId={Number(id)} />;
}
