// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { authState, createMock, invalidateMock, listMock, removeMock } = vi.hoisted(() => ({
  authState: { isAuthenticated: true, loading: false },
  listMock: vi.fn(), createMock: vi.fn(), removeMock: vi.fn(), invalidateMock: vi.fn(),
}));

vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => authState }));
vi.mock("@/const", () => ({ startLogin: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({ researchNotes: { list: { invalidate: invalidateMock } } }),
    researchNotes: {
      list: { useQuery: listMock },
      create: { useMutation: () => ({ mutateAsync: createMock, isPending: false }) },
      remove: { useMutation: () => ({ mutateAsync: removeMock, isPending: false }) },
    },
  },
}));

import { FieldLabel, ResearchNotebook, WorkspaceOnboardingTour } from "./ResearchLearningTools";

const lesson = { title: "初始投入", example: "10,000", why: "它是現金流假設。", impact: "改變投入本金。", limit: "不是未來報酬保證。" };
const steps = [{ title: "第一步", description: "先設定範例。", hint: "只做歷史研究。" }, { title: "第二步", description: "再檢查假設。", hint: "不會自動回測。" }];
const notes = [
  { id: 1, title: "保守假設", settingsJson: JSON.stringify({ ticker: "AAPL", amount: 10000 }), updatedAt: new Date("2026-08-27T00:00:00Z") },
  { id: 2, title: "積極假設", settingsJson: JSON.stringify({ ticker: "MSFT", amount: 20000 }), updatedAt: new Date("2026-08-27T00:00:00Z") },
];

describe("ResearchLearningTools", () => {
  beforeEach(() => {
    window.localStorage.clear();
    authState.isAuthenticated = true;
    authState.loading = false;
    listMock.mockReturnValue({ data: notes, isLoading: false, error: null });
    createMock.mockResolvedValue({ id: 3 });
    removeMock.mockResolvedValue(undefined);
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("opens a field-specific lesson with example, impact, and limitation", () => {
    render(<label><FieldLabel title="初始投入" lesson={lesson} /></label>);
    fireEvent.click(screen.getByRole("button", { name: "了解初始投入" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("教學範例");
    expect(screen.getByRole("dialog")).toHaveTextContent("改動後會怎樣");
    expect(screen.getByRole("img", { name: /初始投入的概念示意/ })).toBeInTheDocument();
  });

  it("guides first-time users through steps and remembers completion", () => {
    const loadExample = vi.fn();
    render(<WorkspaceOnboardingTour workspace="scenario" workspaceTitle="單一情境" steps={steps} onLoadExample={loadExample} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("單一情境：第一步");
    fireEvent.click(screen.getByRole("button", { name: "先載入本頁教學範例" }));
    expect(loadExample).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "下一步" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("單一情境：第二步");
    fireEvent.click(screen.getByRole("button", { name: "完成導覽" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("historical-investment-tour:scenario")).toBe("complete");
    fireEvent.click(screen.getByRole("button", { name: "新手導覽" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("單一情境：第一步");
  });

  it("saves, loads, compares, and removes only the visible user's notes", async () => {
    const apply = vi.fn();
    render(<ResearchNotebook workspace="scenario" settings={{ ticker: "AAPL", amount: 10000 }} onApplySettings={apply} fields={[{ key: "ticker", label: "標的" }, { key: "amount", label: "投入金額" }]} />);
    fireEvent.change(screen.getByRole("textbox", { name: "研究筆記名稱" }), { target: { value: "第一次假設" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存這組假設" }));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ workspace: "scenario", title: "第一次假設", settingsJson: JSON.stringify({ ticker: "AAPL", amount: 10000 }) }));
    fireEvent.click(screen.getAllByRole("button", { name: "載入" })[0]!);
    expect(apply).toHaveBeenCalledWith({ ticker: "AAPL", amount: 10000 });
    fireEvent.click(screen.getAllByRole("button", { name: "比較" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "比較" })[1]!);
    expect(screen.getByRole("region", { name: "兩組研究假設比較" })).toHaveTextContent("設定不同");
    fireEvent.click(screen.getByRole("button", { name: "刪除研究筆記 保守假設" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("刪除這組研究筆記？");
    fireEvent.click(screen.getByRole("button", { name: "刪除筆記" }));
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith({ id: 1 }));
  });

  it("does not load personal notes until a user is authenticated", () => {
    authState.isAuthenticated = false;
    render(<ResearchNotebook workspace="strategy" settings={{}} onApplySettings={vi.fn()} fields={[]} />);
    expect(screen.getByText(/登入後可把不同工作台的假設保存到你的帳號/)).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledWith({ workspace: "strategy" }, expect.objectContaining({ enabled: false }));
  });
});
