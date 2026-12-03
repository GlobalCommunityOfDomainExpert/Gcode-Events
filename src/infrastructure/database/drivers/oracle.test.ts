import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/http/errors";
import type { OracleConfig } from "../types";

const conn = vi.hoisted(() => ({
  execute: vi.fn(),
  commit: vi.fn(async () => {}),
  rollback: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
}));
vi.mock("oracledb", () => ({
  default: { createPool: async () => ({ getConnection: async () => conn }) },
}));

const { createOracleClient } = await import("./oracle");
const db = await createOracleClient({ pool: {} } as OracleConfig);

describe("oracle transaction errors", () => {
  it("passes the caller's own error through, after rolling back", async () => {
    const refused = new AppError("CONFLICT", "Email already exists");
    await expect(
      db.transaction(async () => {
        throw refused;
      }),
    ).rejects.toBe(refused);
    expect(conn.rollback).toHaveBeenCalled();
    expect(conn.commit).not.toHaveBeenCalled();
  });

  it("still maps statement and commit errors", async () => {
    conn.execute.mockRejectedValueOnce({ errorNum: 1, message: "ORA-00001" });
    await expect(
      db.transaction((tx) => tx.execute("INSERT")),
    ).rejects.toMatchObject({ name: "DatabaseError", code: "UNIQUE_VIOLATION" });
    conn.commit.mockRejectedValueOnce({ errorNum: 1, message: "ORA-00001" });
    await expect(db.transaction(async () => 1)).rejects.toMatchObject({
      code: "UNIQUE_VIOLATION",
    });
  });
});

describe("oracle lost connections", () => {
  const lost = { code: "NJS-500", message: "NJS-500: connection broken" };

  it("repeats a read once", async () => {
    conn.execute.mockReset();
    conn.execute
      .mockRejectedValueOnce(lost)
      .mockResolvedValueOnce({ rows: [{ ID: 1 }] });
    await expect(db.query("SELECT id FROM t")).resolves.toMatchObject({
      rows: [{ id: 1 }],
    });
    expect(conn.execute).toHaveBeenCalledTimes(2);
  });

  it("gives up after the second failure", async () => {
    conn.execute.mockReset();
    conn.execute.mockRejectedValue(lost);
    await expect(db.query("SELECT 1 FROM dual")).rejects.toMatchObject({
      code: "CONNECTION_FAILED",
    });
    expect(conn.execute).toHaveBeenCalledTimes(2);
  });

  it("never repeats a write, or a read inside a transaction", async () => {
    conn.execute.mockReset();
    conn.execute.mockRejectedValue(lost);
    await expect(db.execute("UPDATE t SET a = 1")).rejects.toBeTruthy();
    await expect(
      db.transaction((tx) => tx.query("SELECT 1 FROM dual")),
    ).rejects.toBeTruthy();
    expect(conn.execute).toHaveBeenCalledTimes(2);
  });
});
