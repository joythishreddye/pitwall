import type { Viewport } from "next";
import { MissingPage } from "@/components/bare-page";

// The browser's own bar on a phone, light as the page is
export const viewport: Viewport = { themeColor: "#E6E8E8" };

export default function NotFound() {
  return <MissingPage headline="There's no page here." line="The address may be mistyped, or the page has moved." />;
}
