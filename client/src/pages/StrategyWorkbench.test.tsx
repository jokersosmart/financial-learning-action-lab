// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { strategy: { preview: { useQuery: useQueryMock } } } }));
vi.mock("@/components/ResearchLearningTools", () => ({
  FieldLabel: ({ title }: { title: string }) => React.createElement("span", null, title),
  WorkspaceOnboardingTour: () => React.createElement("div", { "data-testid": "onboarding-tour" }, "新手導覽"),
  ResearchNotebook: () => React.createElement("div", { "data-testid": "research-notebook" }, "研究筆記"),
}));
import StrategyWorkbench from "./StrategyWorkbench";

const previewData = {
  input: { universeTickers: ["AAA", "BBB"], investmentCurrency: "USD", returnBasis: "price", rebalanceFrequency: "monthly", exitRule: "short_ma", shortMaWindow: 20 },
  universe: [{ ticker: "AAA", name: "Alpha Asset", exchangeName: "Test", quoteCurrency: "USD" }, { ticker: "BBB", name: "Beta Asset", exchangeName: "Test", quoteCurrency: "USD" }],
  strategy: {
    resolvedStartDate: "2020-01-02", dataAsOf: "2020-01-06",
    points: [{ date: "2020-01-02", value: 10000, returnPct: 0, drawdownPct: 0, holdingTicker: null, cashWeight: 1, isHighWaterMark: true }, { date: "2020-01-03", value: 11200, returnPct: .12, drawdownPct: 0, holdingTicker: "AAA", cashWeight: 0, isHighWaterMark: true }, { date: "2020-01-06", value: 11800, returnPct: .18, drawdownPct: 0, holdingTicker: "AAA", cashWeight: 0, isHighWaterMark: true }],
    signals: [{ date: "2020-01-02", ticker: "AAA", momentum: .14, smaShort: 105, smaLong: 100, trendEligible: true, rank: 1 }],
    trades: [{ signalDate: "2020-01-02", executionDate: "2020-01-03", ticker: "AAA", side: "BUY", price: 100, shares: 99.9, grossValue: 9990, cost: 10, reason: "monthly_rebalance" }],
    metrics: { endingValue: 11800, cumulativeReturn: .18, annualizedReturn: .18, maxDrawdown: -.06, maxDrawdownDate: "2020-01-03", highWaterDate: "2020-01-06", durationDays: 4, tradeCount: 1, winRate: null },
  },
  chartSeries: { AAA: [{ date: "2020-01-02", open: 98, high: 103, low: 96, close: 100 }, { date: "2020-01-03", open: 99, high: 106, low: 97, close: 104 }, { date: "2020-01-06", open: 104, high: 109, low: 102, close: 107 }], BBB: [{ date: "2020-01-02", open: 50, high: 52, low: 48, close: 51 }, { date: "2020-01-03", open: 51, high: 54, low: 50, close: 53 }] },
  benchmark: { ticker: "^GSPC", cumulativeReturn: .04 }, benchmarkWarning: null,
  dataQuality: { sourceName: "Test strategy source", coverageStart: "2020-01-02", coverageEnd: "2020-01-06", calculatorVersion: "test-strategy-v1", signalExecutionRule: "訊號延遲", universeWarning: "存活者偏誤警告", rawSnapshotStatus: "test snapshot" },
  disclosures: { historicalBacktest: true, informationLag: "訊號間隔揭露", transactionCost: "成本揭露", ruleConfiguration: "再平衡：月度。出場：收盤跌破 20 日均線後轉為現金。", survivorshipBias: "存活者偏誤揭露", overfitting: "樣本內揭露", taxesAndFx: "稅與匯率揭露" },
};

const quarterlyRebalancePreviewData = { ...previewData, input: { ...previewData.input, rebalanceFrequency: "quarterly", exitRule: "rebalance_only" }, strategy: { ...previewData.strategy, points: [{ date: "2020-01-02", value: 10000, returnPct: 0, drawdownPct: 0, holdingTicker: null, cashWeight: 1, isHighWaterMark: true }, { date: "2020-01-03", value: 9300, returnPct: -.07, drawdownPct: -.07, holdingTicker: null, cashWeight: 1, isHighWaterMark: false }], trades: [], metrics: { ...previewData.strategy.metrics, endingValue: 9300, cumulativeReturn: -.07, annualizedReturn: -.07, maxDrawdown: -.07, maxDrawdownDate: "2020-01-03", tradeCount: 0 } }, disclosures: { ...previewData.disclosures, ruleConfiguration: "再平衡：季度。出場：持有至下一個再平衡日。" } };

function setMotionPreference(matches: boolean) { Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn().mockImplementation(() => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() })) }); }

describe("StrategyWorkbench", () => {
  beforeEach(() => {
    setMotionPreference(false);
    useQueryMock.mockImplementation((input: { exitRule?: string }, options: { enabled?: boolean }) => ({ data: options.enabled ? (input.exitRule === "rebalance_only" ? quarterlyRebalancePreviewData : previewData) : undefined, isFetching: false, error: null }));
    class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

  it("shows the rule-first empty state before a backtest is submitted", () => {
    render(<StrategyWorkbench />);
    expect(screen.getByText("規則先於績效。")).toBeInTheDocument();
    expect(screen.getByText(/訊號日的下一個交易日成交/)).toBeInTheDocument();
  });

  it("provides a rule-first teaching example and blocks an invalid moving-average relationship", () => {
    render(<StrategyWorkbench />);

    expect(screen.getByRole("complementary", { name: /先用範例學會讀策略的新手操作指引/ })).toBeInTheDocument();
    expect(screen.getAllByText(/存活者偏誤/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("短均線"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("長均線"), { target: { value: "20" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/短均線必須小於長均線/);
    expect(screen.getByRole("button", { name: "重播這組策略" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /載入教學範例/ }));
    expect(screen.getByLabelText("短均線")).toHaveValue(20);
    expect(screen.getByLabelText("長均線")).toHaveValue(60);
    expect(screen.getByRole("button", { name: "重播這組策略" })).toBeEnabled();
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
    await waitFor(() => expect(useQueryMock).toHaveBeenLastCalledWith(expect.objectContaining({ universeTickers: ["AAA", "BBB"], transactionCostBps: 15, rebalanceFrequency: "quarterly", exitRule: "rebalance_only" }), expect.objectContaining({ enabled: true })));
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

  it("switches a selected strategy asset to OHLC candles with signal and execution markers", async () => {
    render(<StrategyWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "重播這組策略" }));
    await waitFor(() => expect(screen.getByText(/月度再平衡/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "K 棒" }));
    await waitFor(() => expect(screen.getByText("AAA 日線 K 棒與策略標記")).toBeInTheDocument());
    expect(screen.getAllByText(/2020-01-02 · 選股訊號 #1/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/2020-01-03 · 策略買進/).length).toBeGreaterThan(0);
  });

  it("refuses to draw a strategy candle chart if a selected asset lacks complete OHLC data", async () => {
    useQueryMock.mockImplementation((_: unknown, options: { enabled?: boolean }) => ({ data: options.enabled ? { ...previewData, chartSeries: { ...previewData.chartSeries, AAA: [{ date: "2020-01-02", close: 100 }] } } : undefined, isFetching: false, error: null }));
    render(<StrategyWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "重播這組策略" }));
    await waitFor(() => expect(screen.getByText(/月度再平衡/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "K 棒" }));
    expect(screen.getByText(/未回傳完整 OHLC/)).toBeInTheDocument();
  });
});
