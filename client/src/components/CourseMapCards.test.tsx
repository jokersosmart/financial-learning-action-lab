// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CourseMapCards } from "./CourseMapCards";
afterEach(cleanup);
describe("CourseMapCards", () => { it("tracks completion and gives quiz feedback", () => { render(<CourseMapCards />); expect(screen.getByText("已完成 0／12")).toBeInTheDocument(); fireEvent.click(screen.getAllByRole("checkbox")[0]); expect(screen.getByText("已完成 1／12")).toBeInTheDocument(); fireEvent.click(screen.getAllByText(/小測驗/)[0]); fireEvent.click(screen.getByText(/先問：/)); expect(screen.getByText(/答對了/)).toBeInTheDocument(); }); });
