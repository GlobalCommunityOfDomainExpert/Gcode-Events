import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/http/errors";
import type { PostgresConfig } from "../types";

const conn = vi.hoisted(() => ({
  query: vi.fn(),
  release: vi.fn(),
}));
vi.mock("pg", () => {
  class Pool {
    on() {}
    async connect() {
      return conn;
    }
    async end() {}
  }
  return {
    default: {
      Pool,
      defaults: {},
      types: { setTypeParser: () => {}, builtins: {} },
    },
  };
});

const { createPostgresClient, toPositional, splitReturningInto, toNumberIfExact } =
  await import("./postgres");
const db = await createPostgresClient({
  driver: "postgres",
  connectionString: "postgres://u@h/db",
  ssl: false,
  pool: { min: 0, max: 1, idleTimeoutSeconds: 60 },
} as PostgresConfig);

describe("named binds", () => {
  it("numbers each name once and reuses it", () => {
    expect(
      toPositional("SELECT * FROM t WHERE a = :a AND b = :b OR a2 = :a", {
        a: 1,
        b: 2,
      }),
    ).toEqual({
      text: "SELECT * FROM t WHERE a = $1 AND b = $2 OR a2 = $1",
      values: [1, 2],
    });
  });

  it("leaves literals, comments, casts and dollar quotes alone", () => {
    const sql =
      "SELECT ':x', \"a:b\", c::text, $q$ :y $q$ -- :z\n FROM t /* :w */ WHERE d = :d";
    expect(toPositional(sql, { d: 5 })).toEqual({
      text: "SELECT ':x', \"a:b\", c::text, $q$ :y $q$ -- :z\n FROM t /* :w */ WHERE d = $1",
      values: [5],
    });
  });

  it("refuses a bind with no value", () => {
    expect(() => toPositional("SELECT :missing", {})).toThrow(/:missing/);
  });
});

describe("RETURNING … INTO", () => {
  it("splits the INTO list off", () => {
    expect(
      splitReturningInto(
        "INSERT INTO t (a) VALUES (:a)\n RETURNING id, created_on INTO :id, :createdOn",
      ),
    ).toEqual({
      text: "INSERT INTO t (a) VALUES (:a)\n RETURNING id, created_on",
      into: ["id", "createdOn"],
    });
  });

  it("unwraps a single statement in BEGIN … END", () => {
    expect(
      splitReturningInto(
        "BEGIN INSERT INTO t (a) VALUES (:a) RETURNING id INTO :id; END;",
      ),
    ).toEqual({ text: "INSERT INTO t (a) VALUES (:a) RETURNING id", into: ["id"] });
  });

  it("maps the returned row onto the OUT names", async () => {
    conn.query.mockReset();
    conn.query.mockResolvedValueOnce({ rows: [["42", "x"]] });
    await expect(
      db.call(
        "INSERT INTO t (a) VALUES (:a) RETURNING id, code INTO :id, :code",
        { a: true, id: { out: "number" }, code: { out: "string" } },
      ),
    ).resolves.toEqual({ id: 42, code: "x" });
    expect(conn.query).toHaveBeenCalledWith({
      text: "INSERT INTO t (a) VALUES ($1) RETURNING id, code",
      values: [1],
      rowMode: "array",
    });
  });

  it("refuses real PL/SQL", async () => {
    await expect(
      db.call("DECLARE x NUMBER; BEGIN NULL; END;", {}),
    ).rejects.toMatchObject({ code: "QUERY_FAILED" });
  });
});

describe("numbers", () => {
  it("keeps values a JS number can't hold exactly as strings", () => {
    expect(toNumberIfExact("12")).toBe(12);
    expect(toNumberIfExact("1.5")).toBe(1.5);
    expect(toNumberIfExact("123456789012345678901234567890123456789")).toBe(
      "123456789012345678901234567890123456789",
    );
  });
});

describe("results and errors", () => {
  it("lower-cases columns and reports affected rows", async () => {
    conn.query.mockReset();
    conn.query
      .mockResolvedValueOnce({ command: "SELECT", rows: [{ ID: 1 }], rowCount: 1 })
      .mockResolvedValueOnce({ command: "UPDATE", rows: [], rowCount: 3 });
    await expect(db.query("SELECT id FROM t")).resolves.toEqual({
      rows: [{ id: 1 }],
      rowsAffected: 0,
    });
    await expect(db.execute("UPDATE t SET a = 1")).resolves.toBe(3);
  });

  it("maps SQLSTATE codes", async () => {
    conn.query.mockReset();
    conn.query
      .mockRejectedValueOnce({ code: "23505", message: "duplicate key" })
      .mockRejectedValueOnce({ code: "P0001", message: "Event is live" });
    await expect(db.execute("INSERT")).rejects.toMatchObject({
      code: "UNIQUE_VIOLATION",
    });
    await expect(db.execute("INSERT")).rejects.toMatchObject({
      code: "APPLICATION_ERROR",
      message: "Event is live",
    });
  });

  it("repeats a read once after a lost connection, never a write", async () => {
    const lost = { code: "ECONNRESET", message: "read ECONNRESET" };
    conn.query.mockReset();
    conn.query
      .mockRejectedValueOnce(lost)
      .mockResolvedValueOnce({ command: "SELECT", rows: [{ id: 1 }] });
    await expect(db.query("SELECT id FROM t")).resolves.toMatchObject({
      rows: [{ id: 1 }],
    });
    expect(conn.query).toHaveBeenCalledTimes(2);

    conn.query.mockReset();
    conn.query.mockRejectedValue(lost);
    await expect(db.execute("UPDATE t SET a = 1")).rejects.toMatchObject({
      code: "CONNECTION_FAILED",
    });
    expect(conn.query).toHaveBeenCalledTimes(1);
  });
});

describe("transactions", () => {
  it("commits on success", async () => {
    conn.query.mockReset();
    conn.query.mockResolvedValue({ command: "UPDATE", rows: [], rowCount: 1 });
    await db.transaction((tx) => tx.execute("UPDATE t SET a = 1"));
    expect(conn.query.mock.calls.map((c) => c[0].text ?? c[0])).toEqual([
      "BEGIN",
      "UPDATE t SET a = 1",
      "COMMIT",
    ]);
  });

  it("rolls back and passes the caller's error through", async () => {
    conn.query.mockReset();
    conn.query.mockResolvedValue({ rows: [] });
    const refused = new AppError("CONFLICT", "Email already exists");
    await expect(
      db.transaction(async () => {
        throw refused;
      }),
    ).rejects.toBe(refused);
    expect(conn.query).toHaveBeenLastCalledWith("ROLLBACK");
  });
});
