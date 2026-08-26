import { describe, expect, it, vi } from "vitest";

const { callDataApiMock } = vi.hoisted(() => ({ callDataApiMock: vi.fn() }));
vi.mock("./_core/dataApi", () => ({ callDataApi: callDataApiMock }));
import { createSimulationPreview } from "./simulationEngine";

function chart(symbol: string) {
  return {
    chart: { result: [{ meta: { currency: "USD", symbol, exchangeName: symbol.includes("-") ? "Crypto venue" : "Test venue" }, timestamp: [1577923200, 1578009600], indicators: { quote: [{ open: [100, 102], high: [103, 106], low: [99, 101], close: [102, 104], volume: [1000, 1200] }], adjclose: [{ adjclose: [102, 104] }] } }] },
  };
}

const input = { purchaseDate: "2020-01-02", initialAmount: 1000, investmentCurrency: "USD", returnBasis: "price" as const, transactionCostBps: 0, allowFractionalShares: true };

describe("multi-asset market guardrails", () => {
  it("stops money-based futures simulation until contract specification data is available", async () => {
    callDataApiMock.mockResolvedValue(chart("ES=F"));
    await expect(createSimulationPreview({ ...input, ticker: "ES=F" })).rejects.toThrow("FUTURES_CONTRACT_SPEC_REQUIRED");
  });

  it("discloses that crypto daily bars depend on venue and 24/7 time-bucket assumptions", async () => {
    callDataApiMock.mockResolvedValue(chart("BTC-USD"));
    const result = await createSimulationPreview({ ...input, ticker: "BTC-USD" });
    expect(result.asset.marketType).toBe("crypto");
    expect(result.disclosures.marketScope).toMatch(/24\/7/);
    expect(result.disclosures.marketScope).toMatch(/交易所/);
  });
});
