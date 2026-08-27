// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    simulation: {
      preview: {
        useQuery: useQueryMock,
      },
    },
  },
}));

vi.mock("@/components/ResearchLearningTools", () => ({
  FieldLabel: ({ title }: { title: string }) => React.createElement("span", null, title),
  WorkspaceOnboardingTour: () => React.createElement("div", { "data-testid": "onboarding-tour" }, "新手導覽"),
  ResearchNotebook: () => React.createElement("div", { "data-testid": "research-notebook" }, "研究筆記"),
}));

import Home from "./Home";

const previewData = {
  asset: { ticker: "AAPL", name: "Apple Inc.", quoteCurrency: "USD", exchangeName: "NMS" },
  input: {},
  returnBasisLabel: "價格報酬（不含股利再投資）",
  simulation: {
    resolvedPurchaseDate: "2010-01-04",
    points: [
      { date: "2010-01-04", value: 10000, returnPct: 0, drawdownPct: 0, close: 10, adjustedClose: 10, isHighWaterMark: true },
      { date: "2010-01-05", value: 11000, returnPct: 0.1, drawdownPct: 0, close: 11, adjustedClose: 11, isHighWaterMark: true },
      { date: "2010-01-06", value: 12000, returnPct: 0.2, drawdownPct: 0, close: 12, adjustedClose: 12, isHighWaterMark: true },
    ],
    metrics: {
      sharesPurchased: 1000,
      entryPrice: 10,
      endingValue: 12000,
      cumulativeReturn: 0.2,
      annualizedReturn: 0.2,
      maxDrawdown: -0.08,
      maxDrawdownDate: "2010-01-05",
      highWaterDate: "2010-01-06",
      durationDays: 2,
    },
  },
  benchmark: { ticker: "^GSPC", resolvedPurchaseDate: "2010-01-04", dataAsOf: "2010-01-06", cumulativeReturn: 0.04 },
  benchmarkWarning: null,
  corporateActions: [],
  dataQuality: {
    sourceName: "Test market source",
    dataPulledAt: "2026-08-26T00:00:00.000Z",
    coverageStart: "2010-01-04",
    coverageEnd: "2010-01-06",
    dataAsOf: "2010-01-06",
    resolvedPurchaseDate: "2010-01-04",
    alignmentRule: "輸入日為有效交易日",
    missingObservationCount: 0,
    longestGapDays: 1,
    calculatorVersion: "test-v1",
    rawSnapshotStatus: "test snapshot",
  },
  disclosures: {
    historicalCounterfactual: true,
    priceReturn: "價格報酬披露",
    totalReturn: "總報酬披露",
    splits: "拆股披露",
    transactionCost: "成本披露",
    tax: "稅務披露",
    fx: "匯率披露",
    gapHandling: "缺口披露",
  },
};

const ohlcPreviewData = {
  ...previewData,
  simulation: {
    ...previewData.simulation,
    points: previewData.simulation.points.map((point, index) => ({ ...point, open: 10 + index, high: 12 + index, low: 9 + index })),
  },
};

function setMotionPreference(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches,
      media: "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("Historical Investment Visualizer Home", () => {
  beforeEach(() => {
    setMotionPreference(false);
    useQueryMock.mockImplementation((input: { returnBasis?: string }) => ({
      data: input.returnBasis === "total_return"
        ? {
            ...previewData,
            returnBasisLabel: "股利再投資總報酬代理（adjusted close）",
            disclosures: { ...previewData.disclosures, priceReturn: "未選用", totalReturn: "總報酬披露：含 adjusted close 代理" },
          }
        : previewData,
      isFetching: false,
      error: null,
    }));
    class ResizeObserverMock {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows a clearly labeled non-market animation preview before a scenario is submitted", () => {
    useQueryMock.mockReturnValueOnce({ data: undefined, isFetching: false, error: null });
    render(<Home />);

    expect(screen.getByText("非市場資料／非績效")).toBeInTheDocument();
    expect(screen.getByText("ANIMATION PREVIEW")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /選股、趨勢與策略回測/ })).toHaveAttribute("href", "/strategy");
    expect(screen.getByRole("link", { name: /一次性、定期與事件投入/ })).toHaveAttribute("href", "/contributions");
    expect(screen.getByRole("link", { name: /資金條件、止損與出場規則/ })).toHaveAttribute("href", "/advisor");
  });

  it("explains the default scenario and blocks an invalid amount before starting a historical query", () => {
    render(<Home />);

    expect(screen.getByRole("complementary", { name: /第一次操作，先理解這四個數字的新手操作指引/ })).toBeInTheDocument();
    expect(screen.getAllByText("改動後會怎樣：").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("初始投入金額"), { target: { value: "0" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/一次投入金額必須至少為 1/);
    expect(screen.getByRole("button", { name: "開始重播歷史路徑" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /載入教學範例/ }));
    expect(screen.getByLabelText("初始投入金額")).toHaveValue(10000);
    expect(screen.getByRole("button", { name: "開始重播歷史路徑" })).toBeEnabled();
  });

  it("switches from net value to validated OHLC candlesticks when the source provides a complete candle", async () => {
    useQueryMock.mockImplementation(() => ({ data: ohlcPreviewData, isFetching: false, error: null }));
    render(<Home />);
    fireEvent.click(screen.getByLabelText("降低動態效果"));
    await waitFor(() => expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "K 棒" }));
    expect(screen.getByRole("img", { name: /日線 K 棒圖/ })).toBeInTheDocument();
  });

  it("allows pausing playback and updates the current KPI when the timeline slider changes", async () => {
    render(<Home />);

    await waitFor(() => expect(screen.getByRole("button", { name: "暫停" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "暫停" }));
    expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("重播進度"), { target: { value: "1" } });
    expect(screen.getByText("US$11,000")).toBeInTheDocument();
    expect(screen.getByText(/10.0% · 2010年1月5日/)).toBeInTheDocument();
  });

  it("jumps to the final point when reduced motion is enabled", async () => {
    render(<Home />);
    fireEvent.click(screen.getByLabelText("降低動態效果"));

    await waitFor(() => expect(screen.getByRole("button", { name: "播放" })).toBeInTheDocument());
    expect(screen.getAllByText("US$12,000").length).toBeGreaterThan(0);
    expect(screen.getByText(/20.0% · 2010年1月6日/)).toBeInTheDocument();
  });

  it("submits the selected total-return basis in the simulation query", async () => {
    render(<Home />);
    fireEvent.click(screen.getByLabelText(/股利再投資總報酬/));
    fireEvent.click(screen.getByRole("button", { name: "開始重播歷史路徑" }));

    await waitFor(() => expect(useQueryMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ returnBasis: "total_return" }),
      expect.objectContaining({ enabled: true })
    ));
    await waitFor(() => {
      expect(screen.getByText(/股利再投資總報酬代理（adjusted close）/)).toBeInTheDocument();
      expect(screen.getByText("總報酬披露：含 adjusted close 代理")).toBeInTheDocument();
    });
  });
});
