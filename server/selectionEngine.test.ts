import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeLLMMock, loadChartMock } = vi.hoisted(() => ({ invokeLLMMock: vi.fn(), loadChartMock: vi.fn() }));

vi.mock("./_core/llm", () => ({ invokeLLM: invokeLLMMock }));
vi.mock("./simulationEngine", () => ({ loadChart: loadChartMock }));

import { assistSelection, screenCandidates } from "./selectionEngine";

function chart(ticker: string, closes: number[], volumes = 1_000_000) {
  return {
    ticker,
    name: `${ticker} Corp`,
    currency: ticker.endsWith(".TW") ? "TWD" : ticker.endsWith(".HK") ? "HKD" : "USD",
    exchangeName: "Test Exchange",
    points: closes.map((close, index) => ({ date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10), close, open: close - 1, high: close + 2, low: close - 2, volume: volumes })),
    actions: [],
    missingObservationCount: 0,
    marketType: "us_equity" as const,
  };
}

describe("selection engine", () => {
  beforeEach(() => vi.clearAllMocks());

  it("screens only market-valid explicit pool members and sorts qualified candidates by momentum", async () => {
    loadChartMock.mockImplementation(async (ticker: string) => ticker === "AAPL" ? chart("AAPL", Array.from({ length: 100 }, (_, index) => 100 + index)) : chart("MSFT", Array.from({ length: 100 }, (_, index) => 150 - index * .2)));
    const result = await screenCandidates({ market: "us", instrument: "stock", tickers: ["AAPL", "MSFT", "2330.TW"], filters: { minMomentumPct: 0.05, requireAboveLongMa: true, minAverageVolume: 500_000, maxCandidates: 5 } });

    expect(result.candidates.map(candidate => candidate.ticker)).toEqual(["AAPL", "MSFT"]);
    expect(result.candidates[0]?.passed).toBe(true);
    expect(result.candidates[1]?.passed).toBe(false);
    expect(result.warning).toMatch(/存活者偏誤/);
  });

  it("does not screen stock futures or futures from equity daily bars", async () => {
    const result = await screenCandidates({ market: "tw", instrument: "stock_futures", tickers: ["2330.TW"], filters: { minMomentumPct: 0, requireAboveLongMa: true, minAverageVolume: 0, maxCandidates: 5 } });

    expect(result.candidates).toEqual([]);
    expect(result.warning).toMatch(/合約乘數/);
    expect(loadChartMock).not.toHaveBeenCalled();
  });

  it("keeps only tickers that were explicitly present in AI-assist input", async () => {
    invokeLLMMock.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ market: "us", instrument: "stock", explicitTickers: ["AAPL", "NVDA"], unresolvedTerms: [], suggestedFilters: { requireAboveLongMa: true }, clarification: "已整理。" }) } }] });
    const result = await assistSelection("研究 AAPL 並偏好趨勢向上");

    expect(result.explicitTickers).toEqual(["AAPL"]);
    expect(result.suggestedFilters.requireAboveLongMa).toBe(true);
  });

  it("falls back to deterministic explicit-ticker parsing when the LLM request fails", async () => {
    invokeLLMMock.mockRejectedValue(new Error("upstream unavailable"));
    const result = await assistSelection("只研究 AAPL，條件尚待確認");

    expect(result.explicitTickers).toEqual(["AAPL"]);
    expect(result.market).toBe("us");
    expect(result.clarification).toMatch(/未能取得 AI/);
  });
});
