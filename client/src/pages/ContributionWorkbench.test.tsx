// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { contribution: { preview: { useQuery: useQueryMock } } } }));
vi.mock("@/components/ResearchLearningTools", () => ({
  FieldLabel: ({ title }: { title: string }) => React.createElement("span", null, title),
  WorkspaceOnboardingTour: () => React.createElement("div", { "data-testid": "onboarding-tour" }, "新手導覽"),
  ResearchNotebook: () => React.createElement("div", { "data-testid": "research-notebook" }, "研究筆記"),
}));
import ContributionWorkbench from "./ContributionWorkbench";

const result = {
  asset: { ticker: "AAPL", name: "Apple Inc.", quoteCurrency: "USD" }, returnBasisLabel: "價格報酬（不含股利再投資）",
  plan: { resolvedStartDate: "2020-01-02", dataAsOf: "2020-02-02", points: [{ date: "2020-01-02", value: 1000, contributedCapital: 1000, price: 100, open: 98, high: 103, low: 96 }, { date: "2020-02-02", value: 1700, contributedCapital: 1500, price: 110, open: 101, high: 112, low: 99 }], batches: [{ executionDate: "2020-01-02", source: "initial", profitLossPct: .2, triggerLabel: "首筆投入", plannedAmount: 1000, signalDate: null }], skippedSchedules: [], metrics: { endingValue: 1700, profitLoss: 200, profitLossPct: .13, totalContributions: 1500, executedContributionCount: 2, profitableBatchCount: 1, losingBatchCount: 1, profitableBatchRatio: .5, moneyWeightedAnnualReturn: .1, maxDrawdown: -.1 } },
  comparison: { continuousContributionEndingValue: 1700, noAdditionalContributionEndingValue: 1200, additionalCapital: 500 }, dataQuality: { sourceName: "test", alignmentRule: "next day", calculatorVersion: "v1" }, disclosures: { historicalContributionPlan: true, comparison: "test" },
};

describe("ContributionWorkbench", () => {
  beforeEach(() => {
    class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
  it("shows the three distinct contribution modes before a run", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<ContributionWorkbench />);
    expect(screen.getByRole("option", { name: "一次性投入" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "定期定額" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "特定事件投入" })).toBeInTheDocument();
    expect(screen.getByText("投資結果，先拆回現金流。 ".trim())).toBeInTheDocument();
  });
  it("explains the cash-flow example and blocks a zero contribution amount", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<ContributionWorkbench />);
    expect(screen.getByRole("complementary", { name: /先分清本金、規則與報酬的新手操作指引/ })).toBeInTheDocument();
    expect(screen.getAllByText("改動後會怎樣：").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("首筆金額"), { target: { value: "0" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/首筆金額必須至少為 1/);
    expect(screen.getByRole("button", { name: "重播投入計畫" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /載入教學範例/ }));
    expect(screen.getByLabelText("首筆金額")).toHaveValue(10000);
    expect(screen.getByRole("button", { name: "重播投入計畫" })).toBeEnabled();
  });
  it("displays continuous and no-additional-contribution values separately", () => {
    useQueryMock.mockReturnValue({ data: result, isFetching: false, error: null });
    render(<ContributionWorkbench />);
    expect(screen.getByText("持續投入期末價值")).toBeInTheDocument();
    expect(screen.getByText(/只首筆投入：US\$1,200/)).toBeInTheDocument();
    expect(screen.getByText("資產價值與累積投入")).toBeInTheDocument();
  });
  it("switches to the OHLC candle layer and keeps contribution markers traceable", () => {
    useQueryMock.mockReturnValue({ data: result, isFetching: false, error: null });
    render(<ContributionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "K 棒" }));
    expect(screen.getByText("日線 K 棒與投入標記")).toBeInTheDocument();
    expect(screen.getAllByText(/2020-01-02 · 首筆投入/).length).toBeGreaterThan(0);
  });
});
