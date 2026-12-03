import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { publicSiteUrl } from "@/lib/public-site-url";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

// Full URLs: crawlers need them, and Next's own joining loses the base path.
const site = publicSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(new URL(site).origin),
  title: "GCODE Events – Community Tech Events Platform",
  description:
    "Discover hackathons, ideathons, AMAs, and webinars hosted by the GCODE developer community. Explore, register, and connect.",
  openGraph: {
    title: "GCODE Events – Community Tech Events Platform",
    description:
      "Discover hackathons, ideathons, AMAs, and webinars hosted by the GCODE developer community.",
    url: site,
    siteName: "GCODE Events",
    images: [{ url: `${site}/banner-hero.png`, width: 1735, height: 566 }],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "GCODE Events – Community Tech Events Platform",
    description:
      "Discover hackathons, ideathons, AMAs, and webinars hosted by the GCODE developer community.",
    images: [`${site}/banner-hero.png`],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
