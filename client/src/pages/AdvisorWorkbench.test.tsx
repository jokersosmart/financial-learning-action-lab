// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { advisor: { preview: { useQuery: useQueryMock } } } }));
vi.mock("@/components/ResearchLearningTools", () => ({
  FieldLabel: ({ title }: { title: string }) => React.createElement("span", null, title),
  WorkspaceOnboardingTour: () => React.createElement("div", { "data-testid": "onboarding-tour" }, "新手導覽"),
  ResearchNotebook: () => React.createElement("div", { "data-testid": "research-notebook" }, "研究筆記"),
}));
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
  it("provides an explainable example and blocks an invalid drawdown constraint", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    expect(screen.getByRole("complementary", { name: /第一次設定策略，先把風險寫成規則的新手操作指引/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("可承受回撤（%）"), { target: { value: "2" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/可承受回撤須在 5%–80% 間/);
    expect(screen.getByRole("button", { name: "執行策略回測" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /載入教學範例/ }));
    expect(screen.getByLabelText("可承受回撤（%）")).toHaveValue(25);
    expect(screen.getByRole("button", { name: "執行策略回測" })).toBeEnabled();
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
      input: { strategyName: "加碼規則", strategyVersion: "1.1", profile: { maxTolerableDrawdownPct: .25, holdingHorizon: "three_to_seven", capitalPurpose: "long_term" }, fixedStopLossPct: .12, fixedTakeProfitPct: .25, trailingStopPct: .1, exitPriority: ["stop_loss"] },
      backtest: { resolvedStartDate: "2020-01-02", dataAsOf: "2020-01-04", metrics: { endingValue: 1600, totalContributed: 1500, profitLoss: 100, profitLossPct: .067, maxDrawdown: -.1, maxDrawdownDate: "2020-01-03", exitReason: "stop_loss", exitDate: "2020-01-04", riskBudget: 20, addOnCount: 1 }, points: [{ date: "2020-01-02", value: 1000, close: 100, open: 98, high: 103, low: 96 }, { date: "2020-01-03", value: 1400, close: 90, open: 98, high: 99, low: 88 }, { date: "2020-01-04", value: 1600, close: 105, open: 91, high: 107, low: 90 }], trades: [{ side: "BUY", reason: "entry", executionDate: "2020-01-02", signalDate: null, price: 100, shares: 10, grossValue: 1000, triggerDescription: "開始日進場" }, { side: "BUY", reason: "add_on", executionDate: "2020-01-03", signalDate: "2020-01-02", price: 90, shares: 5.55, grossValue: 500, triggerDescription: "平均成本回檔加碼" }, { side: "SELL", reason: "stop_loss", executionDate: "2020-01-04", signalDate: "2020-01-03", price: 105, shares: 15.55, grossValue: 1600, triggerDescription: "固定止損觸發" }] },
      dataQuality: { sourceName: "test", alignmentRule: "t-1 / t", calculatorVersion: "v1" }, disclosures: { historicalBacktest: true },
    }, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "K 棒" }));
    expect(screen.getByText("日線 K 棒與策略標記")).toBeInTheDocument();
    expect(screen.getAllByText(/2020-01-03 · 加碼/).length).toBeGreaterThan(0);
    fireEvent.focus(screen.getByRole("button", { name: "2020-01-03，加碼" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("平均成本回檔加碼");
    expect(screen.getByRole("tooltip")).toHaveTextContent("訊號日");
    expect(screen.getByRole("tooltip")).toHaveTextContent("成交價");
    fireEvent.focus(screen.getByRole("button", { name: /固定止損，價格 105/ }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("歷史回測的實際出場成交價");
    expect(screen.getByRole("button", { name: /固定止損，價格 88/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /固定止盈，價格 125/ })).toBeInTheDocument();
    fireEvent.focus(screen.getByRole("button", { name: /移動停利起點，價格 90/ }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("真正觸發門檻會依持有期間最高價上移");

    const tradesBeforeSort = screen.getAllByText(/2020-01-03 · 加碼/).map(node => node.textContent);
    const endingValueBeforeSort = screen.getAllByText("US$1,600")[0]?.textContent;
    const contributedBeforeSort = screen.getAllByText("US$1,500")[0]?.textContent;
    const sortModes = [
      { value: "time", summary: "未完成持倉" },
      { value: "pnl", summary: "交易結果" },
      { value: "return", summary: "報酬率" },
      { value: "drawdown", summary: "最大回撤" },
    ];
    sortModes.forEach(({ value, summary }) => {
      fireEvent.change(screen.getByLabelText("策略事件書籤排序"), { target: { value } });
      expect(screen.getAllByRole("button", { name: /出場 · 固定止損 · 2020-01-04/ }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("button", { name: /跳轉至/ }).some(button => button.textContent?.includes(summary))).toBe(true);
      expect(screen.getAllByText(/2020-01-03 · 加碼/).map(node => node.textContent)).toEqual(tradesBeforeSort);
      expect(screen.getAllByText("US$1,600")[0]?.textContent).toBe(endingValueBeforeSort);
      expect(screen.getAllByText("US$1,500")[0]?.textContent).toBe(contributedBeforeSort);
    });
  });
});
