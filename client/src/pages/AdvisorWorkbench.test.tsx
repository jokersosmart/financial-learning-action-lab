// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { advisor: { preview: { useQuery: useQueryMock } } } }));
import AdvisorWorkbench from "./AdvisorWorkbench";

describe("AdvisorWorkbench", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });
  it("asks for capital constraints and clearly exposes risk exits", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    expect(screen.getByText(/資金先有條件/)).toBeInTheDocument();
    expect(screen.getByText("固定止損（%）")).toBeInTheDocument();
    expect(screen.getByText("固定止盈（%）")).toBeInTheDocument();
    expect(screen.getByText("移動停利（%）")).toBeInTheDocument();
  });
  it("imports the documented JSON strategy fields into the visible rule summary", () => {
    useQueryMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    render(<AdvisorWorkbench />);
    fireEvent.change(screen.getByPlaceholderText(/回檔策略/), { target: { value: JSON.stringify({ name: "導入策略", version: "2.0", entry: { type: "drawdown", windowTradingDays: 30, thresholdPct: .08 }, exits: { fixedStopLossPct: .12, fixedTakeProfitPct: .2 }, priority: ["stop_loss", "take_profit"] }) } });
    fireEvent.click(screen.getByRole("button", { name: "讀取規則" }));
    expect(screen.getByText("30 日回檔 8% 進場")).toBeInTheDocument();
    expect(screen.getByText("止損 12%")).toBeInTheDocument();
    expect(screen.getByText("止盈 20%")).toBeInTheDocument();
  });
});
