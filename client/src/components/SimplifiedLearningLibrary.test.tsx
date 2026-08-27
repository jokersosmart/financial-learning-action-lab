// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SimplifiedLearningLibrary } from "./SimplifiedLearningLibrary";
import { simplifiedLearningJourneys } from "@/content/simplifiedLearningJourneys";

afterEach(cleanup);

describe("SimplifiedLearningLibrary", () => {
  it("uses an age-appropriate benefit, story, reason, action, and thinking-habit structure", () => {
    render(<SimplifiedLearningLibrary />);
    expect(screen.getByRole("heading", { name: "從看懂效益開始，慢慢練習思考。" })).toBeInTheDocument();
    expect(screen.getByText("它能幫上什麼")).toBeInTheDocument();
    expect(screen.getByText("用一個生活故事想想看")).toBeInTheDocument();
    expect(screen.getByText("為什麼可以這樣想")).toBeInTheDocument();
    expect(screen.getByText("現在可以做的事")).toBeInTheDocument();
    expect(screen.getByText("核心思考習慣")).toBeInTheDocument();
  });

  it("switches learning paths and never presents a full transcript reading entry", () => {
    render(<SimplifiedLearningLibrary />);
    fireEvent.click(screen.getByRole("tab", { name: /路徑三：看世界的訊號/ }));
    expect(screen.getByRole("heading", { name: "看世界的訊號，不找單一答案" })).toBeInTheDocument();
    expect(screen.queryByText("完整校訂教材庫")).not.toBeInTheDocument();
    expect(screen.queryByText("來源行號")).not.toBeInTheDocument();
    expect(simplifiedLearningJourneys.every(journey => journey.units.every(unit => !/\b[A-Z]{2,}\b|\.TW|\.HK/.test(`${unit.title}${unit.benefit}${unit.story}${unit.why}`)))).toBe(true);
  });
});
