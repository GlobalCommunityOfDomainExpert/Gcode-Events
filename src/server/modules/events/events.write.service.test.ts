import { beforeEach, describe, expect, it, vi } from "vitest";
import { eventDetailDataSchema, type EventDetailData } from "@/lib/zod/event";
import type { SessionUser } from "@/server/auth/session";
import type { EventQuestion } from "@/server/modules/questions/questions.schemas";

// One fake repository of each kind, shared by every "transaction".
const events = vi.hoisted(
  () => ({}) as Record<string, ReturnType<typeof vi.fn>>,
);
const questions = vi.hoisted(
  () => ({}) as Record<string, ReturnType<typeof vi.fn>>,
);
const savedQuestions = vi.hoisted(() => ({ value: [] as unknown[] }));
const storage = vi.hoisted(() => ({
  uploadEventImage: vi.fn(),
  deleteEventImage: vi.fn(),
}));

// Fake bucket: URLs look like https://os/b/events/o/<id>%2F<kind>.<ext>?v=1
const BUCKET = "https://os/b/events/o/";
vi.mock("@/infrastructure/storage/oci-object-storage", () => ({
  uploadEventImage: storage.uploadEventImage,
  deleteEventImage: storage.deleteEventImage,
  eventImageExtension: (url: string | null, id: number, kind: string) => {
    if (!url?.startsWith(BUCKET)) return null;
    const name = decodeURIComponent(url.slice(BUCKET.length).split("?")[0]);
    const m = name.match(/^(\d+)\/(cover|card)\.(\w+)$/);
    return m && Number(m[1]) === id && m[2] === kind ? m[3] : null;
  },
}));

vi.mock("@/server/db/transaction", () => ({
  transaction: async (work: (tx: unknown) => unknown) => work({}),
  within: () => () => Promise.resolve({}),
}));
vi.mock("./events.repository", () => ({
  createEventsRepository: () => events,
}));
vi.mock("@/server/modules/questions/questions.repository", () => ({
  createQuestionsRepository: () => questions,
}));
// The service functions take the repository first; record the rest on the
// fake repository so the assertions read the same as before.
vi.mock("@/server/modules/questions/questions.service", () => {
  const forward =
    (name: string) =>
    (_repo: unknown, ...args: unknown[]) =>
      (questions[name] as unknown as (...a: unknown[]) => unknown)(...args);
  return {
    listQuestions: async () => savedQuestions.value,
    replaceQuestions: forward("replace"),
    setAdvancedEnabled: forward("setAdvancedEnabled"),
    saveAdvancedConfiguration: forward("saveAdvancedConfiguration"),
  };
});

const { eventsWriteService } = await import("./events.write.service");

const admin: SessionUser = {
  userId: "9".repeat(33),
  role: "ADMIN",
  fullName: "Ada",
  email: "ada@x.com",
};

const draft = (over: Partial<EventDetailData> = {}): EventDetailData =>
  eventDetailDataSchema.parse({ type: 1, title: "Hack", mode: 2, ...over });

function resetFakes() {
  for (const n of [
    "create",
    "update",
    "delete",
    "exists",
    "getById",
    "replaceSocialLinks",
    "replaceMedia",
    "replaceTimeline",
    "replaceFaqs",
    "categoryIds",
    "assignCategory",
    "removeCategory",
    "faqCount",
    "partnerCount",
    "replacePartners",
    "setCardImageUrl",
    "setCoverImageUrl",
    "imageUrls",
  ])
    events[n] = vi.fn(async () => null);
  events.create.mockResolvedValue(42);
  events.exists.mockResolvedValue(true);
  events.categoryIds.mockResolvedValue([]);
  events.faqCount.mockResolvedValue(0);
  events.partnerCount.mockResolvedValue(0);
  events.getById.mockResolvedValue({ stages_json: null, card_image_url: null });
  events.imageUrls.mockResolvedValue({
    cover_image_url: null,
    card_image_url: null,
  });
  storage.uploadEventImage.mockReset();
  storage.uploadEventImage.mockImplementation(
    async (id: number, kind: string, ext: string) =>
      `${BUCKET}${id}%2F${kind}.${ext}?v=1`,
  );
  storage.deleteEventImage.mockReset();
  storage.deleteEventImage.mockResolvedValue(undefined);
  for (const n of [
    "replace",
    "advancedEnabled",
    "setAdvancedEnabled",
    "saveAdvancedConfiguration",
  ])
    questions[n] = vi.fn(async () => null);
  questions.advancedEnabled.mockResolvedValue(false);
  savedQuestions.value = [];
}

// The items a child collection was last replaced with, or undefined.
const CHILD: Record<string, string> = {
  social_links: "replaceSocialLinks",
  media: "replaceMedia",
  timeline: "replaceTimeline",
  faqs: "replaceFaqs",
};
const childItems = (kind: string) => events[CHILD[kind]].mock.calls[0]?.[1];

beforeEach(resetFakes);

describe("create", () => {
  it("writes the row with the session user as creator and organizer", async () => {
    const result = await eventsWriteService.create(
      { draft: draft(), statusId: 3 },
      admin,
    );
    expect(result).toEqual({ id: 42 });
    const [columns, extra] = events.create.mock.calls[0];
    expect(columns).toMatchObject({
      title: "Hack",
      event_type_id: 1,
      status_id: 3,
    });
    expect(extra).toEqual({
      createdBy: "ada@x.com",
      organizerId: admin.userId,
    });
  });

  it("refuses a draft without an event type", async () => {
    await expect(
      eventsWriteService.create({ draft: draft({ type: null }) }, admin),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(events.create).not.toHaveBeenCalled();
  });

  it("replaces every child list, dropping blank entries", async () => {
    await eventsWriteService.create(
      {
        draft: draft({
          socialLinks: [
            { platform: "x", url: "https://x.com/a" },
            { platform: "x", url: "  " },
          ],
          mediaUrls: ["https://a/1.png", ""],
          categoryIds: [1, 2],
        }),
      },
      admin,
    );
    expect(childItems("social_links")).toEqual([
      { platform: "x", url: "https://x.com/a" },
    ]);
    expect(childItems("media")).toEqual([
      { url: "https://a/1.png", sortOrder: 0 },
    ]);
    expect(childItems("timeline")).toBeDefined();
    expect(questions.replace).toHaveBeenCalled(); // always on create
    expect(events.assignCategory.mock.calls).toEqual([
      [42, 1],
      [42, 2],
    ]);
    // No FAQs now and none before → nothing to write or clear.
    expect(childItems("faqs")).toBeUndefined();
  });

  it("writes stages for any event mode, with a multi-date day's end date", async () => {
    await eventsWriteService.create({ draft: draft() }, admin);
    expect(events.create.mock.calls[0][0]).not.toHaveProperty("stages_json");

    resetFakes();
    const stages = [
      {
        label: "Day 1",
        date: "2026-12-01",
        endDate: "2026-12-03",
        mode: "ONLINE",
      },
      // Same day or earlier is one day, not a range.
      {
        label: "Day 2",
        date: "2026-12-05",
        endDate: "2026-12-05",
        mode: "ONLINE",
      },
    ];
    await eventsWriteService.create(
      { draft: draft({ stages: stages as never }) },
      admin,
    );
    const saved = JSON.parse(events.create.mock.calls[0][0].stages_json);
    expect(saved.map((s: { end_date: string }) => s.end_date)).toEqual([
      "2026-12-03",
      "",
    ]);
  });

  it("saves partners in order, dropping nameless rows and local logo previews", async () => {
    await eventsWriteService.create(
      {
        draft: draft({
          partners: [
            {
              name: " Kay Koy ",
              role: "",
              logoUrl: "blob:x",
              url: "",
              about: "",
            },
            { name: "  ", role: "Venue", logoUrl: "", url: "", about: "" },
            {
              name: "GCODE",
              role: "Powered by",
              logoUrl: "https://cdn/logo.png",
              url: "https://gcode.in",
              about: "Hosts",
            },
          ],
        }),
      },
      admin,
    );
    expect(events.replacePartners).toHaveBeenCalledWith(42, [
      {
        name: "Kay Koy",
        role: "In association with",
        logoUrl: null,
        url: null,
        about: null,
      },
      {
        name: "GCODE",
        role: "Powered by",
        logoUrl: "https://cdn/logo.png",
        url: "https://gcode.in",
        about: "Hosts",
      },
    ]);
  });

  it("leaves partners and the card image alone when there's nothing to do", async () => {
    await eventsWriteService.create({ draft: draft() }, admin);
    expect(events.replacePartners).not.toHaveBeenCalled();
    expect(events.setCardImageUrl).not.toHaveBeenCalled();
  });

  it("stores a linked card image but never a local preview", async () => {
    await eventsWriteService.create(
      { draft: draft({ cardImageUrl: "blob:preview" }) },
      admin,
    );
    expect(events.setCardImageUrl).not.toHaveBeenCalled();

    resetFakes();
    await eventsWriteService.create(
      { draft: draft({ cardImageUrl: "https://cdn/card.jpg" }) },
      admin,
    );
    expect(events.setCardImageUrl).toHaveBeenCalledWith(
      42,
      "https://cdn/card.jpg",
    );
  });
});

describe("update", () => {
  const savedQuestion: EventQuestion = {
    id: 7,
    prompt: "T-shirt size?",
    type: "RADIO",
    required: true,
    appliesTo: "PARTICIPANT",
    sortOrder: 0,
    options: [
      { id: 70, label: "S", sortOrder: 0 },
      { id: 71, label: "M", sortOrder: 1 },
    ],
  };
  const sameQuestionInDraft = {
    id: 7,
    prompt: "T-shirt size?",
    type: "RADIO",
    required: true,
    appliesTo: "PARTICIPANT",
    options: [
      { id: 70, label: "S" },
      { id: 71, label: "M" },
    ],
  };

  it("404s for an unknown event without writing", async () => {
    events.getById.mockResolvedValue(null);
    await expect(
      eventsWriteService.update(5, { draft: draft() }, admin),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(events.update).not.toHaveBeenCalled();
  });

  it("leaves unchanged questions alone so submitted answers survive", async () => {
    savedQuestions.value = [savedQuestion];
    await eventsWriteService.update(
      5,
      { draft: draft({ questions: [sameQuestionInDraft] as never }) },
      admin,
    );
    expect(questions.replace).not.toHaveBeenCalled();
    expect(events.update.mock.calls[0][2]).toBe("ada@x.com");
  });

  it("replaces the questions when they changed", async () => {
    savedQuestions.value = [savedQuestion];
    const edited = { ...sameQuestionInDraft, prompt: "Hoodie size?" };
    await eventsWriteService.update(
      5,
      { draft: draft({ questions: [edited] as never }) },
      admin,
    );
    expect(questions.replace.mock.calls[0][1][0].prompt).toBe("Hoodie size?");
  });

  it("diffs categories against the database", async () => {
    events.categoryIds.mockResolvedValue([1, 2]);
    await eventsWriteService.update(
      5,
      { draft: draft({ categoryIds: [2, 3] }) },
      admin,
    );
    expect(events.assignCategory.mock.calls).toEqual([[5, 3]]);
    expect(events.removeCategory.mock.calls).toEqual([[5, 1]]);
  });

  it("clears FAQs that were removed", async () => {
    events.faqCount.mockResolvedValue(2);
    await eventsWriteService.update(5, { draft: draft({ faqs: [] }) }, admin);
    expect(childItems("faqs")).toEqual([]);
  });

  it("clears saved stages with the '[]' marker", async () => {
    events.getById.mockResolvedValue({ stages_json: '[{"label":"Day 1"}]' });
    await eventsWriteService.update(5, { draft: draft({ stages: [] }) }, admin);
    expect(events.update.mock.calls[0][1].stages_json).toBe("[]");
  });

  it("clears partners that were removed", async () => {
    events.partnerCount.mockResolvedValue(2);
    await eventsWriteService.update(
      5,
      { draft: draft({ partners: [] }) },
      admin,
    );
    expect(events.replacePartners).toHaveBeenCalledWith(5, []);
  });

  it("keeps an uploaded card image and clears one that was removed", async () => {
    events.getById.mockResolvedValue({
      stages_json: null,
      card_image_url: `${BUCKET}5%2Fcard.jpg?v=1`,
    });
    await eventsWriteService.update(
      5,
      { draft: draft({ cardImageUrl: `${BUCKET}5%2Fcard.jpg?v=1` }) },
      admin,
    );
    expect(events.setCardImageUrl).not.toHaveBeenCalled();

    await eventsWriteService.update(
      5,
      { draft: draft({ cardImageUrl: "" }) },
      admin,
    );
    expect(events.setCardImageUrl).toHaveBeenCalledWith(5, null);
  });

  it("attaches follow-up choices to the freshly recreated option ids", async () => {
    savedQuestions.value = [
      {
        ...savedQuestion,
        id: 900,
        type: "CHECKBOX",
        options: [{ id: 901, label: "Yes", sortOrder: 0 }],
      },
    ];
    const checkbox = {
      id: 7,
      prompt: "Bringing a laptop?",
      type: "CHECKBOX",
      options: [
        {
          id: 70,
          label: "Yes",
          advancedEnabled: true,
          advancedOptions: [{ id: 55, label: "Mac", advancedOptions: [] }],
        },
      ],
    };
    await eventsWriteService.update(
      5,
      {
        draft: draft({
          advancedAdditionalQuestionsEnabled: true,
          questions: [checkbox] as never,
        }),
      },
      admin,
    );
    expect(questions.setAdvancedEnabled).toHaveBeenCalledWith(5, true);
    const [config] = questions.saveAdvancedConfiguration.mock.calls[0][1];
    expect(config).toMatchObject({
      questionId: 900,
      sourceOptionId: 901,
      enabled: true,
    });
    // Questions were recreated, so the old follow-up id is dropped.
    expect(config.options[0]).toMatchObject({ id: null, label: "Mac" });
  });
});

describe("patch / cover", () => {
  it("maps settings onto columns, leaving the rest untouched", async () => {
    await eventsWriteService.patch(
      5,
      { participantRegistrationEnabled: false, ratingMode: "CASUAL" },
      admin,
    );
    const [, columns] = events.update.mock.calls[0];
    expect(columns).toMatchObject({
      participant_registration_enabled: 0,
      rating_mode: "CASUAL",
    });
    expect(columns.status_id).toBeUndefined();
    expect(columns.attendee_registration_enabled).toBeUndefined();
  });

  it("404s patch for unknown events", async () => {
    events.exists.mockResolvedValue(false);
    await expect(
      eventsWriteService.patch(5, { statusId: 7 }, admin),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("uploads a cover to <id>/cover.<ext> and stores only its URL", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await eventsWriteService.uploadCover(5, png);
    expect(storage.uploadEventImage).toHaveBeenCalledWith(
      5,
      "cover",
      "png",
      png,
      "image/png",
    );
    expect(events.setCoverImageUrl).toHaveBeenCalledWith(
      5,
      `${BUCKET}5%2Fcover.png?v=1`,
    );
    expect(storage.deleteEventImage).not.toHaveBeenCalled();
  });

  it("removes the old object only when the image type changed", async () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    events.imageUrls.mockResolvedValue({
      cover_image_url: `${BUCKET}5%2Fcover.png?v=1`,
      card_image_url: `${BUCKET}5%2Fcard.jpg?v=1`,
    });
    await eventsWriteService.uploadCover(5, jpg);
    expect(storage.deleteEventImage).toHaveBeenCalledWith(5, "cover", "png");

    storage.deleteEventImage.mockClear();
    await eventsWriteService.uploadCard(5, jpg);
    expect(events.setCardImageUrl).toHaveBeenCalledWith(
      5,
      `${BUCKET}5%2Fcard.jpg?v=1`,
    );
    expect(storage.deleteEventImage).not.toHaveBeenCalled();
  });

  it("never deletes an image outside the event's own objects", async () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    for (const url of [
      "https://cdn.example/cover.png",
      "/events/5/cover-image-file",
      `${BUCKET}6%2Fcover.png?v=1`,
    ]) {
      events.imageUrls.mockResolvedValue({
        cover_image_url: url,
        card_image_url: null,
      });
      await eventsWriteService.uploadCover(5, jpg);
    }
    expect(storage.deleteEventImage).not.toHaveBeenCalled();
  });

  it("rejects non-images, empty and oversized files, and unknown events", async () => {
    for (const bytes of [
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      Buffer.alloc(0),
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(4 * 1024 * 1024)]),
    ]) {
      await expect(
        eventsWriteService.uploadCover(5, bytes),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    events.imageUrls.mockResolvedValue(null);
    await expect(
      eventsWriteService.uploadCover(5, Buffer.from([0xff, 0xd8, 0xff])),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(storage.uploadEventImage).not.toHaveBeenCalled();
  });
});
