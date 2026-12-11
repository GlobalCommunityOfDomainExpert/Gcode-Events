import "server-only";
import { DatabaseError, type Queryable } from "@/infrastructure/database";

// Postgres port of gcode_purge_event (docs/sql/event-delete), which stays in
// use on Oracle. Same rules and messages:
//   * a live-money Cashfree order is never deleted;
//   * a non-draft event with more than 2 active registrations needs `force`;
//   * every table that references the event (directly or through another
//     table) is emptied first, deepest first, then the event row goes.
// Must run inside a transaction so a refusal or failure leaves nothing half
// deleted.

const MAX_REGISTRATIONS = 2;
const MAX_DEPTH = 12;

// NO ACTION / RESTRICT / CASCADE keys pointing at `parent` in the current
// schema. SET NULL / SET DEFAULT never block a delete and are left alone.
const CHILD_KEYS = `
  SELECT ch.relname AS child, ca.attname AS child_col, pa.attname AS parent_col,
         cardinality(c.conkey) AS ncols
    FROM pg_constraint c
    JOIN pg_class ch ON ch.oid = c.conrelid
    JOIN pg_class pt ON pt.oid = c.confrelid
    JOIN pg_namespace n ON n.oid = pt.relnamespace
    JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = c.conkey[1]
    JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
   WHERE c.contype = 'f' AND c.confdeltype IN ('a', 'r', 'c')
     AND pt.relname = :parent AND n.nspname = current_schema()
     AND ch.oid <> pt.oid`;

// Names come from the catalog, not the user; quoted anyway.
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

function refused(message: string): DatabaseError {
  return new DatabaseError(message, "APPLICATION_ERROR");
}

export async function purgeEventPostgres(
  tx: Queryable,
  id: number,
  force: boolean,
): Promise<void> {
  const event = await tx.queryOne<{ status_code: string }>(
    `SELECT s.status_code FROM events e
       JOIN event_status s ON s.id = e.status_id
      WHERE e.id = :id`,
    { id },
  );
  if (!event) return; // nothing to delete

  const money = await tx.queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM gcode_payment_orders_cf
      WHERE event_id = :id AND cf_env = 'PROD'
        AND status IN ('PROCESSING', 'PAID', 'PAID_UNREGISTERED')`,
    { id },
  );
  const live = Number(money?.n ?? 0);
  if (live > 0) {
    throw refused(
      `Event ${id} has ${live} live payment(s). Cancel and refund instead of deleting.`,
    );
  }

  if (event.status_code !== "DRAFT") {
    const regs = await tx.queryOne<{ n: number }>(
      `SELECT COALESCE(SUM(COALESCE(quantity, 1)), 0) AS n
         FROM gcode_event_participants WHERE event_id = :id AND active = 'Y'`,
      { id },
    );
    const n = Number(regs?.n ?? 0);
    if (n > MAX_REGISTRATIONS && !force) {
      throw refused(
        `Event ${id} has ${n} registrations; needs an admin override.`,
      );
    }
  }

  // Lets a ported delete-guard trigger on EVENTS recognise this purge
  // (Oracle used CLIENT_IDENTIFIER). Transaction-local.
  await tx.query("SELECT set_config('gcode.purge_event', 'on', true)");

  // Rows of `table` matching `where` lose their children, deepest first. A
  // table already on the path isn't entered again (the advanced-question
  // tables reference each other).
  async function purge(
    table: string,
    where: string,
    depth: number,
    path: string[],
  ): Promise<void> {
    if (depth > MAX_DEPTH) {
      throw refused(`Foreign keys nest too deep under ${table}`);
    }
    const { rows } = await tx.query<{
      child: string;
      child_col: string;
      parent_col: string;
      ncols: number;
    }>(CHILD_KEYS, { parent: table });
    for (const fk of rows) {
      if (Number(fk.ncols) > 1) {
        throw refused(`Composite foreign key on ${fk.child} not handled`);
      }
      if (path.includes(fk.child)) continue;
      const childWhere = `${ident(fk.child_col)} IN (SELECT ${ident(fk.parent_col)} FROM ${ident(table)} WHERE ${where})`;
      await purge(fk.child, childWhere, depth + 1, [...path, fk.child]);
      await tx.execute(`DELETE FROM ${ident(fk.child)} WHERE ${childWhere}`, {
        id,
      });
    }
  }

  await purge("events", "id = :id", 1, ["events"]);
  await tx.execute("DELETE FROM events WHERE id = :id", { id });
}
