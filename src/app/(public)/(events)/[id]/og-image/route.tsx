import { ImageResponse } from "next/og";
import sharp from "sharp";
import { eventsService } from "@/server/modules/events/events.service";

// GET /events/<id>/og-image: the link-preview card named in the page's og:image.
// A route, not Next's opengraph-image file: that one's URL lost the base path.
const size = { width: 1200, height: 630 };

// The card renders server-side: only an absolute URL (the OCI bucket) can
// be fetched; anything else (a legacy path) is skipped.
function coverSource(url: string | null): string | undefined {
  return url?.startsWith("http") ? url : undefined;
}

// Social crawlers crop to ~1.91:1, but organizer covers are arbitrary shapes
// (e.g. 2048x768). Render a fixed 1200x630 card and fit the cover inside it
// uncropped so the whole banner survives in WhatsApp/Facebook/LinkedIn.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let title = "GCODE Events";
  let cover: string | undefined;
  try {
    const detail = await eventsService.get(Number(id));
    title = detail.title;
    cover = coverSource(detail.coverImageUrl);
  } catch {
    // fall through to the text-only card
  }

  const png = new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #0b1220 0%, #1b2a4a 100%)",
          padding: 40,
        }}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt=""
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              borderRadius: 16,
            }}
          />
        ) : (
          <div
            style={{
              color: "#ffffff",
              fontSize: 72,
              fontWeight: 700,
              textAlign: "center",
              lineHeight: 1.15,
            }}
          >
            {title}
          </div>
        )}
      </div>
    ),
    { ...size },
  );

  // WhatsApp drops to a tiny thumbnail above ~300KB; a PNG of a photo-heavy
  // cover blows past that, so re-encode as JPEG.
  const jpeg = await sharp(Buffer.from(await png.arrayBuffer()))
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
