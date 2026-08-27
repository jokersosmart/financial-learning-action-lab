// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const textbookMocks = vi.hoisted(() => ({ loadTextbook: vi.fn() }));

vi.mock("@/content/textbookLibrary", () => ({
  textbookLibrary: [
    {
      id: "source-1",
      number: "教材 01",
      title: "日常理財",
      subtitle: "第一本教材",
      sourceFile: "one.txt",
      sourceLines: 12,
      characterCount: 1200,
      correctionChunks: 1,
      estimatedHours: "約 1 小時",
      summary: "第一本摘要",
      topics: ["現金流"],
      highlights: [{ title: "現金流重點", body: "第一本教材的中性導讀重點。" }],
      readingPlan: [{ label: "第 1 次閱讀", minutes: 20, goal: "建立基礎", focus: "現金流" }],
      selfChecks: ["能說明現金流"],
    },
    {
      id: "source-2",
      number: "教材 02",
      title: "工具與風險",
      subtitle: "第二本教材",
      sourceFile: "two.txt",
      sourceLines: 20,
      characterCount: 2200,
      correctionChunks: 1,
      estimatedHours: "約 2 小時",
      summary: "第二本摘要",
      topics: ["利率"],
      highlights: [{ title: "利率重點", body: "第二本教材的中性導讀重點。" }],
      readingPlan: [{ label: "第 1 次閱讀", minutes: 25, goal: "辨識工具", focus: "利率" }],
      selfChecks: ["能說明利率"],
    },
    {
      id: "source-3",
      number: "教材 03",
      title: "總經觀察",
      subtitle: "第三本教材",
      sourceFile: "three.txt",
      sourceLines: 30,
      characterCount: 3200,
      correctionChunks: 1,
      estimatedHours: "約 3 小時",
      summary: "第三本摘要",
      topics: ["通膨"],
      highlights: [{ title: "通膨重點", body: "第三本教材的中性導讀重點。" }],
      readingPlan: [{ label: "第 1 次閱讀", minutes: 30, goal: "理解總經", focus: "通膨" }],
      selfChecks: ["能說明通膨"],
    },
  ],
  formatTextbookCharacters: (count: number) => String(count),
  loadTextbook: textbookMocks.loadTextbook,
}));

import { FullTextbookLibrary } from "./FullTextbookLibrary";

const samples = {
  "source-1": `# source-1 校訂全文教材\n\n> 校訂說明\n\n<!-- source:source-1; lines:1-12; chunk:1/1 -->\n\n### 現金流起點\n\n現金流段落內容。\n\n### 待核對段落\n\n【待核對：原文可能為「不清楚」】`,
  "source-2": `# source-2 校訂全文教材\n\n> 校訂說明\n\n<!-- source:source-2; lines:1-20; chunk:1/1 -->\n\n### 利率與工具\n\n利率段落內容。`,
  "source-3": `# source-3 校訂全文教材\n\n> 校訂說明\n\n<!-- source:source-3; lines:1-30; chunk:1/1 -->\n\n### 通膨與資料\n\n通膨段落內容。`,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("FullTextbookLibrary", () => {
  it("renders the source-preserving boundary, three textbooks, loading state, and line labels", async () => {
    textbookMocks.loadTextbook.mockImplementation((id: keyof typeof samples) => Promise.resolve(samples[id]));
    render(<FullTextbookLibrary />);

    expect(screen.getByText("完整保留 ≠ 網站背書")).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByText("正在讀取完整校訂教材…")).toBeInTheDocument();
    expect(await screen.findByText("現金流段落內容。")).toBeInTheDocument();
    expect(screen.getAllByText("來源行號：1-12")).toHaveLength(2);
    expect(textbookMocks.loadTextbook).toHaveBeenCalledWith("source-1");
  });

  it("filters a loaded textbook, restores it, and controls section expansion", async () => {
    textbookMocks.loadTextbook.mockImplementation((id: keyof typeof samples) => Promise.resolve(samples[id]));
    render(<FullTextbookLibrary />);
    await screen.findByText("現金流段落內容。");

    expect(screen.getByRole("button", { name: /展開全部 3 段/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /展開全部 3 段/ }));
    expect(screen.getByRole("button", { name: "收合全文" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "搜尋目前教材全文" }), { target: { value: "待核對" } });
    expect(screen.getByText(/找到 1\/3 段/)).toBeInTheDocument();
    expect(screen.queryByText("現金流起點")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "搜尋目前教材全文" }), { target: { value: "" } });
    expect(screen.getByText(/找到 3\/3 段/)).toBeInTheDocument();
  });

  it("loads the selected textbook without carrying the previous search query", async () => {
    textbookMocks.loadTextbook.mockImplementation((id: keyof typeof samples) => Promise.resolve(samples[id]));
    render(<FullTextbookLibrary />);
    await screen.findByText("現金流段落內容。");
    fireEvent.change(screen.getByRole("textbox", { name: "搜尋目前教材全文" }), { target: { value: "待核對" } });
    fireEvent.click(screen.getByRole("tab", { name: /教材 02.*工具與風險/ }));

    expect(screen.getByText("正在讀取完整校訂教材…")).toBeInTheDocument();
    expect(await screen.findByText("利率段落內容。")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "搜尋目前教材全文" })).toHaveValue("");
    expect(screen.getAllByText("來源行號：1-20")).toHaveLength(1);
    expect(textbookMocks.loadTextbook).toHaveBeenLastCalledWith("source-2");
  });
});
