// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CandlestickPanel } from "./CandlestickPanel";

const points = Array.from({ length: 190 }, (_, index) => ({ date: `D${String(index + 1).padStart(3, "0")}`, open: 100 + index, high: 103 + index, low: 97 + index, close: 101 + index, volume: 100_000 + index * 1_000 }));

describe("CandlestickPanel", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    window.localStorage.clear();
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("focuses an older trade event and exposes keyboard-accessible trade details without motion", () => {
    render(<CandlestickPanel points={points} markers={[{ id: "old-entry", date: "D010", executionDate: "D010", signalDate: "D009", price: 109, quantity: 12.5, amount: 1362.5, label: "買進", kind: "entry", detail: "前一日訊號、下一日成交" }]} />);
    expect(screen.getByLabelText("日線 K 棒、交易事件與風險價格線")).toHaveClass("reduced-motion");
    expect(screen.getByRole("status")).toHaveTextContent("160 根日線");
    fireEvent.click(screen.getByRole("button", { name: "交易事件焦點" }));
    expect(screen.getByText("日線 OHLC · 5MA／10MA · 交易事件焦點")).toBeInTheDocument();
    fireEvent.focus(screen.getByRole("button", { name: "D010，買進" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("前一日訊號、下一日成交");
    expect(screen.getByRole("tooltip")).toHaveTextContent("訊號日");
    expect(screen.getByRole("tooltip")).toHaveTextContent("成交價");
  });

  it("supports preset ranges, zoom, custom dates, and drag panning without changing the data source", () => {
    const datedPoints = Array.from({ length: 300 }, (_, index) => {
      const date = new Date(Date.UTC(2020, 0, index + 1)).toISOString().slice(0, 10);
      return { date, open: 100 + index, high: 103 + index, low: 97 + index, close: 101 + index };
    });
    const navigationMarker = { id: "range-entry", date: datedPoints[50]?.date ?? "", executionDate: datedPoints[50]?.date ?? "", signalDate: datedPoints[49]?.date ?? "", price: 151, quantity: 8, amount: 1208, label: "買進", kind: "entry" as const, detail: "導航後仍可追溯" };
    const touchMarker = { id: "touch-add-on", date: datedPoints[200]?.date ?? "", executionDate: datedPoints[200]?.date ?? "", signalDate: datedPoints[199]?.date ?? "", price: 301, quantity: 4, amount: 1204, label: "加碼", kind: "add_on" as const, detail: "觸控導航後仍可追溯" };
    render(<CandlestickPanel points={datedPoints} markers={[navigationMarker, touchMarker]} referenceLines={[{ id: "touch-take-profit", label: "固定止盈", price: 260, kind: "take_profit", detail: "觸控導航後仍可見" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "1M" }));
    expect(screen.getByRole("status")).toHaveTextContent("22 根日線");
    fireEvent.click(screen.getByRole("button", { name: "放大 K 棒時間範圍" }));
    expect(screen.getByRole("status")).toHaveTextContent("20 根日線");
    fireEvent.change(screen.getByLabelText("K 棒起始日期"), { target: { value: datedPoints[40]?.date } });
    fireEvent.change(screen.getByLabelText("K 棒結束日期"), { target: { value: datedPoints[100]?.date } });
    fireEvent.click(screen.getByRole("button", { name: "套用" }));
    expect(screen.getByRole("status")).toHaveTextContent("61 根日線");
    const beforePan = screen.getByRole("status").textContent;
    const chart = screen.getByRole("img", { name: "日線 K 棒圖" });
    fireEvent.pointerDown(chart, { pointerId: 1, clientX: 500 });
    fireEvent.pointerMove(chart, { pointerId: 1, clientX: 420 });
    fireEvent.pointerUp(chart, { pointerId: 1, clientX: 420 });
    expect(screen.getByRole("status").textContent).not.toBe(beforePan);
    fireEvent.focus(screen.getByRole("button", { name: `${navigationMarker.date}，買進` }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(navigationMarker.signalDate);
    expect(screen.getByRole("tooltip")).toHaveTextContent(navigationMarker.executionDate);
    expect(screen.getByRole("tooltip")).toHaveTextContent("151");
    fireEvent.doubleClick(chart);
    expect(screen.getByRole("status")).toHaveTextContent("160 根日線");
    fireEvent.touchStart(chart, { touches: [{ clientX: 230, clientY: 90 }, { clientX: 330, clientY: 90 }] });
    fireEvent.touchMove(chart, { touches: [{ clientX: 180, clientY: 90 }, { clientX: 380, clientY: 90 }] });
    fireEvent.touchEnd(chart, { touches: [] });
    expect(screen.getByRole("status")).toHaveTextContent("80 根日線");
    expect(screen.getByRole("button", { name: `${touchMarker.date}，加碼` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "固定止盈，價格 260" })).toBeInTheDocument();
    const beforeTouchPan = screen.getByRole("status").textContent;
    fireEvent.touchStart(chart, { touches: [{ clientX: 500, clientY: 90 }] });
    fireEvent.touchMove(chart, { touches: [{ clientX: 420, clientY: 90 }] });
    fireEvent.touchEnd(chart, { touches: [] });
    expect(screen.getByRole("status").textContent).not.toBe(beforeTouchPan);
    fireEvent.focus(screen.getByRole("button", { name: `${touchMarker.date}，加碼` }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(touchMarker.signalDate);
    expect(screen.getByRole("tooltip")).toHaveTextContent(touchMarker.executionDate);
    expect(screen.getByRole("tooltip")).toHaveTextContent("301");
  });

  it("offers a discoverable candle replay and focus-reading control when motion is allowed", () => {
    Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
    render(<CandlestickPanel points={points} markers={[{ id: "animated-entry", date: "D170", label: "買進", kind: "entry" }]} />);

    const panel = screen.getByLabelText("日線 K 棒、交易事件與風險價格線");
    expect(screen.getByRole("button", { name: "播放或暫停 K 棒演繹" })).toBeEnabled();
    expect(screen.getByText("按播放、逐根按鈕或先聚焦圖表後使用快捷鍵，即可觀察每根 K 棒變化。")).toBeInTheDocument();
    expect(screen.getByLabelText("成交量柱狀圖")).toBeInTheDocument();
    expect(screen.getByLabelText("5MA 移動平均線")).toBeInTheDocument();
    expect(screen.getByLabelText("10MA 移動平均線")).toBeInTheDocument();
    panel.focus();
    fireEvent.keyDown(panel, { key: "ArrowRight" });
    expect(screen.getByText(/停在第 1／160 根 K 棒；可逐根檢視或繼續播放。/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "放大 K 棒" }));
    expect(panel).toHaveClass("is-focus-mode");
    expect(screen.getByRole("button", { name: "結束專注閱讀" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "播放或暫停 K 棒演繹" }));
    expect(panel).toHaveClass("is-playing");
    expect(screen.getByRole("button", { name: "播放或暫停 K 棒演繹" })).toHaveTextContent("暫停 K 棒");
    expect(screen.getByText(/正以一般速度依序演繹第 1／160 根 K 棒。/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "上一根 K 棒" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "下一根 K 棒" })).toBeInTheDocument();
    expect(screen.getByLabelText("K 棒播放速度")).toHaveValue("normal");

    fireEvent.click(screen.getByRole("button", { name: "獨立開啟" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("K 棒全螢幕分析");
  });

  it("stores, restores, overwrites, scopes, and deletes named chart viewpoints without changing OHLC data", () => {
    const datedPoints = Array.from({ length: 300 }, (_, index) => {
      const date = new Date(Date.UTC(2020, 0, index + 1)).toISOString().slice(0, 10);
      return { date, open: 100 + index, high: 103 + index, low: 97 + index, close: 101 + index };
    });
    const first = render(<CandlestickPanel points={datedPoints} bookmarkScope="advisor:AAPL:price" />);
    fireEvent.click(screen.getByRole("button", { name: "1M" }));
    fireEvent.change(screen.getByLabelText("視角書籤名稱"), { target: { value: "財報後整理" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存視角" }));
    expect(screen.getByRole("button", { name: "套用視角 財報後整理" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("22 根日線");
    const storedBookmarks = JSON.parse(window.localStorage.getItem("historical-investment-visualizer:kline-bookmarks:advisor:AAPL:price") ?? "[]");
    expect(storedBookmarks[0]?.visibleCount).toBe(22);
    fireEvent.click(screen.getByRole("button", { name: "全期間" }));
    expect(screen.getByRole("status")).toHaveTextContent("300 根日線");
    fireEvent.click(screen.getByRole("button", { name: "套用視角 財報後整理" }));
    expect(screen.getByRole("status")).toHaveTextContent("22 根日線");
    fireEvent.change(screen.getByLabelText("視角書籤名稱"), { target: { value: "財報後整理" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存視角" }));
    expect(screen.getAllByRole("button", { name: "套用視角 財報後整理" })).toHaveLength(1);
    first.unmount();
    const second = render(<CandlestickPanel points={datedPoints} bookmarkScope="advisor:AAPL:price" />);
    expect(screen.getByRole("button", { name: "套用視角 財報後整理" })).toBeInTheDocument();
    second.unmount();
    const isolated = render(<CandlestickPanel points={datedPoints} bookmarkScope="advisor:MSFT:price" />);
    expect(screen.queryByRole("button", { name: "套用視角 財報後整理" })).not.toBeInTheDocument();
    isolated.unmount();
    render(<CandlestickPanel points={datedPoints} bookmarkScope="advisor:AAPL:price" />);
    fireEvent.click(screen.getByRole("button", { name: "刪除視角 財報後整理" }));
    expect(screen.queryByRole("button", { name: "套用視角 財報後整理" })).not.toBeInTheDocument();
  });

  it("builds dataset-scoped strategy event bookmarks for entry, add-on, and exit without changing OHLC data", async () => {
    const user = userEvent.setup();
    const datedPoints = Array.from({ length: 120 }, (_, index) => {
      const date = new Date(Date.UTC(2021, 0, index + 1)).toISOString().slice(0, 10);
      return { date, open: 100 + index, high: 103 + index, low: 97 + index, close: 101 + index };
    });
    const entry = { id: "event-entry", date: datedPoints[30]?.date ?? "", executionDate: datedPoints[30]?.date ?? "", signalDate: datedPoints[29]?.date ?? "", price: 131, label: "買進", kind: "entry" as const };
    const addOn = { id: "event-add", date: datedPoints[60]?.date ?? "", executionDate: datedPoints[60]?.date ?? "", signalDate: datedPoints[59]?.date ?? "", price: 161, label: "加碼", kind: "add_on" as const };
    const exit = { id: "event-exit", date: datedPoints[90]?.date ?? "", executionDate: datedPoints[90]?.date ?? "", signalDate: datedPoints[89]?.date ?? "", price: 191, label: "固定止盈", kind: "exit" as const };
    render(<CandlestickPanel points={datedPoints} markers={[entry, addOn, exit]} bookmarkScope="advisor:AAPL:event-bookmarks" />);
    expect(screen.getByRole("button", { name: `跳轉至 入場 · ${entry.executionDate}` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `跳轉至 加碼 · ${addOn.executionDate}` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `跳轉至 出場 · 固定止盈 · ${exit.executionDate}` })).toBeInTheDocument();
    const addOnJump = screen.getByRole("button", { name: `跳轉至 加碼 · ${addOn.executionDate}` });
    addOnJump.focus();
    expect(addOnJump).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("交易事件焦點");
    expect(screen.getByRole("tooltip")).toHaveTextContent(addOn.executionDate);
    expect(screen.getByRole("tooltip")).toHaveTextContent("161");
    fireEvent.change(screen.getByLabelText("視角書籤名稱"), { target: { value: `加碼 · ${addOn.executionDate} 視角` } });
    fireEvent.click(screen.getByRole("button", { name: "儲存視角" }));
    const addOnSave = screen.getByRole("button", { name: `將 加碼 · ${addOn.executionDate} 另存為個人視角` });
    addOnSave.focus();
    expect(addOnSave).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByRole("button", { name: `套用視角 加碼 · ${addOn.executionDate} 視角` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `套用視角 加碼 · ${addOn.executionDate} 視角 (2)` })).toBeInTheDocument();
    cleanup();
    render(<CandlestickPanel points={datedPoints} bookmarkScope="advisor:MSFT:event-bookmarks" />);
    expect(screen.getByText("此資料集尚無可建立的策略事件書籤。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `套用視角 加碼 · ${addOn.executionDate} 視角` })).not.toBeInTheDocument();
  });

  it("sorts completed strategy event bookmarks by trade result, return, and drawdown while keeping open events last", () => {
    const sortedPoints = Array.from({ length: 100 }, (_, index) => {
      const close = index < 24 ? 110 - index : index < 42 ? 86 + (index - 24) * 4 : index < 62 ? 150 + (index - 42) * 2 : 188 - (index - 62) * 3;
      const date = new Date(Date.UTC(2022, 0, index + 1)).toISOString().slice(0, 10);
      return { date, open: close - 1, high: close + 2, low: close - 3, close };
    });
    const firstEntry = { id: "first-entry", date: sortedPoints[10]?.date ?? "", executionDate: sortedPoints[10]?.date ?? "", price: 100, quantity: 10, amount: 1000, label: "買進", kind: "entry" as const };
    const firstAdd = { id: "first-add", date: sortedPoints[20]?.date ?? "", executionDate: sortedPoints[20]?.date ?? "", price: 90, quantity: 5, amount: 450, label: "加碼", kind: "add_on" as const };
    const profitableExit = { id: "profit-exit", date: sortedPoints[35]?.date ?? "", executionDate: sortedPoints[35]?.date ?? "", price: 130, quantity: 15, amount: 1950, label: "固定止盈", kind: "exit" as const };
    const secondEntry = { id: "second-entry", date: sortedPoints[50]?.date ?? "", executionDate: sortedPoints[50]?.date ?? "", price: 160, quantity: 10, amount: 1600, label: "買進", kind: "entry" as const };
    const losingExit = { id: "loss-exit", date: sortedPoints[75]?.date ?? "", executionDate: sortedPoints[75]?.date ?? "", price: 135, quantity: 10, amount: 1350, label: "固定止損", kind: "exit" as const };
    const openEntry = { id: "open-entry", date: sortedPoints[85]?.date ?? "", executionDate: sortedPoints[85]?.date ?? "", price: 125, quantity: 8, amount: 1000, label: "買進", kind: "entry" as const };
    const markers = [firstEntry, firstAdd, profitableExit, secondEntry, losingExit, openEntry];
    const originalPoints = JSON.stringify(sortedPoints);
    const originalMarkers = JSON.stringify(markers);
    render(<CandlestickPanel points={sortedPoints} markers={markers} bookmarkScope="advisor:AAPL:sorting" />);
    const labels = () => screen.getAllByRole("button", { name: /跳轉至/ }).map(button => button.getAttribute("aria-label"));
    expect(labels()).toEqual([
      `跳轉至 入場 · ${firstEntry.executionDate}`,
      `跳轉至 加碼 · ${firstAdd.executionDate}`,
      `跳轉至 出場 · 固定止盈 · ${profitableExit.executionDate}`,
      `跳轉至 入場 · ${secondEntry.executionDate}`,
      `跳轉至 出場 · 固定止損 · ${losingExit.executionDate}`,
      `跳轉至 入場 · ${openEntry.executionDate}`,
    ]);
    const beforeSort = screen.getByRole("status").textContent;
    fireEvent.change(screen.getByLabelText("策略事件書籤排序"), { target: { value: "pnl" } });
    expect(labels().slice(0, 2)).toEqual([`跳轉至 出場 · 固定止盈 · ${profitableExit.executionDate}`, `跳轉至 出場 · 固定止損 · ${losingExit.executionDate}`]);
    expect(labels().at(-1)).toBe(`跳轉至 入場 · ${openEntry.executionDate}`);
    expect(screen.getByText(/交易結果 \+500/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("策略事件書籤排序"), { target: { value: "return" } });
    expect(labels().slice(0, 2)).toEqual([`跳轉至 出場 · 固定止盈 · ${profitableExit.executionDate}`, `跳轉至 出場 · 固定止損 · ${losingExit.executionDate}`]);
    expect(screen.getByText(/報酬率 \+34.48%/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("策略事件書籤排序"), { target: { value: "drawdown" } });
    expect(labels().slice(0, 2)).toEqual([`跳轉至 出場 · 固定止損 · ${losingExit.executionDate}`, `跳轉至 出場 · 固定止盈 · ${profitableExit.executionDate}`]);
    expect(screen.getAllByText(/最大回撤/).length).toBeGreaterThan(1);
    expect(screen.getByRole("status").textContent).toBe(beforeSort);
    expect(JSON.stringify(sortedPoints)).toBe(originalPoints);
    expect(JSON.stringify(markers)).toBe(originalMarkers);
    fireEvent.click(screen.getByRole("button", { name: `將 出場 · 固定止盈 · ${profitableExit.executionDate} 另存為個人視角` }));
    expect(screen.getByRole("button", { name: `套用視角 出場 · 固定止盈 · ${profitableExit.executionDate} 視角` })).toBeInTheDocument();
    cleanup();
    render(<CandlestickPanel points={sortedPoints} markers={markers} bookmarkScope="advisor:MSFT:sorting" />);
    expect(screen.queryByRole("button", { name: `套用視角 出場 · 固定止盈 · ${profitableExit.executionDate} 視角` })).not.toBeInTheDocument();
  });
});
