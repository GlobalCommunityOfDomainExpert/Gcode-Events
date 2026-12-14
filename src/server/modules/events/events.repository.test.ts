import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Queryable } from "@/infrastructure/database";

const { createEventsRepository } = await import("./events.repository");

// Records every statement; call() hands back an id for RETURNING … INTO.
let calls: { sql: string; binds: Record<string, unknown> }[];
const db = {
  query: vi.fn(async () => ({ rows: [], rowsAffected: 0 })),
  queryOne: vi.fn(async () => null),
  execute: vi.fn(async (sql: string, binds: Record<string, unknown>) => {
    calls.push({ sql, binds });
    return 1;
  }),
  call: vi.fn(async (sql: string, binds: Record<string, unknown>) => {
    calls.push({ sql, binds });
    return { id: 42 };
  }),
} as unknown as Queryable;
const repo = createEventsRepository(async () => db);
const squash = (sql: string) => sql.replace(/\s+/g, " ");

beforeEach(() => {
  calls = [];
});

describe("create", () => {
  it("fills the package's defaults and a DRAFT status", async () => {
    await expect(
      repo.create(
        { title: "Hack", event_type_id: 1, mode_of_event_id: 2, summary: "" },
        { createdBy: "ada@x.com", organizerId: "9".repeat(38) },
      ),
    ).resolves.toBe(42);
    const { sql, binds } = calls[0];
    expect(squash(sql)).toContain(
      "(SELECT id FROM event_status WHERE status_code = 'DRAFT'), CURRENT_TIMESTAMP)",
    );
    expect(sql).toContain(":organizer_id, (SELECT id FROM event_status");
    expect(binds).toMatchObject({
      title: "Hack",
      ticket_price: 0,
      attendee_registration_enabled: 1,
      participant_registration_enabled: 0,
      age_category_requirement: "OPTIONAL",
      audio_recording_applies_to: "PARTICIPANT",
      created_by: "ada@x.com",
      organizer_id: "9".repeat(38),
    });
    // '' is NULL to Oracle: not given.
    expect(binds).not.toHaveProperty("summary");
  });

  it("keeps a given status and binds dates as instants", async () => {
    await repo.create(
      {
        title: "Hack",
        event_type_id: 1,
        mode_of_event_id: 2,
        status_id: 3,
        ticket_price: 499,
        start_date: "2026-12-01T10:00:00+05:30",
      },
      { createdBy: "a", organizerId: "1" },
    );
    const { sql, binds } = calls[0];
    expect(sql).not.toContain("status_code = 'DRAFT'");
    expect(binds.status_id).toBe(3);
    expect(binds.ticket_price).toBe(499);
    expect(binds.start_date).toEqual(new Date("2026-12-01T04:30:00Z"));
  });
});

describe("update", () => {
  it("writes only the given columns, and always the editor", async () => {
    await repo.update(5, { title: "New", summary: "", city: null as never }, "ada");
    const { sql, binds } = calls[0];
    expect(squash(sql)).toBe(
      "UPDATE events SET title = :title, updated_by = :updated_by, updated_on = CURRENT_TIMESTAMP WHERE id = :eventId",
    );
    expect(binds).toEqual({ title: "New", updated_by: "ada", eventId: 5 });
  });

  it('clears stages with "[]" and stores anything else', async () => {
    await repo.update(5, { stages_json: " [] " }, "ada");
    expect(calls[0].sql).toContain("stages_json = NULL");
    await repo.update(5, { stages_json: '[{"name":"Day 1"}]' }, "ada");
    expect(calls[1].sql).toContain("stages_json = :stages_json");
    expect(calls[1].binds.stages_json).toBe('[{"name":"Day 1"}]');
  });

  it("ignores columns outside the allow-list", async () => {
    await repo.update(5, { title: "x", ["id; DROP TABLE events" as never]: 1 }, "ada");
    expect(calls[0].sql).not.toContain("DROP");
  });
});

describe("child collections", () => {
  it("replaces the timeline, keeping each time's offset", async () => {
    await repo.replaceTimeline(5, [
      {
        title: "Doors",
        description: null,
        startTime: "2026-12-01T10:00:00+05:30",
        endTime: null,
        location: null,
        dayLabel: null,
        sortOrder: 0,
      },
    ]);
    expect(calls[0].sql).toBe("DELETE FROM event_timeline WHERE event_id = :eventId");
    expect(calls[1].sql).toContain("TO_TIMESTAMP_TZ(:startTime");
    expect(calls[1].binds).toMatchObject({ eventId: 5, title: "Doors" });
  });

  it("an empty list only deletes", async () => {
    await repo.replaceFaqs(5, []);
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toContain("DELETE FROM gcode_event_faqs");
  });
});
