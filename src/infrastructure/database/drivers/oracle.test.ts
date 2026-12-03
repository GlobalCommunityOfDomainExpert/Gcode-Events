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
