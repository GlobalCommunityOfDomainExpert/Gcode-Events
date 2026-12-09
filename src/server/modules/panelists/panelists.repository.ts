import "server-only";
import { standalone, type DbSource } from "@/server/db/transaction";

// Plain SQL for GCODE_EVENT_PANELISTS. The rules that used to live in
// GCODE_PANELISTS_API are in panelists.service.ts; the package is no longer
// used by events. Each write auto-commits, as the package's COMMITs did.

export type PanelistRow = {
  id: number;
  event_id: number;
  user_id: string | null;
  invited_email: string;
  status: string;
  invited_by: string | null;
  invited_on: Date;
  responded_on: Date | null;
  panelist_role: string | null;
  invite_note: string | null;
};

export type PanelistInviteRow = {
  id: number;
  event_id: number;
  event_title: string;
  invited_email: string;
  status: string;
  invited_on: Date;
  panelist_role: string | null;
  invite_note: string | null;
};

export function createPanelistsRepository(source: DbSource = standalone) {
  return {
    async listByEvent(eventId: number): Promise<PanelistRow[]> {
      const db = await source();
      const { rows } = await db.query<PanelistRow>(
        `SELECT id, event_id, CAST(user_id AS VARCHAR(40)) AS user_id, invited_email,
                status, invited_by, invited_on, responded_on,
                panelist_role, invite_note
           FROM gcode_event_panelists
          WHERE event_id = :eventId
          ORDER BY invited_on DESC`,
        { eventId },
      );
      return rows.map((r) => ({ ...r, id: Number(r.id) }));
    },

    async getInvite(id: number): Promise<PanelistInviteRow | null> {
      const db = await source();
      const row = await db.queryOne<PanelistInviteRow>(
        `SELECT p.id, p.event_id, e.title AS event_title, p.invited_email,
                p.status, p.invited_on, p.panelist_role, p.invite_note
           FROM gcode_event_panelists p
           JOIN events e ON e.id = p.event_id
          WHERE p.id = :id`,
        { id },
      );
      return row && { ...row, id: Number(row.id) };
    },

    async findEventTitle(eventId: number): Promise<string | null> {
      const db = await source();
      const row = await db.queryOne<{ title: string }>(
        "SELECT title FROM events WHERE id = :eventId",
        { eventId },
      );
      return row?.title ?? null;
    },

    async insert(p: {
      eventId: number;
      email: string;
      invitedBy: string;
      role: string | null;
      note: string | null;
    }): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_event_panelists
           (event_id, invited_email, invited_by, panelist_role, invite_note)
         VALUES (:eventId, :email, :invitedBy, :role, :note)
         RETURNING id INTO :id`,
        { ...p, id: { out: "number" } },
      );
      return out.id;
    },

    // False when there's no such invite.
    async respond(id: number, userId: string, status: string): Promise<boolean> {
      const db = await source();
      const updated = await db.execute(
        `UPDATE gcode_event_panelists
            SET status = :status, user_id = :userId,
                responded_on = CURRENT_TIMESTAMP
          WHERE id = :id`,
        { id, userId, status },
      );
      return updated > 0;
    },

    async remove(id: number): Promise<void> {
      const db = await source();
      await db.execute("DELETE FROM gcode_event_panelists WHERE id = :id", {
        id,
      });
    },
  };
}

export const panelistsRepository = createPanelistsRepository();
