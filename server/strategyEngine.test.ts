import { describe, expect, it } from "vitest";
import { calculateStrategyBacktest, type StrategyInput } from "../shared/strategy";

function series(startPrice: number, dailyIncrease: number) {
  return Array.from({ length: 100 }, (_, index) => {
    const date = new Date(Date.UTC(2019, 10, 1 + index)).toISOString().slice(0, 10);
    const close = startPrice + index * dailyIncrease;
    return { date, close, adjustedClose: close };
  });
}

const input: StrategyInput = {
  universeTickers: ["AAA", "BBB"],
  startDate: "2020-01-01",
  initialAmount: 10_000,
  investmentCurrency: "USD",
  returnBasis: "price" as const,
  benchmarkTicker: "^GSPC",
  momentumLookback: 20,
  shortMaWindow: 10,
  longMaWindow: 20,
  rebalanceFrequency: "monthly",
  exitRule: "short_ma",
  transactionCostBps: 10,
};

describe("strategy backtest", () => {
  it("selects the strongest eligible trend and executes after its signal date", () => {
    const result = calculateStrategyBacktest({ AAA: series(100, 2), BBB: series(100, 0.2) }, input);

    expect(result.signals.some(signal => signal.ticker === "AAA" && signal.rank === 1)).toBe(true);
    expect(result.trades.some(trade => trade.side === "BUY" && trade.ticker === "AAA")).toBe(true);
    expect(result.trades.every(trade => trade.executionDate > trade.signalDate)).toBe(true);
    expect(result.metrics.endingValue).toBeGreaterThan(input.initialAmount);
  });

  it("leaves strategy metrics traceable when no trade closes", () => {
    const result = calculateStrategyBacktest({ AAA: series(100, 2), BBB: series(100, 0.2) }, input);

    expect(result.metrics.tradeCount).toBe(result.trades.length);
    expect(result.metrics.winRate).toBeNull();
    expect(result.points.at(-1)?.date).toBe(result.dataAsOf);
  });

  it("honors the selected exit rule instead of forcing a short-average exit", () => {
    const declining = Array.from({ length: 180 }, (_, index) => {
      const date = new Date(Date.UTC(2019, 10, 1 + index)).toISOString().slice(0, 10);
      const close = index < 100 ? 100 + index * 2 : 300 - (index - 100) * 3;
      return { date, close, adjustedClose: close };
    });
    const exitInput = { ...input, startDate: "2019-12-01" };
    const shortAverageExit = calculateStrategyBacktest({ AAA: declining, BBB: series(100, 0.1) }, exitInput);
    const rebalanceOnly = calculateStrategyBacktest({ AAA: declining, BBB: series(100, 0.1) }, { ...exitInput, exitRule: "rebalance_only", rebalanceFrequency: "quarterly" });

    expect(shortAverageExit.trades.some(trade => trade.reason === "trend_exit")).toBe(true);
    expect(rebalanceOnly.trades.some(trade => trade.reason === "trend_exit")).toBe(false);
  });
});
