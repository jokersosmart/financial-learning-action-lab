import { describe, expect, it } from "vitest";
import { calculateContributionPlan, type ContributionPlanInput } from "../shared/contribution";
import type { MarketPoint } from "../shared/simulation";

const series: MarketPoint[] = Array.from({ length: 130 }, (_, index) => {
  const date = new Date(Date.UTC(2020, 0, 2 + index)).toISOString().slice(0, 10);
  const close = 100 + index;
  return { date, open: close - 1, high: close + 2, low: close - 2, close, adjustedClose: close };
});

const baseInput: ContributionPlanInput = {
  ticker: "TEST", startDate: "2020-01-02", initialAmount: 1000, contributionMode: "lump_sum", contributionAmount: 500, dcaFrequency: "monthly", dcaPeriods: 3, eventRule: "specified_dates", eventThresholdPct: 0.1, eventWindow: 20, eventDates: ["2020-01-10"], maxEventContributions: 2, cooldownTradingDays: 0, investmentCurrency: "USD", returnBasis: "price", transactionCostBps: 10, allowFractionalShares: true,
};

describe("contribution plan", () => {
  it("keeps lump sum to one cash-flow batch and reports profit-loss ratio", () => {
    const result = calculateContributionPlan(series, baseInput);
    expect(result.batches).toHaveLength(1);
    expect(result.metrics.totalContributions).toBeGreaterThan(999);
    expect(result.metrics.profitLossPct).toBeGreaterThan(0);
    expect(result.metrics.profitableBatchRatio).toBe(1);
  });

  it("adds scheduled contributions on later valid trading dates", () => {
    const result = calculateContributionPlan(series, { ...baseInput, contributionMode: "dca" });
    expect(result.batches.filter(batch => batch.source === "dca")).toHaveLength(2);
    expect(result.metrics.totalContributions).toBeGreaterThan(baseInput.initialAmount);
  });

  it("executes an event contribution strictly after its signal date", () => {
    const result = calculateContributionPlan(series, { ...baseInput, contributionMode: "event" });
    const eventBatch = result.batches.find(batch => batch.source === "event");
    expect(eventBatch?.signalDate).toBe("2020-01-10");
    expect(eventBatch?.executionDate > (eventBatch?.signalDate ?? "")).toBe(true);
  });
});
