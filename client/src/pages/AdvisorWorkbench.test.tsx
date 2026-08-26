// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { advisor: { preview: { useQuery: useQueryMock } } } }));
import AdvisorWorkbench from "./AdvisorWorkbench";

describe("AdvisorWorkbench", () => {
  beforeEach(() => {
    class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
  it("asks for capital constraints and clearly exposes risk exits", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    expect(screen.getByText(/資金先有條件/)).toBeInTheDocument();
    expect(screen.getByText("固定止損（%）")).toBeInTheDocument();
    expect(screen.getByText("固定止盈（%）")).toBeInTheDocument();
    expect(screen.getByText("移動停利（%）")).toBeInTheDocument();
    expect(screen.getByText("加碼回檔門檻（%）")).toBeInTheDocument();
    expect(screen.getByText("每次加碼金額")).toBeInTheDocument();
  });
  it("imports the documented JSON strategy fields into the visible rule summary", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    fireEvent.change(screen.getByPlaceholderText(/回檔策略/), { target: { value: JSON.stringify({ name: "導入策略", version: "2.0", entry: { type: "drawdown", windowTradingDays: 30, thresholdPct: .08 }, addOn: { thresholdPct: .1, maxAdds: 2, minGapTradingDays: 15, amount: 800 }, exits: { fixedStopLossPct: .12, fixedTakeProfitPct: .2 }, priority: ["stop_loss", "take_profit"] }) } });
    fireEvent.click(screen.getByRole("button", { name: "讀取規則" }));
    expect(screen.getByText("30 日回檔 8% 進場")).toBeInTheDocument();
    expect(screen.getByText("止損 12%")).toBeInTheDocument();
    expect(screen.getByText("止盈 20%")).toBeInTheDocument();
    expect(screen.getByText("回檔成本 10% 加碼，最多 2 次")).toBeInTheDocument();
  });
  it("switches to an OHLC candle layer with entry, add-on, and exit markers", () => {
    useQueryMock.mockReturnValue({ data: {
      asset: { ticker: "AAPL", name: "Apple Inc.", quoteCurrency: "USD" },
      input: { strategyName: "加碼規則", strategyVersion: "1.1", profile: { maxTolerableDrawdownPct: .25, holdingHorizon: "three_to_seven", capitalPurpose: "long_term" }, exitPriority: ["stop_loss"] },
      backtest: { resolvedStartDate: "2020-01-02", dataAsOf: "2020-01-04", metrics: { endingValue: 1600, totalContributed: 1500, profitLoss: 100, profitLossPct: .067, maxDrawdown: -.1, maxDrawdownDate: "2020-01-03", exitReason: "stop_loss", exitDate: "2020-01-04", riskBudget: 20, addOnCount: 1 }, points: [{ date: "2020-01-02", value: 1000, close: 100, open: 98, high: 103, low: 96 }, { date: "2020-01-03", value: 1400, close: 90, open: 98, high: 99, low: 88 }, { date: "2020-01-04", value: 1600, close: 105, open: 91, high: 107, low: 90 }], trades: [{ side: "BUY", reason: "entry", executionDate: "2020-01-02", signalDate: null, grossValue: 1000, triggerDescription: "開始日進場" }, { side: "BUY", reason: "add_on", executionDate: "2020-01-03", signalDate: "2020-01-02", grossValue: 500, triggerDescription: "加碼" }, { side: "SELL", reason: "stop_loss", executionDate: "2020-01-04", signalDate: "2020-01-03", grossValue: 1600, triggerDescription: "止損" }] },
      dataQuality: { sourceName: "test", alignmentRule: "t-1 / t", calculatorVersion: "v1" }, disclosures: { historicalBacktest: true },
    }, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "K 棒" }));
    expect(screen.getByText("日線 K 棒與策略標記")).toBeInTheDocument();
    expect(screen.getAllByText(/2020-01-03 · 加碼/)).toHaveLength(2);
  });
});
