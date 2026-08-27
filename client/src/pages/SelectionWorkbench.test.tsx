// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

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

import SelectionWorkbench from "./SelectionWorkbench";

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
    mutationState.error = null;
    screenQueryMock.mockReturnValue({ data: candidateData, isFetching: false, error: null });
    assistMutateMock.mockResolvedValue({ market: "tw", instrument: "stock", explicitTickers: ["2330.TW"], unresolvedTerms: [], suggestedFilters: {}, clarification: "已僅保留明確代號。" });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("uses click-first market and instrument choices and blocks futures screening", () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: /臺股/ }));
    fireEvent.click(screen.getByRole("button", { name: /單純期貨/ }));
    expect(screen.getByText(/目前先停止金額型篩選與回測/)).toBeInTheDocument();
  });

  it("lets a user screen a supplied research pool, select a candidate, and hand it to the strategy backtest", async () => {
    render(<SelectionWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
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
    expect(screen.getByText(/合成示範資料/)).toBeInTheDocument();
    expect(screen.getAllByText("SIM-US-A")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /預覽帶入策略回測/ })).toBeDisabled();
    fireEvent.change(screen.getByRole("spinbutton", { name: /最小 60 日動能/ }), { target: { value: "20" } });
    expect(screen.queryByText(/已勾選 1 檔示範候選/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "開始正式研究" }));
    await waitFor(() => expect(screen.queryByText("可互動示範已載入")).not.toBeInTheDocument(), { timeout: 700 });
    expect(screen.getByText(/先輸入一組你定義的研究池/)).toBeInTheDocument();
  });

  it("explains each demo candidate's pass or fail reasons in a focusable tooltip", async () => {
    render(<SelectionWorkbench />);
    fireEvent.focus(screen.getByRole("button", { name: /查看 SIM-US-A 的篩選理由/ }));
    await waitFor(() => expect(screen.getAllByText("SIM-US-A 的條件理由").length).toBeGreaterThan(0));
    expect(screen.getAllByText(/60 日動能/).length).toBeGreaterThan(1);
    expect(screen.getAllByText("符合").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/僅用來說明規則判定/).length).toBeGreaterThan(0);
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
    expect(screen.getByRole("button", { name: "正在切換正式研究…" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /研究池代號/ })).toBeInTheDocument(), { timeout: 700 });
    expect(screen.queryByText("SIM-US-A")).not.toBeInTheDocument();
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
