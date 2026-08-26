// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock("@/lib/trpc", () => ({
  trpc: { strategy: { preview: { useQuery: useQueryMock } } },
}));

import StrategyWorkbench from "./StrategyWorkbench";

const previewData = {
  input: { universeTickers: ["AAA", "BBB"], investmentCurrency: "USD", returnBasis: "price", rebalanceFrequency: "monthly", exitRule: "short_ma", shortMaWindow: 20 },
  universe: [],
  strategy: {
    resolvedStartDate: "2020-01-02",
    dataAsOf: "2020-01-06",
    points: [
      { date: "2020-01-02", value: 10000, returnPct: 0, drawdownPct: 0, holdingTicker: null, cashWeight: 1, isHighWaterMark: true },
      { date: "2020-01-03", value: 11200, returnPct: 0.12, drawdownPct: 0, holdingTicker: "AAA", cashWeight: 0, isHighWaterMark: true },
      { date: "2020-01-06", value: 11800, returnPct: 0.18, drawdownPct: 0, holdingTicker: "AAA", cashWeight: 0, isHighWaterMark: true },
    ],
    signals: [{ date: "2020-01-02", ticker: "AAA", momentum: 0.14, smaShort: 105, smaLong: 100, trendEligible: true, rank: 1 }],
    trades: [{ signalDate: "2020-01-02", executionDate: "2020-01-03", ticker: "AAA", side: "BUY", price: 100, shares: 99.9, grossValue: 9990, cost: 10, reason: "monthly_rebalance" }],
    metrics: { endingValue: 11800, cumulativeReturn: 0.18, annualizedReturn: 0.18, maxDrawdown: -0.06, maxDrawdownDate: "2020-01-03", highWaterDate: "2020-01-06", durationDays: 4, tradeCount: 1, winRate: null },
  },
  benchmark: { ticker: "^GSPC", cumulativeReturn: 0.04 },
  benchmarkWarning: null,
  dataQuality: { sourceName: "Test strategy source", coverageStart: "2020-01-02", coverageEnd: "2020-01-06", calculatorVersion: "test-strategy-v1", signalExecutionRule: "訊號延遲", universeWarning: "存活者偏誤警告", rawSnapshotStatus: "test snapshot" },
  disclosures: { historicalBacktest: true, informationLag: "訊號間隔揭露", transactionCost: "成本揭露", ruleConfiguration: "再平衡：月度。出場：收盤跌破 20 日均線後轉為現金。", survivorshipBias: "存活者偏誤揭露", overfitting: "樣本內揭露", taxesAndFx: "稅與匯率揭露" },
};

const quarterlyRebalancePreviewData = {
  ...previewData,
  input: { ...previewData.input, rebalanceFrequency: "quarterly", exitRule: "rebalance_only" },
  strategy: {
    ...previewData.strategy,
    points: [
      { date: "2020-01-02", value: 10000, returnPct: 0, drawdownPct: 0, holdingTicker: null, cashWeight: 1, isHighWaterMark: true },
      { date: "2020-01-03", value: 9300, returnPct: -0.07, drawdownPct: -0.07, holdingTicker: null, cashWeight: 1, isHighWaterMark: false },
    ],
    trades: [],
    metrics: { ...previewData.strategy.metrics, endingValue: 9300, cumulativeReturn: -0.07, annualizedReturn: -0.07, maxDrawdown: -0.07, maxDrawdownDate: "2020-01-03", tradeCount: 0 },
  },
  disclosures: { ...previewData.disclosures, ruleConfiguration: "再平衡：季度。出場：持有至下一個再平衡日。" },
};

function setMotionPreference(matches: boolean) {
  Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn().mockImplementation(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
}

describe("StrategyWorkbench", () => {
  beforeEach(() => {
    setMotionPreference(false);
    useQueryMock.mockImplementation((input: { exitRule?: string }, options: { enabled?: boolean }) => ({
      data: options.enabled ? (input.exitRule === "rebalance_only" ? quarterlyRebalancePreviewData : previewData) : undefined,
      isFetching: false,
      error: null,
    }));
    class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });

  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

  it("shows the rule-first empty state before a backtest is submitted", () => {
    render(<StrategyWorkbench />);
    expect(screen.getByText("規則先於績效。")).toBeInTheDocument();
    expect(screen.getByText(/訊號日的下一個交易日成交/)).toBeInTheDocument();
  });

  it("renders the monthly short-average rule with its own result title and disclosure", async () => {
    render(<StrategyWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "重播這組策略" }));

    await waitFor(() => expect(screen.getByText(/月度再平衡/)).toBeInTheDocument());
    expect(screen.getByText(/跌破 20 日均線轉現金/)).toBeInTheDocument();
    expect(screen.getByText("再平衡：月度。出場：收盤跌破 20 日均線後轉為現金。")).toBeInTheDocument();
    expect(screen.getAllByText("US$11,800").length).toBeGreaterThan(0);
    expect(screen.getByText("1 筆")).toBeInTheDocument();
  });

  it("renders a different quarterly rebalance-only result when the rules change", async () => {
    render(<StrategyWorkbench />);
    fireEvent.change(screen.getByLabelText(/股票池/), { target: { value: "AAA, BBB" } });
    fireEvent.change(screen.getByLabelText(/單次成本/), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("再平衡頻率"), { target: { value: "quarterly" } });
    fireEvent.change(screen.getByLabelText("出場規則"), { target: { value: "rebalance_only" } });
    fireEvent.click(screen.getByRole("button", { name: "重播這組策略" }));

    await waitFor(() => expect(useQueryMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ universeTickers: ["AAA", "BBB"], transactionCostBps: 15, rebalanceFrequency: "quarterly", exitRule: "rebalance_only" }),
      expect.objectContaining({ enabled: true })
    ));
    expect(screen.getAllByText("歷史策略回測").length).toBeGreaterThan(0);
    expect(screen.getByText(/過去績效不代表未來/)).toBeInTheDocument();
    expect(screen.getByText("存活者偏誤揭露")).toBeInTheDocument();
    expect(screen.getByText("再平衡：季度。出場：持有至下一個再平衡日。")).toBeInTheDocument();
    expect(screen.getByText(/季度再平衡/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "暫停" }));
    fireEvent.change(screen.getByLabelText("策略重播進度"), { target: { value: "1" } });
    expect(screen.getAllByText("US$9,300").length).toBeGreaterThan(0);
    expect(screen.getByText("0 筆")).toBeInTheDocument();
  });
});
