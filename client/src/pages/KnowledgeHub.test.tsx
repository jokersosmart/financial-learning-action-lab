// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import KnowledgeHub from "./KnowledgeHub";
import { knowledgeCapsules } from "@/content/knowledgeCapsules";

vi.mock("@/components/SimplifiedLearningLibrary", () => ({
  SimplifiedLearningLibrary: () => <section aria-label="白話學習路徑測試替身">白話整理學習路徑</section>,
}));

afterEach(cleanup);

describe("KnowledgeHub", () => {
  it("keeps the public education positioning and provides a simplified learning layer without exposing internal instructions", () => {
    render(<KnowledgeHub />);
    expect(screen.getByText(/公開教育・不提供個人化建議/)).toBeInTheDocument();
    expect(screen.queryByText(/內容不含人名、課程、品牌、商品代號或外部導流/)).not.toBeInTheDocument();
    expect(screen.queryByText("先理解，再做研究")).not.toBeInTheDocument();
    expect(screen.getByLabelText("白話學習路徑測試替身")).toHaveTextContent("白話整理學習路徑");
    expect(screen.queryByText("完整校訂教材庫")).not.toBeInTheDocument();
    expect(knowledgeCapsules.some(capsule => capsule.action?.href.startsWith("http"))).toBe(false);
    expect(knowledgeCapsules.every(capsule => capsule.boundary.length > 0)).toBe(true);
  });

  it("filters capsules by category and then restores the full library", () => {
    render(<KnowledgeHub />);
    fireEvent.click(screen.getByRole("button", { name: /投資研究基礎 3/ }));
    expect(screen.getByText("看懂工具結構：你持有的是什麼？")).toBeInTheDocument();
    expect(screen.queryByText("先畫財務地圖，再談選擇工具")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`全部 ${knowledgeCapsules.length}`) }));
    expect(screen.getByText("先畫財務地圖，再談選擇工具")).toBeInTheDocument();
  });

  it("searches across neutral educational concepts and provides a bounded research handoff", () => {
    render(<KnowledgeHub />);
    fireEvent.change(screen.getByRole("textbox", { name: "搜尋知識錦囊" }), { target: { value: "利率" } });
    expect(screen.getByText("利率、債券與期限：關係會變，但方向不是保證")).toBeInTheDocument();
    expect(screen.queryByText("先畫財務地圖，再談選擇工具")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "搜尋知識錦囊" }), { target: { value: "工具" } });
    fireEvent.click(screen.getByRole("button", { name: /看懂工具結構：你持有的是什麼？/ }));
    expect(screen.getByText("本錦囊不推薦任何商品、代號或配置比例。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /用選股入口練習寫下研究範圍/ })).toHaveAttribute("href", "/selection");
  });

  it("offers a recoverable empty state for unmatched searches", () => {
    render(<KnowledgeHub />);
    fireEvent.change(screen.getByRole("textbox", { name: "搜尋知識錦囊" }), { target: { value: "不存在的詞彙" } });
    expect(screen.getByText("沒有相符的錦囊")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清除搜尋與分類" }));
    expect(screen.getByText(`找到 ${knowledgeCapsules.length} 則中性知識錦囊`)).toBeInTheDocument();
  });
});
