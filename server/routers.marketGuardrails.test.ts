import { describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";

const { createSimulationPreviewMock } = vi.hoisted(() => ({ createSimulationPreviewMock: vi.fn() }));
vi.mock("./simulationEngine", () => ({ createSimulationPreview: createSimulationPreviewMock }));
import { appRouter } from "./routers";

function createContext(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

describe("simulation.preview futures guardrail", () => {
  it("returns a user-visible contract specification limitation instead of exposing an internal error code", async () => {
    createSimulationPreviewMock.mockRejectedValue(new Error("FUTURES_CONTRACT_SPEC_REQUIRED"));
    const caller = appRouter.createCaller(createContext());
    await expect(caller.simulation.preview({ ticker: "ES=F", purchaseDate: "2020-01-02", initialAmount: 1000, investmentCurrency: "USD", returnBasis: "price", transactionCostBps: 0, allowFractionalShares: true })).rejects.toThrow(/期貨金額型模擬需要可驗證的合約乘數、保證金、到期與展期方法/);
  });
});
