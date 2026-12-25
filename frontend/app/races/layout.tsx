import type { Metadata } from "next";

// The section's page is a client component, which can't export metadata, so its
// tab title lives here (the root layout's template adds "· PitWall").
// A race's page names itself, and the root layout's template stops at this one.
export const metadata: Metadata = { title: { default: "Races", template: "%s · PitWall" } };

export default function RacesLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
