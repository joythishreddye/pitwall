import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { preconnect } from "react-dom";
import { SiteHeader } from "@/components/site-header";
import { Providers } from "@/components/providers";
import { SiteFooter } from "@/components/site-footer";
import { SkipLink } from "@/components/skip-link";
import { TabFocus } from "@/components/tab-focus";
import { apiOrigin } from "@/lib/api-client";
import "./globals.css";

// The fonts ship in app/fonts/ (Google Fonts' latin subsets, SIL OFL), so a
// build never downloads them: an offline build works, and a Google update can't move
// the screenshot baselines. Weights match what next/font/google declared.
// Inter, IBM Plex Sans and JetBrains Mono serve only the pages not rebuilt yet, so
// they aren't preloaded: a preload in the root layout goes out on every page, the homepage included, ahead of its
// scripts. Those pages still load them when they draw text in them, swapping from the fallback font.
const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-inter",
  preload: false,
});

// One variable file serves all four weights, as Google serves it. next/font needs
// literal options, so the four entries are written out.
const ibmPlexSans = localFont({
  src: [
    { path: "./fonts/ibm-plex-sans-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin.woff2", weight: "600", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-ibm-plex",
  preload: false,
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "100 800",
  style: "normal",
  variable: "--font-jetbrains",
  preload: false,
});

// The new look's two families: static files, one per weight and style, as Google serves them.
const barlow = localFont({
  src: [
    { path: "./fonts/barlow-400-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/barlow-500-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/barlow-500-italic-latin.woff2", weight: "500", style: "italic" },
    { path: "./fonts/barlow-600-latin.woff2", weight: "600", style: "normal" },
    { path: "./fonts/barlow-700-latin.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-barlow",
});

const barlowCondensed = localFont({
  src: [
    { path: "./fonts/barlow-condensed-500-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/barlow-condensed-600-latin.woff2", weight: "600", style: "normal" },
    { path: "./fonts/barlow-condensed-600-italic-latin.woff2", weight: "600", style: "italic" },
    { path: "./fonts/barlow-condensed-700-latin.woff2", weight: "700", style: "normal" },
    { path: "./fonts/barlow-condensed-700-italic-latin.woff2", weight: "700", style: "italic" },
    { path: "./fonts/barlow-condensed-800-latin.woff2", weight: "800", style: "normal" },
    { path: "./fonts/barlow-condensed-800-italic-latin.woff2", weight: "800", style: "italic" },
  ],
  variable: "--font-barlow-condensed",
});

// What the site does today: the predictions and live pages still read "Not yet active".
const DESCRIPTION =
  "Formula 1 results, standings and history, with an AI race engineer who answers your questions.";

// Section layouts (and /dashboard's page) name their tab ("Standings · PitWall"),
// and a page inside a section inherits its title (a driver's page reads "Drivers ·
// PitWall"), except a race's, which names the race. Only pages outside a titled
// section, like home, keep the default.
// A shared link shows a card: app/opengraph-image.png (1200x630, with its .alt.txt) on every
// page but a race's, which has its own (app/races/[id]), under the site's name. Next writes the image's address against the deployment's own
// (Vercel's production domain in production), so no metadataBase is set.
export const metadata: Metadata = {
  title: { default: "PitWall — AI Race Engineer", template: "%s · PitWall" },
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "PitWall",
    title: "PitWall — AI Race Engineer",
    description: DESCRIPTION,
  },
  twitter: { card: "summary_large_image" },
};

// The browser's own parts match the dark page: a phone's toolbar takes the ground colour (--color-pw-ground in
// globals.css), and scrollbars and form controls draw dark (Firefox and Windows drew light scrollbars)
export const viewport: Viewport = {
  themeColor: "#0A0B0F",
  colorScheme: "dark",
};

// The photo host of every driver headshot (backend/app/data/headshots)
const PHOTO_ORIGIN = "https://media.formula1.com";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Open the connections the homepage needs while its scripts load: the API (the briefing comes after hydration;
  // its fetches go without credentials, so the hint is anonymous too, or the browser couldn't reuse it) and the
  // photo host (plain images, no CORS)
  const api = apiOrigin();
  if (api) preconnect(api, { crossOrigin: "anonymous" });
  preconnect(PHOTO_ORIGIN);

  return (
    <html
      lang="en"
      className={`${inter.variable} ${ibmPlexSans.variable} ${jetbrainsMono.variable} ${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}
    >
      <body className="h-full bg-pw-ground text-f1-text">
        <SkipLink />
        <TabFocus />
        <Providers>
          {/* The new look's shell: the top bar over every page, no sidebar, breadcrumb or tab bar */}
          <div data-frame="" className="flex min-h-screen flex-col">
            <SiteHeader />
            {/* Inter for the pages not rebuilt yet; the homepage sets Barlow itself */}
            <main id="main" className="flex-1 font-sans">
              {children}
            </main>
            <SiteFooter />
          </div>
        </Providers>
      </body>
    </html>
  );
}
