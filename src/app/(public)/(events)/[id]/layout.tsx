import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicSiteUrl } from "@/lib/public-site-url";
import { eventsService } from "@/server/modules/events/events.service";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;

  try {
    const detail = await eventsService.get(Number(id));
    const title = `${detail.title} | GCODE Events`;
    const description =
      (detail.description ?? "").trim().slice(0, 125) ||
      "Discover this event on GCODE Events.";
    const url = `${publicSiteUrl()}/${id}`;
    const image = {
      url: `${url}/og-image`,
      width: 1200,
      height: 630,
      type: "image/jpeg",
      alt: detail.title,
    };
    return {
      title,
      description,
      openGraph: {
        title,
        description,
        url,
        images: [image],
        siteName: "GCODE Events",
        locale: "en_IN",
        type: "website",
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [image.url],
      },
    };
  } catch {
    return {};
  }
}

// Event pages sit at the root (/<id>), so this segment also catches any
// unknown top-level path: only numeric ids are events.
export default async function EventDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  return children;
}
