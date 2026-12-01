import "server-only";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for GCODE_EVENT_ENQUIRIES. The rules that used to live in
// GCODE_EVENT_ENQUIRIES_API.submit_enquiry are in enquiries.service.ts; the
// package is no longer used by events. Long strings (the image data URL)
// bind as CLOB automatically.

export function createEnquiriesRepository(source: DbSource = standalone) {
  return {
    async findEventTitle(eventId: number): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ title: string }>(
        "SELECT title FROM events WHERE id = :eventId",
        { eventId },
      );
      return row?.title ?? null;
    },

    async insert(input: {
      eventId: number;
      eventTitle: string;
      email: string;
      phone: string | null;
      message: string;
      topic: string | null;
      image: string | null;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_event_enquiries
           (event_id, event_title, email, phone, message, topic, image_data)
         VALUES (:eventId, :eventTitle, :email, :phone, :message, :topic, :image)`,
        input,
      );
    },
  };
}

export const enquiriesRepository = createEnquiriesRepository();
