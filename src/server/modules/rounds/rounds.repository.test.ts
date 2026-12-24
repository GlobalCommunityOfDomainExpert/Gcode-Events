import { describe, expect, it, vi } from "vitest";
import { createRoundsRepository, type RoundWrite } from "./rounds.repository";

// MODE is reserved in Oracle; the database is mocked everywhere else, so only
// the SQL text can catch it.
describe("rounds SQL", () => {
  const db = {
    query: vi.fn(async () => ({ rows: [] })),
    execute: vi.fn(async () => 1),
    call: vi.fn(async () => ({ id: 1 })),
  };
  const repo = createRoundsRepository(async () => db as never);

  it("quotes the mode alias", async () => {
    await repo.listRounds(1);
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('AS "MODE"'),
      { eventId: 1 },
    );
  });

  it("never binds a name called mode", async () => {
    const round = { mode: "ONLINE", name: "R1" } as RoundWrite;
    await repo.insertRound(1, round);
    await repo.updateRound(1, 2, round);
    for (const [sql, binds] of [
      db.call.mock.calls[0],
      db.execute.mock.calls[0],
    ] as unknown as [string, Record<string, unknown>][]) {
      expect(sql).not.toMatch(/:mode/);
      expect(binds).toMatchObject({ roundMode: "ONLINE" });
      expect(binds).not.toHaveProperty("mode");
    }
  });
});
