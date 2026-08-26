import { describe, expect, it } from "vitest";
import { calculateBenchmarkReturn, calculateSimulation, resolvePurchaseIndex } from "../shared/simulation";

const marketPoints = [
  { date: "2020-01-02", close: 100, adjustedClose: 100 },
  { date: "2020-01-03", close: 110, adjustedClose: 110 },
  { date: "2020-01-06", close: 55, adjustedClose: 55 },
  { date: "2020-01-07", close: 60, adjustedClose: 60 },
];

describe("historical simulation engine", () => {
  it("aligns a non-trading date to the next available market day", () => {
    expect(resolvePurchaseIndex(marketPoints, "2020-01-01")).toBe(0);
  });

  it("does not double count a split when provider closing prices are already split-normalized", () => {
    const result = calculateSimulation(
      [
        { date: "2020-01-02", close: 50, adjustedClose: 50 },
        { date: "2020-01-03", close: 55, adjustedClose: 55 },
        { date: "2020-01-06", close: 55, adjustedClose: 55 },
        { date: "2020-01-07", close: 60, adjustedClose: 60 },
      ],
      {
        ticker: "TEST",
        purchaseDate: "2020-01-02",
        initialAmount: 1_000,
        investmentCurrency: "USD",
        returnBasis: "price",
        transactionCostBps: 0,
        allowFractionalShares: true,
      },
      [{ date: "2020-01-06", type: "split", splitFrom: 1, splitTo: 2, label: "拆股 1:2" }]
    );

    expect(result.metrics.sharesPurchased).toBe(20);
    expect(result.points[2].value).toBe(1_100);
    expect(result.metrics.endingValue).toBe(1_200);
  });

  it("uses adjusted-close ratio for the selected total-return proxy", () => {
    const result = calculateSimulation(
      [
        { date: "2020-01-02", close: 100, adjustedClose: 100 },
        { date: "2021-01-02", close: 105, adjustedClose: 115 },
      ],
      {
        ticker: "TEST",
        purchaseDate: "2020-01-02",
        initialAmount: 1_000,
        investmentCurrency: "USD",
        returnBasis: "total_return",
        transactionCostBps: 0,
        allowFractionalShares: true,
      }
    );

    expect(result.metrics.endingValue).toBe(1_150);
    expect(result.metrics.cumulativeReturn).toBeCloseTo(0.15, 8);
  });

  it("calculates comparable benchmark return using the same resolved date window", () => {
    const benchmark = calculateBenchmarkReturn(marketPoints, "2020-01-01", "2020-01-07", "price");
    expect(benchmark?.resolvedPurchaseDate).toBe("2020-01-02");
    expect(benchmark?.cumulativeReturn).toBeCloseTo(-0.4, 8);
  });
});
