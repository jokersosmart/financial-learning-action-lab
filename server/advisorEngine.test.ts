import { describe, expect, it } from "vitest";
import { calculateAdvisorBacktest, type AdvisorStrategyInput } from "../shared/advisor";
import type { MarketPoint } from "../shared/simulation";

const points: MarketPoint[] = [100, 104, 108, 96, 92, 90, 88].map((close, index) => ({ date: `2020-01-0${index + 2}`, open: close, high: close + 2, low: close - 2, close, adjustedClose: close }));
const input: AdvisorStrategyInput = {
  ticker: "TEST", startDate: "2020-01-02", initialAmount: 1000, investmentCurrency: "USD", returnBasis: "price", transactionCostBps: 0, allowFractionalShares: true,
  profile: { capitalPurpose: "long_term", holdingHorizon: "three_to_seven", maxTolerableDrawdownPct: 0.25, riskPerTradePct: 0.02, capitalBudget: 5000 }, strategyName: "止損驗證", strategyVersion: "1.0", entryRule: "immediate", entryWindow: 5, entryThresholdPct: 0.1, addOnThresholdPct: null, addOnMaxCount: 0, addOnCooldownTradingDays: 0, addOnAmount: 0, fixedStopLossPct: 0.1, fixedTakeProfitPct: null, trailingStopPct: null, maxHoldingTradingDays: null, exitPriority: ["stop_loss", "take_profit", "trailing_stop", "time_stop"],
};

describe("advisor risk exits", () => {
  it("records a stop-loss signal before the next-day exit execution", () => {
    const result = calculateAdvisorBacktest(points, input);
    const exit = result.trades.find(trade => trade.side === "SELL");
    expect(exit?.reason).toBe("stop_loss");
    expect(exit?.signalDate).toBe("2020-01-07");
    expect(exit?.executionDate).toBe("2020-01-08");
    expect(result.metrics.exitReason).toBe("stop_loss");
  });

  it("adds only on the next trading day after an average-cost drawdown signal and never exceeds the capital budget", () => {
    const addOnInput: AdvisorStrategyInput = { ...input, fixedStopLossPct: null, profile: { ...input.profile, capitalBudget: 1_500 }, addOnThresholdPct: 0.05, addOnMaxCount: 2, addOnCooldownTradingDays: 1, addOnAmount: 500 };
    const result = calculateAdvisorBacktest(points, addOnInput);
    const addOn = result.trades.find(trade => trade.reason === "add_on");
    expect(addOn?.signalDate).toBe("2020-01-06");
    expect(addOn?.executionDate).toBe("2020-01-07");
    expect(result.metrics.addOnCount).toBe(1);
    expect(result.metrics.totalContributed).toBe(1_500);
    expect(result.trades.filter(trade => trade.reason === "add_on")).toHaveLength(1);
  });
});
