import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/modules/events/events.service", () => ({
  eventsService: {
    get: async () => ({ title: "Talk", description: "About it" }),
  },
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.stubEnv("PUBLIC_BASE_URL", "https://uat.example/events");

const { generateMetadata } = await import("./layout");

describe("event link preview tags", () => {
  it("names full addresses that keep the base path", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ id: "801" }),
    });
    const image = "https://uat.example/events/801/og-image";
    expect(meta.openGraph).toMatchObject({
      url: "https://uat.example/events/801",
      images: [expect.objectContaining({ url: image })],
    });
    expect(meta.twitter).toMatchObject({ images: [image] });
  });
});
