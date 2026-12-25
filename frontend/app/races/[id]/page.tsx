import type { Metadata, ResolvingMetadata, Viewport } from "next";
import { RacePage } from "@/components/race";
import { api } from "@/lib/api-client";
import { raceCard } from "@/lib/race/card";
import { isRaceId } from "@/lib/race-id";
import { RaceDetailSchema } from "@/lib/schemas/races";

// Light top to bottom like the homepage, so a phone's browser bar takes the page's colour (--color-map-chalk)
export const viewport: Viewport = {
  themeColor: "#E6E8E8",
  colorScheme: "light",
};

type Props = { params: Promise<{ id: string }> };

/**
 * The tab, a search result and a shared link's card name the race and its winner. An answer is kept for an hour, and the
 * first visit after that still gets the old one, so a race kept without a result is asked for again once its day has
 * come. When the API can't answer, the page keeps the section's title and the site's card.
 */
export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const id = Number((await params).id);
  if (!isRaceId(id)) return {};
  try {
    const path = `/api/v1/races/${id}`;
    let race = RaceDetailSchema.parse(await api.get(path, { next: { revalidate: 3600 } }));
    if (!race.results.length && race.date && race.date <= new Date().toISOString().slice(0, 10)) {
      race = RaceDetailSchema.parse(await api.get(path, { cache: "no-store" }));
    }
    const { title, description } = raceCard(race);
    return {
      title,
      description,
      // A page's own card replaces the site's whole, its picture included
      openGraph: { type: "website", siteName: "PitWall", title, description, images: (await parent).openGraph?.images },
    };
  } catch {
    return {};
  }
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  return <RacePage raceId={Number(id)} />;
}
