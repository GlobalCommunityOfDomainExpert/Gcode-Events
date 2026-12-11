import pg from "pg";
import { DatabaseError, type DatabaseErrorCode } from "../errors";
import type {
  BindParams,
  BindValue,
  CallParams,
  CallResult,
  DatabaseClient,
  OutBind,
  PostgresConfig,
  QueryResult,
  Row,
  Transaction,
} from "../types";

// node-postgres (pure JS, no native client). Callers write the same SQL as
// for Oracle — named `:binds`, lower-cased result columns, DatabaseError
// codes — and this file translates.

// ---------------------------------------------------------------------------
// Values: match what the Oracle driver hands back.
// ---------------------------------------------------------------------------

// Plain TIMESTAMP (no time zone) holds UTC wall-clock time, as in Oracle.
// pg would read it in the Node process's zone, and write Dates in it too.
pg.defaults.parseInputDatesAsUTC = true;
pg.types.setTypeParser(pg.types.builtins.TIMESTAMP, (value) =>
  value === null ? null : new Date(`${value.replace(" ", "T")}Z`),
);

// NUMERIC and BIGINT arrive as strings (they can exceed a JS number). Oracle
// NUMBER came back as a number, so do the same whenever that's exact; keep
// the string otherwise (e.g. the 39-digit GCODE_USERS ids).
export function toNumberIfExact(value: string): number | string {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  if (Number.isInteger(n)) return Number.isSafeInteger(n) ? n : value;
  return n;
}
pg.types.setTypeParser(pg.types.builtins.NUMERIC, toNumberIfExact);
pg.types.setTypeParser(pg.types.builtins.INT8, toNumberIfExact);

// Booleans bind as 1/0 like on Oracle; Postgres accepts '1'/'0' for both
// boolean and integer columns, so either column type works.
function toPgValue(value: BindValue): unknown {
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

// ---------------------------------------------------------------------------
// SQL: named binds → positional, RETURNING … INTO → result columns.
// ---------------------------------------------------------------------------

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_$#]/;

// Rewrites `:name` placeholders to `$1, $2…` (a repeated name reuses its
// number). String literals, quoted identifiers, comments, dollar-quoted
// bodies and `::type` casts are left alone.
export function toPositional(
  sql: string,
  params: Record<string, unknown> = {},
): { text: string; values: unknown[] } {
  const order = new Map<string, number>();
  const values: unknown[] = [];
  let out = "";
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    // '…' and "…" (doubled quote escapes itself).
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === ch) {
          if (sql[j + 1] === ch) j += 2;
          else break;
        } else j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    // -- line comment
    if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      out += sql.slice(i, stop);
      i = stop;
      continue;
    }
    // /* block comment */
    if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      out += sql.slice(i, stop);
      i = stop;
      continue;
    }
    // $tag$ … $tag$
    if (ch === "$") {
      const tag = /^\$[A-Za-z_]?[A-Za-z0-9_]*\$/.exec(sql.slice(i));
      if (tag) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        const stop = end === -1 ? sql.length : end + tag[0].length;
        out += sql.slice(i, stop);
        i = stop;
        continue;
      }
    }
    // ::cast
    if (ch === ":" && next === ":") {
      out += "::";
      i += 2;
      continue;
    }
    // :name
    if (ch === ":" && next && IDENT_START.test(next)) {
      let j = i + 1;
      while (j < sql.length && IDENT_PART.test(sql[j])) j++;
      const name = sql.slice(i + 1, j);
      if (!(name in params)) {
        throw new DatabaseError(
          `No value bound for :${name}`,
          "QUERY_FAILED",
        );
      }
      let n = order.get(name);
      if (n === undefined) {
        values.push(params[name]);
        n = values.length;
        order.set(name, n);
      }
      out += `$${n}`;
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return { text: out, values };
}

// Oracle returns DML values through OUT binds: `… RETURNING a, b INTO :x, :y`.
// Postgres returns them as a row. Splits the INTO list off so the statement
// runs as-is and the row's columns can be handed back under those names.
// Also unwraps a single statement inside `BEGIN … END;`.
export function splitReturningInto(sql: string): {
  text: string;
  into: string[];
} {
  let text = sql.trim();
  const block = /^BEGIN\s+([\s\S]*?);?\s*END\s*;?$/i.exec(text);
  if (block && !/;\s*\S/.test(block[1])) text = block[1].trim();
  text = text.replace(/;\s*$/, "");

  const m = /\bINTO\s+(:[A-Za-z_][\w$#]*(?:\s*,\s*:[A-Za-z_][\w$#]*)*)\s*$/i.exec(
    text,
  );
  if (!m || !/\bRETURNING\b/i.test(text.slice(0, m.index))) {
    return { text, into: [] };
  }
  return {
    text: text.slice(0, m.index).trimEnd(),
    into: m[1].split(",").map((s) => s.trim().slice(1)),
  };
}

function isOutBind(value: unknown): value is OutBind {
  return typeof value === "object" && value !== null && "out" in value;
}

function castOut(value: unknown, spec: OutBind): unknown {
  if (value === null || value === undefined) return null;
  switch (spec.out) {
    case "number":
      return typeof value === "string" ? toNumberIfExact(value) : value;
    case "string":
      return value instanceof Date ? value.toISOString() : String(value);
    case "date":
      return value instanceof Date ? value : new Date(String(value));
    case "cursor":
      return value;
  }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const PG_ERROR_CODES: Record<string, DatabaseErrorCode> = {
  "23505": "UNIQUE_VIOLATION",
  "23503": "FOREIGN_KEY_VIOLATION",
  "23502": "NOT_NULL_VIOLATION",
  "23514": "CHECK_VIOLATION",
  // RAISE EXCEPTION '…' — the business-rule error, like ORA-20xxx.
  P0001: "APPLICATION_ERROR",
};

const NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EPIPE",
  "EAI_AGAIN",
]);

export function toDatabaseError(err: unknown): DatabaseError {
  if (DatabaseError.is(err)) return err;
  const e = err as { message?: string; code?: string };
  const message = e?.message ?? String(err);
  const code = e?.code ?? "";

  const mapped = PG_ERROR_CODES[code];
  if (mapped) return new DatabaseError(message, mapped, err);

  // 08xxx connection exceptions, 57P0x server shutdown, 28xxx auth failure,
  // socket errors, and pg's own "Connection terminated" when the server or
  // pooler drops an idle client.
  const isConnection =
    code.startsWith("08") ||
    code.startsWith("57P0") ||
    code.startsWith("28") ||
    NETWORK_CODES.has(code) ||
    /Connection terminated|connection timeout/i.test(message);
  return new DatabaseError(
    message,
    isConnection ? "CONNECTION_FAILED" : "QUERY_FAILED",
    err,
  );
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

function lowerCaseKeys<T extends Row>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row))
    out[key.toLowerCase()] = value;
  return out as T;
}

type Runner = Pick<pg.PoolClient, "query">;

function bindConnection(
  getConnection: () => Promise<Runner>,
  release: (conn: Runner, err?: unknown) => void,
  autoCommit: boolean,
): Transaction {
  async function withConnection<T>(
    work: (conn: Runner) => Promise<T>,
  ): Promise<T> {
    const conn = await getConnection();
    let failure: unknown;
    try {
      return await work(conn);
    } catch (err) {
      failure = err;
      throw toDatabaseError(err);
    } finally {
      release(conn, failure);
    }
  }

  async function run<T extends Row>(
    sql: string,
    params?: BindParams,
  ): Promise<QueryResult<T>> {
    const attempt = () =>
      withConnection(async (conn) => {
        const { text, values } = toPositional(sql, params);
        const result = await conn.query({
          text,
          values: values.map((v) => toPgValue(v as BindValue)),
        });
        const isSelect = result.command === "SELECT";
        return {
          rows: (result.rows ?? []).map((r) => lowerCaseKeys<T>(r)),
          rowsAffected: isSelect ? 0 : (result.rowCount ?? 0),
        };
      });
    // Same rule as the Oracle driver: only a read outside a transaction is
    // safe to repeat after a dropped connection.
    const repeatable = autoCommit && /^\s*(SELECT|WITH)\b/i.test(sql);
    return attempt().catch((err: unknown) => {
      const lost = DatabaseError.is(err) && err.code === "CONNECTION_FAILED";
      if (repeatable && lost) return attempt();
      throw err;
    });
  }

  return {
    driver: "postgres",
    query: run,
    async queryOne<T extends Row>(
      sql: string,
      params?: BindParams,
    ): Promise<T | null> {
      const { rows } = await run<T>(sql, params);
      return rows[0] ?? null;
    },
    async execute(sql, params) {
      return (await run(sql, params)).rowsAffected;
    },
    // Supports the Oracle-era uses of call(): DML with `RETURNING … INTO
    // :outs` (optionally wrapped in BEGIN … END;), and plain statements
    // such as `CALL proc(:a)`. Real PL/SQL blocks must be ported.
    async call<T extends CallResult>(
      sql: string,
      params: CallParams = {},
    ): Promise<T> {
      const ins: Record<string, BindValue> = {};
      const outs: Record<string, OutBind> = {};
      for (const [key, value] of Object.entries(params)) {
        if (isOutBind(value)) outs[key] = value;
        else ins[key] = value;
      }

      const { text, into } = splitReturningInto(sql);
      const unmatched = Object.keys(outs).filter((k) => !into.includes(k));
      if (unmatched.length || /^\s*(DECLARE|BEGIN)\b/i.test(text)) {
        throw new DatabaseError(
          `PL/SQL block or OUT bind (${unmatched.join(", ") || "block"}) has no Postgres equivalent; port the statement`,
          "QUERY_FAILED",
        );
      }

      return withConnection(async (conn) => {
        const { text: positional, values } = toPositional(text, ins);
        const result = await conn.query({
          text: positional,
          values: values.map((v) => toPgValue(v as BindValue)),
          rowMode: "array",
        });
        const row = (result.rows?.[0] ?? []) as unknown[];
        const out: Record<string, unknown> = {};
        into.forEach((name, idx) => {
          out[name] = castOut(row[idx], outs[name]);
        });
        return out as T;
      });
    },
  };
}

function sslOption(config: PostgresConfig): pg.PoolConfig["ssl"] {
  if (!config.ssl) return false;
  // With the provider's CA (Supabase: Database settings → SSL certificate)
  // the server is verified; without it the link is encrypted but not
  // verified, same as libpq's sslmode=require.
  return config.sslCa
    ? { ca: config.sslCa, rejectUnauthorized: true }
    : { rejectUnauthorized: false };
}

// sslmode in the URL would override the ssl option above (and pg reads
// "require" as verify-full), so TLS is controlled by DB_SSL / DB_SSL_CA only.
function withoutSslMode(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch {
    return connectionString;
  }
}

export async function createPostgresClient(
  config: PostgresConfig,
): Promise<DatabaseClient> {
  // Identifier, not a bind — validated to a plain name to rule out
  // injection through the env var.
  if (config.schema && !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(config.schema)) {
    throw new DatabaseError(
      `Invalid PG_SCHEMA "${config.schema}"`,
      "CONFIG_INVALID",
    );
  }

  const pool = new pg.Pool({
    connectionString: withoutSslMode(config.connectionString),
    ssl: sslOption(config),
    min: config.pool.min,
    max: config.pool.max || 1,
    idleTimeoutMillis: config.pool.idleTimeoutSeconds * 1000,
    connectionTimeoutMillis: 15_000,
  });

  // An idle client dropped by the server/pooler emits here; without a
  // listener that's an uncaught exception that kills the process.
  pool.on("error", () => {});

  // Once per physical connection (not per checkout): UTC like the Oracle
  // sessions, and the schema unqualified names resolve to.
  pool.on("connect", (client) => {
    client
      .query(
        `SET TIME ZONE 'UTC'${
          config.schema ? `; SET search_path TO "${config.schema}", public` : ""
        }`,
      )
      .catch(() => {});
  });

  try {
    const probe = await pool.connect();
    probe.release();
  } catch (err) {
    await pool.end().catch(() => {});
    throw new DatabaseError(
      `Failed to connect to Postgres: ${(err as Error).message}`,
      "CONNECTION_FAILED",
      err,
    );
  }

  const checkout = async (): Promise<pg.PoolClient> => {
    try {
      return await pool.connect();
    } catch (err) {
      throw toDatabaseError(err);
    }
  };

  // A client whose connection broke is destroyed, not returned to the pool.
  const releaseClient = (conn: Runner, err?: unknown) => {
    const broken =
      err !== undefined && toDatabaseError(err).code === "CONNECTION_FAILED";
    (conn as pg.PoolClient).release(broken || undefined);
  };

  const pooled = bindConnection(checkout, releaseClient, true);

  return {
    ...pooled,

    async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
      const conn = await checkout();
      let broken: unknown;
      try {
        await conn.query("BEGIN");
      } catch (err) {
        conn.release(true);
        throw toDatabaseError(err);
      }
      const tx = bindConnection(
        async () => conn,
        () => {},
        false,
      );
      try {
        const result = await work(tx);
        await conn.query("COMMIT").catch((err: unknown) => {
          throw toDatabaseError(err);
        });
        return result;
      } catch (err) {
        await conn.query("ROLLBACK").catch((e: unknown) => {
          broken = e;
        });
        // Statement errors are already DatabaseErrors; the caller's own
        // errors (AppError…) pass through unchanged.
        throw err;
      } finally {
        conn.release(broken ? true : undefined);
      }
    },

    async ping() {
      await pooled.query("SELECT 1");
    },

    async close() {
      await pool.end();
    },
  };
}
