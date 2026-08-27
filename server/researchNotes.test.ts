import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";

const dbMocks = vi.hoisted(() => ({
  createResearchNote: vi.fn(),
  listResearchNotes: vi.fn(),
  removeResearchNote: vi.fn(),
  updateResearchNote: vi.fn(),
}));

vi.mock("./db", () => ({
  ...dbMocks,
  researchWorkspaces: ["scenario", "strategy", "contribution", "advisor", "selection"],
}));

import { appRouter } from "./routers";

function createContext(userId: number | null): TrpcContext {
  return {
    user: userId === null ? null : {
      id: userId,
      openId: `user-${userId}`,
      name: `Researcher ${userId}`,
      email: `user-${userId}@example.test`,
      loginMethod: "manus",
      role: "user",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      lastSignedIn: new Date("2026-01-01T00:00:00Z"),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

const validPayload = {
  workspace: "scenario" as const,
  title: "長期持有假設",
  settingsJson: JSON.stringify({ ticker: "AAPL", initialAmount: 10000 }),
};

describe("researchNotes router", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("requires authentication before listing notes", async () => {
    const caller = appRouter.createCaller(createContext(null));
    await expect(caller.researchNotes.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(dbMocks.listResearchNotes).not.toHaveBeenCalled();
  });

  it("always scopes the list to the authenticated user", async () => {
    dbMocks.listResearchNotes.mockResolvedValue([]);
    const caller = appRouter.createCaller(createContext(42));
    await expect(caller.researchNotes.list({ workspace: "strategy" })).resolves.toEqual([]);
    expect(dbMocks.listResearchNotes).toHaveBeenCalledWith(42, "strategy");
  });

  it("rejects malformed note JSON before attempting a write", async () => {
    const caller = appRouter.createCaller(createContext(42));
    await expect(caller.researchNotes.create({ ...validPayload, settingsJson: "not-json" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(dbMocks.createResearchNote).not.toHaveBeenCalled();
  });

  it("uses the authenticated user ID for create and update", async () => {
    const note = { id: 7, ...validPayload, createdAt: new Date(), updatedAt: new Date() };
    dbMocks.createResearchNote.mockResolvedValue(note);
    dbMocks.updateResearchNote.mockResolvedValue({ ...note, title: "更新後假設" });
    const caller = appRouter.createCaller(createContext(42));

    await caller.researchNotes.create(validPayload);
    await caller.researchNotes.update({ id: 7, title: "更新後假設", settingsJson: validPayload.settingsJson });

    expect(dbMocks.createResearchNote).toHaveBeenCalledWith(42, "scenario", expect.objectContaining({ title: "長期持有假設" }));
    expect(dbMocks.updateResearchNote).toHaveBeenCalledWith(42, 7, expect.objectContaining({ title: "更新後假設" }));
  });

  it("does not disclose another user's update or delete target", async () => {
    dbMocks.updateResearchNote.mockResolvedValue(null);
    dbMocks.removeResearchNote.mockResolvedValue(false);
    const caller = appRouter.createCaller(createContext(42));

    await expect(caller.researchNotes.update({ id: 8, title: "無權修改", settingsJson: validPayload.settingsJson })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller.researchNotes.remove({ id: 8 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(dbMocks.updateResearchNote).toHaveBeenCalledWith(42, 8, expect.any(Object));
    expect(dbMocks.removeResearchNote).toHaveBeenCalledWith(42, 8);
  });
});
