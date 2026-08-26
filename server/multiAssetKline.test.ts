import { describe, expect, it } from "vitest";
import { classifyMarket, hasCompleteValidOhlc } from "./simulationEngine";

describe("multi-asset K-line contract", () => {
  it("classifies Taiwan, US, crypto and futures symbols without treating them as one market", () => {
    expect(classifyMarket("2330.TW")).toBe("taiwan_twse");
    expect(classifyMarket("6488.TWO")).toBe("taiwan_otc");
    expect(classifyMarket("AAPL")).toBe("us_equity");
    expect(classifyMarket("BTC-USD")).toBe("crypto");
    expect(classifyMarket("ES=F")).toBe("futures");
  });

  it("accepts a valid candle and rejects incomplete or geometrically impossible OHLC", () => {
    expect(hasCompleteValidOhlc({ date: "2020-01-02", open: 10, high: 12, low: 9, close: 11 })).toBe(true);
    expect(hasCompleteValidOhlc({ date: "2020-01-02", close: 11 })).toBe(false);
    expect(hasCompleteValidOhlc({ date: "2020-01-02", open: 10, high: 9, low: 8, close: 11 })).toBe(false);
  });
});
