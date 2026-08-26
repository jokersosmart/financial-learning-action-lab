// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CandlestickPanel } from "./CandlestickPanel";

const points = Array.from({ length: 190 }, (_, index) => ({ date: `D${String(index + 1).padStart(3, "0")}`, open: 100 + index, high: 103 + index, low: 97 + index, close: 101 + index }));

describe("CandlestickPanel", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("focuses an older trade event and exposes keyboard-accessible trade details without motion", () => {
    render(<CandlestickPanel points={points} markers={[{ id: "old-entry", date: "D010", executionDate: "D010", signalDate: "D009", price: 109, quantity: 12.5, amount: 1362.5, label: "買進", kind: "entry", detail: "前一日訊號、下一日成交" }]} />);
    expect(screen.getByLabelText("日線 K 棒、交易事件與風險價格線")).toHaveClass("reduced-motion");
    expect(screen.getByText(/最近 160 根/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "交易事件" }));
    expect(screen.getByText("日線 OHLC · 交易事件焦點")).toBeInTheDocument();
    fireEvent.focus(screen.getByRole("button", { name: "D010，買進" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("前一日訊號、下一日成交");
    expect(screen.getByRole("tooltip")).toHaveTextContent("訊號日");
    expect(screen.getByRole("tooltip")).toHaveTextContent("成交價");
  });
});
