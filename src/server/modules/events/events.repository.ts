import { COMPLIMENTARY_P } from "@/server/modules/participants/participants.repository";
import "server-only";
import type { BindParams } from "@/infrastructure/database";
import { TZ_STAMP } from "@/server/db/timestamps";
import { standalone, type DbSource } from "@/server/db/transaction";
import type { EventColumns } from "@/lib/event-draft/payloads";
import type { ListEventsQuery } from "./events.schemas";

// Carried over from the ORDS list handler, which hard-coded these two ids
// out of every listing (internal/test events). They're still reachable by
// direct id. Revisit once events have a proper visibility flag.
const HIDDEN_FROM_LISTINGS = [81, 61];

export interface EventSummaryRow {
  id: number;
  event_name: string;
  event_type_id: number;
  mode_of_event_id: number;
  status_id: number;
  city: string | null;
  address: string | null;
  start_date: Date | null;
  end_date: Date | null;
  max_attendees: number | null;
  ticket_price: number | null;
  is_featured: number | null;
  cover_image_url: string | null;
  card_image_url?: string | null;
  banner_image_url: string | null;
  participation_link: string | null;
  registered_count: number;
  complimentary_count?: number;
  [key: string]: unknown;
}

// Columns of getById (the old GCODE_EVENTS_API.get_event cursor).
export interface EventDetailRow extends EventSummaryRow {
  summary: string | null;
  description: string | null;
  duration_text: string | null;
  terms: string | null;
  eligibility: string | null;
  stages_json: string | null;
  certificate_offered: number | null;
  organizer_id: string | null;
  organizer_name: string | null;
  created_by: string | null;
  created_on: Date | null;
  updated_by: string | null;
  updated_on: Date | null;
  // JSON_ARRAYAGG: a JSON string, or already-parsed on JSON-native databases.
  category_ids: string | number[] | null;
  category_names: string | string[] | null;
  interested_count: number | null;
  attendee_registration_enabled: number | null;
  attendee_label: string | null;
  attendee_description: string | null;
  registration_start: Date | null;
  registration_deadline: Date | null;
  max_tickets_per_registration: number | null;
  participant_registration_enabled: number | null;
  participant_label: string | null;
  participant_description: string | null;
  participant_price: number | null;
  participant_capacity: number | null;
  participant_registered_count: number | null;
  participant_registration_start: Date | null;
  participant_registration_deadline: Date | null;
  participant_max_tickets_per_registration: number | null;
  rating_mode: string | null;
  audio_recording_enabled: number | null;
  audio_recording_applies_to: string | null;
}

export interface TimelineRow {
  title: string;
  description: string | null;
  start_time: Date | null;
  end_time: Date | null;
  location: string | null;
  day_label: string | null;
  sort_order: number | null;
  [key: string]: unknown;
}

export function createEventsRepository(source: DbSource = standalone) {
  return {
    async list(
      q: ListEventsQuery,
    ): Promise<{ rows: EventSummaryRow[]; total: number }> {
      const where = [`e.id NOT IN (${HIDDEN_FROM_LISTINGS.join(", ")})`];
      const binds: BindParams = { limit: q.limit, offset: q.offset };
      if (q.featured !== undefined) {
        where.push("NVL(e.is_featured, 0) = :featured");
        binds.featured = q.featured ? 1 : 0;
      }
      if (q.typeId) {
        where.push("e.event_type_id = :typeId");
        binds.typeId = q.typeId;
      }
      if (q.modeId) {
        where.push("e.mode_of_event_id = :modeId");
        binds.modeId = q.modeId;
      }
      if (q.statusId) {
        where.push("e.status_id = :statusId");
        binds.statusId = q.statusId;
      }
      if (q.categoryId) {
        where.push(
          "EXISTS (SELECT 1 FROM event_category_map m WHERE m.event_id = e.id AND m.category_id = :categoryId)",
        );
        binds.categoryId = q.categoryId;
      }
      if (q.search) {
        // INSTR, not LIKE: a "%" or "_" typed by the user is matched literally.
        where.push("INSTR(UPPER(e.title), UPPER(:search)) > 0");
        binds.search = q.search;
      }

      const db = await source();
      const { rows } = await db.query<
        EventSummaryRow & { total_count: number }
      >(
        `SELECT e.id, e.title AS event_name, e.event_type_id, e.mode_of_event_id,
              e.status_id, e.city, e.venue_address AS address, e.start_date,
              e.end_date, e.max_attendees, e.ticket_price, e.is_featured,
              e.cover_image_url, e.card_image_url, e.banner_image_url,
              e.participation_link,
              (SELECT NVL(SUM(p.quantity), 0) FROM gcode_event_participants p
                WHERE p.event_id = e.id AND p.active = 'Y') AS registered_count,
              (SELECT NVL(SUM(p.quantity), 0) FROM gcode_event_participants p
                WHERE p.event_id = e.id AND p.active = 'Y'
                  AND ${COMPLIMENTARY_P}) AS complimentary_count,
              COUNT(*) OVER () AS total_count
         FROM events e
        WHERE ${where.join("\n          AND ")}
        ORDER BY e.start_date DESC NULLS LAST, e.id DESC
        OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
        binds,
      );
      return { rows, total: rows[0]?.total_count ?? 0 };
    },

    // The query GCODE_EVENTS_API.get_event ran, plus the card image.
    async getById(id: number): Promise<EventDetailRow | null> {
      const db = await source();
      return db.queryOne<EventDetailRow>(
        `SELECT e.id, e.title AS event_name, e.event_type_id, e.mode_of_event_id,
                e.status_id, e.summary, e.description, e.start_date, e.end_date,
                e.registration_start, e.registration_deadline, e.city,
                e.venue_address AS address, e.participation_link, e.max_attendees,
                e.ticket_price, e.is_featured, e.certificate_offered,
                e.cover_image_url, e.card_image_url, e.banner_image_url,
                e.is_external, e.external_url, e.created_by, e.created_on,
                e.updated_by, e.updated_on, TO_CHAR(e.organizer_id) AS organizer_id,
                e.max_tickets_per_registration, e.duration_text, e.rating_mode,
                e.audio_recording_enabled, e.age_category_requirement,
                e.track_submission_enabled, e.member_names_enabled,
                e.audio_recording_applies_to, e.stages_json, e.terms, e.eligibility,
                e.attendee_label, e.attendee_description,
                e.attendee_registration_enabled, e.participant_registration_enabled,
                e.participant_label, e.participant_description, e.participant_price,
                e.participant_capacity, e.participant_max_tickets_per_registration,
                e.participant_registration_start, e.participant_registration_deadline,
                (SELECT NVL(SUM(p.quantity), 0) FROM gcode_event_participants p
                  WHERE p.event_id = e.id AND p.active = 'Y'
                    AND p.category = 'PARTICIPANT') AS participant_registered_count,
                gu.full_name AS organizer_name, gu.email AS organizer_email,
                et.name AS type_name, m.mode_name, s.status_code,
                (SELECT NVL(SUM(p.quantity), 0) FROM gcode_event_participants p
                  WHERE p.event_id = e.id AND p.active = 'Y'
                    AND p.category = 'ATTENDEE') AS registered_count,
                (SELECT COUNT(*) FROM gcode_event_interest i
                  WHERE i.event_id = e.id) AS interested_count,
                (SELECT JSON_ARRAYAGG(ecm.category_id)
                   FROM event_category_map ecm WHERE ecm.event_id = e.id) AS category_ids,
                (SELECT JSON_ARRAYAGG(ec.category_name)
                   FROM event_category_map ecm
                   JOIN event_categories ec ON ec.id = ecm.category_id
                  WHERE ecm.event_id = e.id) AS category_names
           FROM events e
           JOIN event_types et ON et.id = e.event_type_id
           JOIN mode_of_events m ON m.id = e.mode_of_event_id
           JOIN event_status s ON s.id = e.status_id
           LEFT JOIN gcode_users gu ON gu.user_id = e.organizer_id
          WHERE e.id = :id`,
        { id },
      );
    },

    async timeline(eventId: number): Promise<TimelineRow[]> {
      const db = await source();
      const { rows } = await db.query<TimelineRow>(
        `SELECT title, description, start_time, end_time, location, day_label, sort_order
         FROM event_timeline WHERE event_id = :eventId
        ORDER BY sort_order NULLS LAST, id`,
        { eventId },
      );
      return rows;
    },

    async faqs(eventId: number) {
      const db = await source();
      const { rows } = await db.query<{
        question: string;
        answer: string;
        sort_order: number | null;
      }>(
        `SELECT question, answer, sort_order FROM gcode_event_faqs
        WHERE event_id = :eventId ORDER BY sort_order NULLS LAST, id`,
        { eventId },
      );
      return rows;
    },

    async media(eventId: number) {
      const db = await source();
      const { rows } = await db.query<{
        url: string;
        sort_order: number | null;
      }>(
        `SELECT url, sort_order FROM event_media
        WHERE event_id = :eventId ORDER BY sort_order NULLS LAST, id`,
        { eventId },
      );
      return rows;
    },

    async socialLinks(eventId: number) {
      const db = await source();
      const { rows } = await db.query<{ platform: string; url: string }>(
        "SELECT platform, url FROM event_social_links WHERE event_id = :eventId ORDER BY id",
        { eventId },
      );
      return rows;
    },

    async partners(eventId: number) {
      const db = await source();
      const { rows } = await db.query<{
        name: string;
        role: string;
        logo_url: string | null;
        url: string | null;
        about: string | null;
        sort_order: number | null;
      }>(
        `SELECT name, role, logo_url, url, about, sort_order
         FROM gcode_event_partners
        WHERE event_id = :eventId ORDER BY sort_order NULLS LAST, id`,
        { eventId },
      );
      return rows;
    },

    async partnerCount(eventId: number): Promise<number> {
      const db = await source();
      const row = await db.queryOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM gcode_event_partners WHERE event_id = :eventId",
        { eventId },
      );
      return row?.n ?? 0;
    },

    // Full replace, in the caller's transaction. Order = sort_order.
    async replacePartners(
      eventId: number,
      items: {
        name: string;
        role: string;
        logoUrl: string | null;
        url: string | null;
        about: string | null;
      }[],
    ): Promise<void> {
      const db = await source();
      await db.execute(
        "DELETE FROM gcode_event_partners WHERE event_id = :eventId",
        { eventId },
      );
      for (const [sortOrder, p] of items.entries()) {
        await db.execute(
          `INSERT INTO gcode_event_partners
             (event_id, name, role, logo_url, url, about, sort_order)
           VALUES (:eventId, :name, :role, :logoUrl, :url, :about, :sortOrder)`,
          { eventId, ...p, sortOrder },
        );
      }
    },

    async cardImageUrl(eventId: number): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ card_image_url: string | null }>(
        "SELECT card_image_url FROM events WHERE id = :eventId",
        { eventId },
      );
      return row?.card_image_url ?? null;
    },

    // A linked (not uploaded) card image, or null to clear it.
    async setCardImageUrl(eventId: number, url: string | null): Promise<void> {
      const db = await source();
      await db.execute(
        "UPDATE events SET card_image_url = :url WHERE id = :eventId",
        { eventId, url },
      );
    },

    async cardImage(eventId: number) {
      const db = await source();
      return db.queryOne<{
        card_image: Buffer | null;
        card_image_mime: string | null;
      }>("SELECT card_image, card_image_mime FROM events WHERE id = :eventId", {
        eventId,
      });
    },

    // Same storage model as setCoverImage.
    async setCardImage(
      eventId: number,
      bytes: Buffer,
      mime: string,
    ): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE events
          SET card_image = :bytes, card_image_mime = :mime,
              card_image_url = '/events/' || id || '/card-image-file',
              updated_on = SYSTIMESTAMP
        WHERE id = :eventId`,
        { eventId, bytes, mime },
      );
      return updated > 0;
    },

    async coverImage(eventId: number) {
      const db = await source();
      return db.queryOne<{
        cover_image: Buffer | null;
        cover_image_mime: string | null;
      }>(
        "SELECT cover_image, cover_image_mime FROM events WHERE id = :eventId",
        {
          eventId,
        },
      );
    },

    // ── Writes ─────────────────────────────────────────────────────────

    // Ported from GCODE_EVENTS_API.create_event: unset columns get the
    // package's defaults, and the status defaults to DRAFT.
    async create(
      columns: EventColumns,
      extra: { createdBy: string; organizerId: string },
    ): Promise<number> {
      const db = await source();
      const values: Record<string, unknown> = {
        ...CREATE_DEFAULTS,
        ...defined({
          ...columns,
          created_by: extra.createdBy,
          organizer_id: extra.organizerId,
        }),
      };
      const { names, binds } = eventBinds(values, CREATE_COLUMNS);
      const status = "status_id" in binds
        ? ":status_id"
        : "(SELECT id FROM event_status WHERE status_code = 'DRAFT')";
      const cols = names.filter((n) => n !== "status_id");
      const out = await db.call<{ id: number }>(
        `INSERT INTO events (${[...cols, "status_id", "created_on"].join(", ")})
         VALUES (${[...cols.map(bindFor), status, "SYSTIMESTAMP"].join(", ")})
         RETURNING id INTO :id`,
        { ...binds, id: { out: "number" } },
      );
      return out.id;
    },

    // Ported from GCODE_EVENTS_API.update_event, which NVL'd every column:
    // a null (or, being Oracle, an empty string) leaves the saved value.
    // stages_json is cleared by sending "[]".
    async update(
      id: number,
      columns: Partial<EventColumns>,
      updatedBy: string,
    ): Promise<void> {
      const db = await source();
      const values = defined(columns);
      const stages = values.stages_json;
      delete values.stages_json;
      const { names, binds } = eventBinds(values, UPDATE_COLUMNS);
      const set = names.map((n) => `${n} = ${bindFor(n)}`);
      if (typeof stages === "string") {
        if (stages.slice(0, 20).trim() === "[]") set.push("stages_json = NULL");
        else {
          set.push("stages_json = :stages_json");
          binds.stages_json = stages;
        }
      }
      await db.execute(
        `UPDATE events SET ${[...set, "updated_by = :updated_by", "updated_on = SYSTIMESTAMP"].join(", ")}
          WHERE id = :eventId`,
        { ...binds, updated_by: updatedBy, eventId: id },
      );
    },

    // gcode_purge_event (docs/sql/event-delete) clears every child table and
    // refuses live payments (ORA-20402) or, without force, more than 2
    // registrations on a published event (ORA-20401).
    async delete(id: number, force: boolean): Promise<void> {
      const db = await source();
      // EVENT_SOCIAL_LINKS has no foreign key to EVENTS, so the purge's
      // foreign-key walk misses it; clear it first (same transaction) so no
      // orphan rows are left behind.
      await db.execute("DELETE FROM event_social_links WHERE event_id = :id", {
        id,
      });
      await db.call("BEGIN gcode_purge_event(:id, :force); END;", {
        id,
        force: force ? "Y" : "N",
      });
    },

    async exists(id: number): Promise<boolean> {
      const db = await source();
      return (
        (await db.queryOne("SELECT 1 AS found FROM events WHERE id = :id", {
          id,
        })) !== null
      );
    },

    // Full-replace child collections, ported from GCODE_EVENTS_API's
    // replace_timeline / _social_links / _media / _faqs. An empty list
    // clears the collection.
    async replaceTimeline(
      eventId: number,
      items: {
        title: string;
        description: string | null;
        startTime: string | null; // TO_TIMESTAMP_TZ form (toTzStamp)
        endTime: string | null;
        location: string | null;
        dayLabel: string | null;
        sortOrder: number | null;
      }[],
    ): Promise<void> {
      const db = await source();
      await db.execute("DELETE FROM event_timeline WHERE event_id = :eventId", {
        eventId,
      });
      for (const item of items) {
        await db.execute(
          `INSERT INTO event_timeline
             (event_id, title, description, start_time, end_time, location,
              sort_order, day_label)
           VALUES (:eventId, :title, :description,
                   TO_TIMESTAMP_TZ(:startTime, ${TZ_STAMP}),
                   TO_TIMESTAMP_TZ(:endTime, ${TZ_STAMP}),
                   :location, :sortOrder, :dayLabel)`,
          { eventId, ...item },
        );
      }
    },

    async replaceSocialLinks(
      eventId: number,
      items: { platform: string; url: string }[],
    ): Promise<void> {
      const db = await source();
      await db.execute(
        "DELETE FROM event_social_links WHERE event_id = :eventId",
        { eventId },
      );
      for (const item of items) {
        await db.execute(
          `INSERT INTO event_social_links (event_id, platform, url)
           VALUES (:eventId, :platform, :url)`,
          { eventId, ...item },
        );
      }
    },

    async replaceMedia(
      eventId: number,
      items: { url: string; sortOrder: number | null }[],
    ): Promise<void> {
      const db = await source();
      await db.execute("DELETE FROM event_media WHERE event_id = :eventId", {
        eventId,
      });
      for (const item of items) {
        await db.execute(
          `INSERT INTO event_media (event_id, url, sort_order)
           VALUES (:eventId, :url, :sortOrder)`,
          { eventId, ...item },
        );
      }
    },

    async replaceFaqs(
      eventId: number,
      items: { question: string; answer: string; sortOrder: number }[],
    ): Promise<void> {
      const db = await source();
      await db.execute("DELETE FROM gcode_event_faqs WHERE event_id = :eventId", {
        eventId,
      });
      for (const item of items) {
        await db.execute(
          `INSERT INTO gcode_event_faqs (event_id, question, answer, sort_order)
           VALUES (:eventId, :question, :answer, :sortOrder)`,
          { eventId, ...item },
        );
      }
    },

    async categoryIds(eventId: number): Promise<number[]> {
      const db = await source();
      const { rows } = await db.query<{ category_id: number }>(
        "SELECT category_id FROM event_category_map WHERE event_id = :eventId",
        { eventId },
      );
      return rows.map((r) => r.category_id);
    },

    async assignCategory(eventId: number, categoryId: number): Promise<void> {
      const db = await source();
      await db.execute(
        `MERGE INTO event_category_map t
         USING (SELECT :eventId AS eid, :categoryId AS cid FROM dual) s
            ON (t.event_id = s.eid AND t.category_id = s.cid)
         WHEN NOT MATCHED THEN INSERT (event_id, category_id) VALUES (s.eid, s.cid)`,
        { eventId, categoryId },
      );
    },

    async removeCategory(eventId: number, categoryId: number): Promise<void> {
      const db = await source();
      await db.execute(
        `DELETE FROM event_category_map
          WHERE event_id = :eventId AND category_id = :categoryId`,
        { eventId, categoryId },
      );
    },

    async faqCount(eventId: number): Promise<number> {
      const db = await source();
      const row = await db.queryOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM gcode_event_faqs WHERE event_id = :eventId",
        { eventId },
      );
      return row?.n ?? 0;
    },

    // Stores the cover in the database. cover_image_url keeps the old ORDS
    // path: it's what the other app (and existing rows) use, and our mapper
    // turns it into /api/v1/events/:id/cover-image.
    async setCoverImage(
      eventId: number,
      bytes: Buffer,
      mime: string,
    ): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE events
          SET cover_image = :bytes, cover_image_mime = :mime,
              cover_image_url = '/events/' || id || '/cover-image-file',
              updated_on = SYSTIMESTAMP
        WHERE id = :eventId`,
        { eventId, bytes, mime },
      );
      return updated > 0;
    },
  };
}

export const eventsRepository = createEventsRepository();
export type EventsRepository = ReturnType<typeof createEventsRepository>;

// ── create / update column binding ─────────────────────────────────────
// Only columns the caller set are written: the rest keep their defaults
// (create) or saved values (update). Column names come from these
// allow-lists, never from input, so nothing user-supplied reaches the SQL.

const SHARED_COLUMNS = [
  "title",
  "event_type_id",
  "mode_of_event_id",
  "status_id",
  "summary",
  "description",
  "start_date",
  "end_date",
  "registration_start",
  "registration_deadline",
  "city",
  "venue_address",
  "participation_link",
  "max_attendees",
  "ticket_price",
  "is_featured",
  "certificate_offered",
  "cover_image_url",
  "banner_image_url",
  "is_external",
  "external_url",
  "organizer_id",
  "max_tickets_per_registration",
  "terms",
  "eligibility",
  "duration_text",
  "attendee_label",
  "attendee_description",
  "attendee_registration_enabled",
  "participant_registration_enabled",
  "participant_label",
  "participant_description",
  "participant_price",
  "participant_capacity",
  "participant_max_tickets_per_registration",
  "participant_registration_start",
  "participant_registration_deadline",
  "audio_recording_enabled",
  "age_category_requirement",
  "track_submission_enabled",
  "member_names_enabled",
  "audio_recording_applies_to",
] as const;
const CREATE_COLUMNS = new Set<string>([
  ...SHARED_COLUMNS,
  "stages_json",
  "created_by",
]);
const UPDATE_COLUMNS = new Set<string>([...SHARED_COLUMNS, "rating_mode"]);

// create_event's NVL defaults.
const CREATE_DEFAULTS: Record<string, unknown> = {
  ticket_price: 0,
  is_featured: 0,
  certificate_offered: 0,
  is_external: 0,
  attendee_registration_enabled: 1,
  participant_registration_enabled: 0,
  audio_recording_enabled: 1,
  age_category_requirement: "OPTIONAL",
  track_submission_enabled: 0,
  member_names_enabled: 0,
  audio_recording_applies_to: "PARTICIPANT",
};

// TIMESTAMP WITH TIME ZONE columns: bound as Date so the instant is exact
// (a string would be parsed with the session's NLS format).
const DATE_COLUMNS = new Set([
  "start_date",
  "end_date",
  "registration_start",
  "registration_deadline",
  "participant_registration_start",
  "participant_registration_deadline",
]);

const bindFor = (name: string) =>
  name === "organizer_id" ? "TO_NUMBER(:organizer_id)" : `:${name}`;

// The package NVL'd its parameters, and Oracle stores '' as NULL: both
// mean "not given".
function defined(columns: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(columns).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

function eventBinds(
  columns: Record<string, unknown>,
  allowed: Set<string>,
): { names: string[]; binds: BindParams } {
  const names: string[] = [];
  const binds: BindParams = {};
  for (const [name, value] of Object.entries(columns)) {
    if (!allowed.has(name)) continue;
    names.push(name);
    binds[name] =
      DATE_COLUMNS.has(name) && typeof value === "string"
        ? new Date(value)
        : (value as BindParams[string]);
  }
  return { names, binds };
}
