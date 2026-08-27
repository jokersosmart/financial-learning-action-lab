// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TOOLTIP_COLLISION_PADDING } from "@/components/ui/tooltip";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.stubGlobal("ResizeObserver", ResizeObserverMock);

const { assistMutateMock, mutationState, screenQueryMock } = vi.hoisted(() => ({ assistMutateMock: vi.fn(), mutationState: { error: null as Error | null }, screenQueryMock: vi.fn() }));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    selection: {
      assist: { useMutation: () => ({ mutateAsync: assistMutateMock, isPending: false, data: undefined, error: mutationState.error }) },
      screen: { useQuery: screenQueryMock },
    },
  },
}));
vi.mock("@/components/ResearchLearningTools", () => ({
  FieldLabel: ({ title }: { title: string }) => React.createElement("span", null, title),
  WorkspaceOnboardingTour: () => React.createElement("div", { "data-testid": "onboarding-tour" }, "新手導覽"),
  ResearchNotebook: () => React.createElement("div", { "data-testid": "research-notebook" }, "研究筆記"),
}));

import SelectionWorkbench, { buildDemoComparisonReportSvg, buildDemoComparisonShareHash, buildDemoSelectionCsv, buildDemoSparklineSeries, DEMO_COMPARISON_UNDO_MS, DEMO_EXPORT_NOTE_LIMIT, DEMO_EXPORT_TITLE_LIMIT, DEMO_EXPORT_WATERMARK_LIMIT, DEMO_TOOLTIP_DELAY_MS, DEMO_WATERMARK_OPACITY_MAX, DEMO_WATERMARK_OPACITY_MIN, DEMO_WATERMARK_PREFERENCES_KEY, getDemoComparisonMeanDifference, getDemoSyntheticMarketBaselineDifference, parseDemoComparisonShareHash } from "./SelectionWorkbench";

const candidateData = {
  dataAsOf: "2026-08-20",
  warning: "候選僅來自明示的現存研究池。",
  candidates: [
    { ticker: "AAPL", name: "Apple Inc.", quoteCurrency: "USD", market: "us", lastDate: "2026-08-20", lastClose: 220, momentum60d: .15, aboveLongMa: true, averageVolume20d: 1_000_000, passed: true, reasons: ["60 日動能 15.0%"], dataWarning: null },
    { ticker: "MSFT", name: "Microsoft", quoteCurrency: "USD", market: "us", lastDate: "2026-08-20", lastClose: 300, momentum60d: -.03, aboveLongMa: false, averageVolume20d: 1_000_000, passed: false, reasons: ["收盤價低於 60 日均線"], dataWarning: null },
  ],
};

describe("guided selection workbench", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/selection");
    mutationState.error = null;
    screenQueryMock.mockReturnValue({ data: candidateData, isFetching: false, error: null });
    assistMutateMock.mockResolvedValue({ market: "tw", instrument: "stock", explicitTickers: ["2330.TW"], unresolvedTerms: [], suggestedFilters: {}, clarification: "已僅保留明確代號。" });
  });
  afterEach(() => { cleanup(); window.history.replaceState({}, "", "/selection"); vi.clearAllMocks(); });

  it("uses click-first market and instrument choices and blocks futures screening", () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /臺股/ }));
    fireEvent.click(screen.getByRole("button", { name: /單純期貨/ }));
    expect(screen.getByText(/目前先停止金額型篩選與回測/)).toBeInTheDocument();
  });

  it("lets a user screen a supplied research pool, select a candidate, and hand it to the strategy backtest", async () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
    fireEvent.click(screen.getByRole("button", { name: "清除示範並開始研究" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /研究池代號/ })).toBeInTheDocument(), { timeout: 700 });
    fireEvent.change(screen.getByRole("textbox", { name: /研究池代號/ }), { target: { value: "AAPL, MSFT" } });
    expect(screen.getByText(/資料截止日：2026-08-20/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /AAPL/ }));
    expect(screen.getByText("已選 1 檔研究標的")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /帶入策略回測/ })).toHaveAttribute("href", "/strategy?tickers=AAPL&currency=USD");
  });

  it("uses AI assistance only on demand and keeps its result visible for review", async () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /自選＋AI 協助/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /代號或描述/ }), { target: { value: "研究 2330.TW" } });
    fireEvent.click(screen.getByRole("button", { name: /以 AI 整理輸入/ }));
    await waitFor(() => expect(screen.getByText("AI 轉譯結果")).toBeInTheDocument());
    expect(screen.getByText("明確代號：2330.TW")).toBeInTheDocument();
    expect(assistMutateMock).toHaveBeenCalledWith({ intent: "研究 2330.TW" });
  });

  it("loads a clearly labelled interactive demo without enabling a market-data handoff", async () => {
    render(<SelectionWorkbench />);
    expect(screen.getByText("可互動示範已載入")).toBeInTheDocument();
    expect(screen.getAllByText(/合成示範資料/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("SIM-US-A")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /預覽帶入策略回測/ })).toBeDisabled();
    fireEvent.change(screen.getByRole("spinbutton", { name: /最小 60 日動能/ }), { target: { value: "20" } });
    expect(screen.queryByText(/已勾選 1 檔示範候選/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
    fireEvent.click(screen.getByRole("button", { name: "清除示範並開始研究" }));
    await waitFor(() => expect(screen.queryByText("可互動示範已載入")).not.toBeInTheDocument(), { timeout: 700 });
    expect(screen.getByText(/先輸入一組你定義的研究池/)).toBeInTheDocument();
  });

  it("explains each demo candidate's pass or fail reasons in a focusable tooltip", async () => {
    render(<SelectionWorkbench />);
    expect(DEMO_TOOLTIP_DELAY_MS).toBe(240);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByText("SIM-US-A 的條件理由").length).toBeGreaterThan(0));
    expect(screen.getAllByText(/60 日動能/).length).toBeGreaterThan(1);
    expect(screen.getAllByText("符合").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".value-met").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".value-met svg[aria-hidden='true']").length).toBeGreaterThan(0);
    expect(TOOLTIP_COLLISION_PADDING).toBe(12);
    expect(screen.getAllByText(/僅用來說明規則判定/).length).toBeGreaterThan(0);
  });

  it("adds demo candidates to a three-item comparison tray and renders synthetic sparklines", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    expect(screen.getByRole("region", { name: "示範候選比較卡" })).toHaveTextContent("並排比較 1/3");
    expect(screen.getAllByLabelText("SIM-US-A 合成示範趨勢，非市場資料").length).toBeGreaterThan(0);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-B 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    expect(screen.getByRole("region", { name: "示範候選比較卡" })).toHaveTextContent("並排比較 2/3");
  });

  it("supports accessible comparison ordering and highlights the largest synthetic difference", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-B 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    const board = screen.getByRole("region", { name: "示範候選比較卡" });
    expect(board.querySelectorAll('article[draggable="true"]')).toHaveLength(2);
    expect(board).toHaveTextContent("相對差異最大：");
    expect(board.querySelectorAll(".largest-difference").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "將 SIM-US-B 往前排列" }));
    expect(board.textContent!.indexOf("SIM-US-B")).toBeLessThan(board.textContent!.indexOf("SIM-US-A"));
  });

  it("lets a user choose a synthetic comparison metric, shows a drag target, and clears the comparison", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-B 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    const board = screen.getByRole("region", { name: "示範候選比較卡" });
    fireEvent.change(screen.getByLabelText("高亮指標"), { target: { value: "price" } });
    expect(board).toHaveTextContent("自訂高亮：示範價格");
    const cards = board.querySelectorAll('article[draggable="true"]');
    fireEvent.dragStart(cards[0]!);
    fireEvent.dragEnter(cards[1]!);
    expect(cards[0]).toHaveClass("is-dragging");
    expect(cards[1]).toHaveClass("is-drop-target");
    fireEvent.dragEnd(cards[0]!);
    fireEvent.click(screen.getByRole("button", { name: "一鍵清空" }));
    expect(screen.queryByRole("region", { name: "示範候選比較卡" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("比較清單已清空");
    expect(DEMO_COMPARISON_UNDO_MS).toBe(5000);
    expect(screen.getByRole("progressbar", { name: "復原剩餘時間" })).toHaveAttribute("aria-valuemax", "5000");
    fireEvent.click(screen.getByRole("button", { name: "復原" }));
    expect(screen.getByRole("region", { name: "示範候選比較卡" })).toHaveTextContent("自訂高亮：示範價格");
    expect(screen.getByRole("region", { name: "合成示範 示範價格 長條圖" })).toBeInTheDocument();
    expect(screen.getByText("可互動示範已載入")).toBeInTheDocument();
  });

  it("plays a labelled synthetic-data comparison guide without beginning formal research", () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "播放操作導覽" }));
    expect(screen.getByRole("button", { name: "導覽播放中…" })).toBeDisabled();
    expect(screen.getByRole("complementary", { name: "示範比較操作導覽" })).toHaveTextContent("所有步驟都只操作合成示範資料");
    expect(screen.getByText("可互動示範已載入")).toBeInTheDocument();
  });

  it("closes an open demo tooltip from its touch-friendly close control", async () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "關閉 SIM-US-A 的篩選理由" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "關閉 SIM-US-A 的篩選理由" })[0]!);
    await waitFor(() => expect(screen.queryByText("SIM-US-A 的條件理由")).not.toBeInTheDocument());
  });

  it("creates a deterministic synthetic sparkline series without representing market history", () => {
    const series = buildDemoSparklineSeries(candidateData.candidates[0] as never);
    expect(series).toHaveLength(8);
    expect(series[0]).toBe(100);
    expect(series.at(-1)).toBeGreaterThan(100);
  });

  it("asks for confirmation and preserves the demo when a user cancels", () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("要離開互動示範嗎？");
    fireEvent.click(screen.getByRole("button", { name: "保留示範" }));
    expect(screen.getByText("可互動示範已載入")).toBeInTheDocument();
    expect(screen.getByText(/已勾選 1 檔示範候選/)).toBeInTheDocument();
  });

  it("resets demo market, filters, and selected candidate to the initial state", () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /港股/ }));
    fireEvent.change(screen.getByRole("spinbutton", { name: /最小 60 日動能/ }), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "重設為預設值" }));
    expect(screen.getByRole("button", { name: /美股/ })).toHaveClass("active");
    expect(screen.getByRole("spinbutton", { name: /最小 60 日動能/ })).toHaveValue(0);
    expect(screen.getAllByText("SIM-US-A")).toHaveLength(2);
    expect(screen.getByText(/已勾選 1 檔示範候選/)).toBeInTheDocument();
  });

  it("smoothly clears demo state before presenting the formal research pool", async () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("目前的合成候選、篩選條件與勾選狀態會被清除");
    fireEvent.click(screen.getByRole("button", { name: "清除示範並開始研究" }));
    expect(screen.getByRole("button", { name: "正在切換正式研究…" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /研究池代號/ })).toBeInTheDocument(), { timeout: 700 });
    expect(screen.queryByText("SIM-US-A")).not.toBeInTheDocument();
  });

  it("exports a CSV with current demo filters, selection state, and a synthetic-data warning", () => {
    const csv = buildDemoSelectionCsv({
      market: "us",
      filters: { minMomentumPct: 0.1, requireAboveLongMa: true, minAverageVolume: 500_000, maxCandidates: 2 },
      candidates: candidateData.candidates as never,
      selectedTickers: ["AAPL"],
    });
    expect(csv).toContain("合成示範資料／非市場資料／非績效");
    expect(csv).toContain("最小 60 日動能（%）\",\"10");
    expect(csv).toContain("\"AAPL\",\"Apple Inc.\"");
    expect(csv).toContain("\"true\"");
  });

  it("builds a deterministic PNG/PDF report source with the current synthetic highlight and warning", () => {
    const svg = buildDemoComparisonReportSvg({ market: "us", candidates: candidateData.candidates as never, highlight: "price", title: "我的示範比較", note: "僅供操作討論", watermark: "Internal demo", watermarkOpacity: 30, watermarkPosition: "top_right", includePageNumber: true });
    expect(svg).toContain("我的示範比較");
    expect(svg).toContain("備註：僅供操作討論");
    expect(svg).toContain("Internal demo");
    expect(svg).toContain("第 1 頁 / 1");
    expect(svg).toContain('opacity="0.30"');
    expect(svg).toContain('x="935" y="245"');
    expect(svg).toContain("自訂高亮：示範價格");
    expect(svg).toContain("合成示範資料／非市場資料／非績效");
    expect(svg).toContain("Apple Inc.");
  });

  it("reveals the current synthetic value and metric when a comparison bar is hovered", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    const chart = screen.getByRole("img", { name: "目前比較候選的合成示範 60 日動能 相對長條圖" });
    const bar = chart.querySelector(".comparison-bar-row");
    expect(bar).not.toBeNull();
    fireEvent.mouseEnter(bar!);
    const barTooltip = screen.getAllByRole("tooltip").find(element => element.classList.contains("comparison-bar-tooltip"));
    expect(barTooltip).toBeDefined();
    expect(barTooltip).toHaveTextContent("SIM-US-A");
    expect(barTooltip).toHaveTextContent("60 日動能");
    expect(barTooltip).toHaveTextContent("合成示範資料／非市場資料");
  });

  it("can switch a comparison-bar tooltip to a clearly labelled synthetic overall baseline", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.change(screen.getByLabelText("長條圖差異對比基準"), { target: { value: "synthetic_market" } });
    expect(screen.getByText(/不是整體市場、指數或市場基準值/)).toBeInTheDocument();
    const chart = screen.getByRole("img", { name: "目前比較候選的合成示範 60 日動能 相對長條圖" });
    fireEvent.mouseEnter(chart.querySelector(".comparison-bar-row")!);
    expect(screen.getAllByRole("tooltip").find(element => element.classList.contains("comparison-bar-tooltip"))).toHaveTextContent("高於合成示範整體基準");
  });

  it("uses semantic green and red classes for positive and negative comparison-baseline differences", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-B 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    const chart = screen.getByRole("region", { name: /合成示範 .* 長條圖/ });
    const bars = chart.querySelectorAll(".comparison-bar-row");
    fireEvent.mouseEnter(bars[0]!);
    expect(document.querySelector(".comparison-baseline-difference.above-baseline")).toHaveTextContent("高於目前比較平均值");
    fireEvent.mouseEnter(bars[1]!);
    expect(document.querySelector(".comparison-baseline-difference.below-baseline")).toHaveTextContent("低於目前比較平均值");
  });

  it("switches comparison differences to a colour-vision-friendly palette without removing textual signs", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.click(screen.getByLabelText("色盲友善差異色彩"));
    expect(screen.getByRole("region", { name: /合成示範 .* 長條圖/ })).toHaveClass("is-color-vision-friendly");
    expect(screen.getByText(/高於採藍色；低於採橙色/)).toBeInTheDocument();
  });

  it("calculates a candidate's synthetic difference from the current comparison average without dividing by zero", () => {
    const difference = getDemoComparisonMeanDifference(candidateData.candidates[0] as never, candidateData.candidates as never, "price");
    expect(difference?.average).toBe(260);
    expect(difference?.percentage).toBeCloseTo(-15.3846, 3);
    const syntheticBaseline = getDemoSyntheticMarketBaselineDifference(candidateData.candidates[0] as never, "us", "price");
    expect(syntheticBaseline?.average).toBeCloseTo(90.8, 1);
    expect(syntheticBaseline?.percentage).toBeCloseTo(142.2907, 3);
  });

  it("limits and counts title, note, and PDF watermark text before export", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    expect(screen.getByLabelText("匯出標題（選填）")).toHaveAttribute("maxlength", String(DEMO_EXPORT_TITLE_LIMIT));
    expect(screen.getByLabelText("備註（選填）")).toHaveAttribute("maxlength", String(DEMO_EXPORT_NOTE_LIMIT));
    expect(screen.getByLabelText("PDF 浮水印（選填）")).toHaveAttribute("maxlength", String(DEMO_EXPORT_WATERMARK_LIMIT));
    fireEvent.change(screen.getByLabelText("匯出標題（選填）"), { target: { value: "研究筆記" } });
    expect(screen.getByText(`4/${DEMO_EXPORT_TITLE_LIMIT} 字`)).toBeInTheDocument();
    expect(screen.getByLabelText("PDF 浮水印透明度")).toHaveAttribute("min", String(DEMO_WATERMARK_OPACITY_MIN));
    expect(screen.getByLabelText("PDF 浮水印透明度")).toHaveAttribute("max", String(DEMO_WATERMARK_OPACITY_MAX));
  });

  it("opens a PDF preview that includes the current title, note, page number, and watermark controls", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.change(screen.getByLabelText("匯出標題（選填）"), { target: { value: "預覽標題" } });
    fireEvent.change(screen.getByLabelText("備註（選填）"), { target: { value: "預覽備註" } });
    fireEvent.change(screen.getByLabelText("PDF 浮水印（選填）"), { target: { value: "示範草稿" } });
    fireEvent.change(screen.getByLabelText("PDF 浮水印位置"), { target: { value: "bottom_left" } });
    fireEvent.click(screen.getByRole("button", { name: "預覽 PDF" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("PDF 匯出預覽"));
    expect(screen.getByRole("img", { name: "合成示範比較 PDF 預覽" }).getAttribute("src")).toContain(encodeURIComponent("預覽標題"));
    expect(screen.getByRole("dialog")).toHaveTextContent("固定非市場資料／非績效警示不可移除");
    expect(screen.getByRole("button", { name: "下載 PDF" })).toBeInTheDocument();
  });

  it("restores the last safe watermark position and opacity from browser preferences", async () => {
    const first = render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.change(screen.getByLabelText("PDF 浮水印位置"), { target: { value: "bottom_right" } });
    fireEvent.change(screen.getByLabelText("PDF 浮水印透明度"), { target: { value: "29" } });
    await waitFor(() => expect(window.localStorage.getItem(DEMO_WATERMARK_PREFERENCES_KEY)).toContain('"opacity":29'));
    first.unmount();
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    await waitFor(() => expect(screen.getByLabelText("PDF 浮水印位置")).toHaveValue("bottom_right"));
    expect(screen.getByLabelText("PDF 浮水印透明度")).toHaveValue("29");
  });

  it("builds and parses a share hash that restores only legal synthetic comparison state", () => {
    const hash = buildDemoComparisonShareHash({ version: 1, market: "tw", filters: { minMomentumPct: .04, requireAboveLongMa: true, minAverageVolume: 300_000, maxCandidates: 3 }, selectedTickers: ["SIM-TW-A"], comparedTickers: ["SIM-TW-A", "SIM-TW-B", "AAPL"], highlight: "momentum", baseline: "comparison_mean", colorVisionFriendly: true });
    expect(parseDemoComparisonShareHash(hash)).toMatchObject({ market: "tw", comparedTickers: ["SIM-TW-A", "SIM-TW-B"], highlight: "momentum", colorVisionFriendly: true });
    expect(parseDemoComparisonShareHash("#demo-comparison=%7B%22version%22%3A1%7D")).toBeNull();
  });

  it("generates a visible share link for the current synthetic comparison without a market-data request", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "加入比較" }).length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole("button", { name: "加入比較" })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "產生分享連結" }));
    const shareInput = await screen.findByLabelText("可分享的合成示範連結");
    expect((shareInput as HTMLInputElement).value).toContain("#demo-comparison=");
    expect(parseDemoComparisonShareHash(new URL(String((shareInput as HTMLInputElement).value)).hash)).toMatchObject({ market: "us", comparedTickers: ["SIM-US-A"] });
    expect(screenQueryMock.mock.calls.every(([, options]) => (options as { enabled: boolean }).enabled === false)).toBe(true);
  });

  it("restores a shared synthetic comparison from the URL hash without enabling a market query", async () => {
    const hash = buildDemoComparisonShareHash({ version: 1, market: "us", filters: { minMomentumPct: 0, requireAboveLongMa: true, minAverageVolume: 0, maxCandidates: 5 }, selectedTickers: ["SIM-US-A", "SIM-US-B"], comparedTickers: ["SIM-US-A", "SIM-US-B"], highlight: "auto", baseline: "comparison_mean", colorVisionFriendly: false });
    window.history.replaceState({}, "", `/selection${hash}`);
    render(<SelectionWorkbench />);
    await waitFor(() => expect(screen.getAllByRole("heading", { name: "並排比較 2/3" }).length).toBeGreaterThan(0));
    expect(screen.getByRole("region", { name: /合成示範 .* 長條圖/ })).toBeInTheDocument();
    expect(screenQueryMock.mock.calls.every(([, options]) => (options as { enabled: boolean }).enabled === false)).toBe(true);
  });

  it("explains the default selection path and blocks a cross-market formal research pool before querying", async () => {
    render(<SelectionWorkbench />);
    expect(screen.getByRole("complementary", { name: /新手先走這三步，不必先懂所有術語的新手操作指引/ })).toBeInTheDocument();
    expect(screen.getAllByText("改動後會怎樣：").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
    fireEvent.click(screen.getByRole("button", { name: "清除示範並開始研究" }));
    await waitFor(() => expect(screen.getByLabelText(/研究池代號/)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/研究池代號/), { target: { value: "2330.TW" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/不符合目前 美股/);
    expect(screenQueryMock.mock.calls.every(([, options]) => (options as { enabled: boolean }).enabled === false)).toBe(true);
  });

  it("does not hand off a self-selected ticker that conflicts with the selected market", () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /自選＋AI 協助/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /代號或描述/ }), { target: { value: "2330.TW" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/不符合目前選擇的 美股/);
    expect(screen.queryByRole("link", { name: /帶入策略回測/ })).not.toBeInTheDocument();
  });

  it("keeps direct manual research available when AI assistance reports an error", () => {
    mutationState.error = new Error("AI request failed");
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /自選＋AI 協助/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /代號或描述/ }), { target: { value: "AAPL" } });
    expect(screen.getByText(/AI 目前無法整理輸入/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /帶入策略回測/ })).toHaveAttribute("href", "/strategy?tickers=AAPL&currency=USD");
  });
});
