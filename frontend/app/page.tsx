import type { Viewport } from "next";
import { HomePage } from "@/components/home-map";

// The homepage is light top to bottom (DESIGN.md, The homepage), so a phone's browser bar takes the light top
// bar's colour (--color-map-chalk) instead of the site's dark one
export const viewport: Viewport = {
  themeColor: "#E6E8E8",
  colorScheme: "light",
};

export default function Page() {
  return <HomePage />;
}
