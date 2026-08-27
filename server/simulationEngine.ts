import { callDataApi } from "./_core/dataApi";
import {
  calculateBenchmarkReturn,
  calculateSimulation,
  type CorporateAction,
  type MarketPoint,
  type SimulationInput,
} from "../shared/simulation";

type YahooChartResult = {
  meta?: { currency?: string; symbol?: string; longName?: string; shortName?: string; exchangeName?: string };
  timestamp?: number[];
  indicators?: { quote?: Array<{ open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; close?: Array<number | null>; volume?: Array<number | null> }>; adjclose?: Array<{ adjclose?: Array<number | null> }> };
  events?: {
    dividends?: Record<string, { date?: number; amount?: number }>;
    splits?: Record<string, { date?: number; numerator?: number; denominator?: number; splitRatio?: string }>;
  };
};

export type NormalizedChart = {
  ticker: string;
  name: string;
  currency: string;
  exchangeName: string;
  points: MarketPoint[];
  actions: CorporateAction[];
  missingObservationCount: number;
  marketType: "us_equity" | "taiwan_twse" | "taiwan_otc" | "hong_kong_equity" | "crypto" | "futures" | "unknown";
};

const CALCULATOR_VERSION = "2026.08.26-v1";
const SOURCE_NAME = "Yahoo Finance chart data via Manus Data API";

function toIsoDate(timestamp: number) {
  return new Date(timestamp * 1000).toISOString().slice(0, 10);
}

export function classifyMarket(ticker: string): NormalizedChart["marketType"] {
  const symbol = ticker.toUpperCase();
  if (symbol.endsWith(".TW")) return "taiwan_twse";
  if (symbol.endsWith(".TWO")) return "taiwan_otc";
  if (/^\d{4}\.HK$/.test(symbol)) return "hong_kong_equity";
  if (symbol.endsWith("=F")) return "futures";
  if (/^[A-Z0-9]+-(USD|USDT|BTC|ETH)$/.test(symbol)) return "crypto";
  if (/^[A-Z.^][A-Z0-9.^-]{0,15}$/.test(symbol)) return "us_equity";
  return "unknown";
}

export function hasCompleteValidOhlc(point: MarketPoint) {
  if (![point.open, point.high, point.low, point.close].every(value => typeof value === "number" && Number.isFinite(value) && value > 0)) return false;
  return point.low! <= Math.min(point.open!, point.close) && point.high! >= Math.max(point.open!, point.close);
}

function normalizeChart(payload: unknown, requestedTicker: string): NormalizedChart {
  const result = (payload as { chart?: { result?: YahooChartResult[] } })?.chart?.result?.[0];
  if (!result?.timestamp || !result.indicators?.quote?.[0]?.close) {
    throw new Error("NO_TRADING_DATA");
  }
  const closeSeries = result.indicators.quote[0].close ?? [];
  const openSeries = result.indicators.quote[0].open ?? [];
  const highSeries = result.indicators.quote[0].high ?? [];
  const lowSeries = result.indicators.quote[0].low ?? [];
  const volumeSeries = result.indicators.quote[0].volume ?? [];
  const adjustedSeries = result.indicators.adjclose?.[0]?.adjclose ?? [];
  let missingObservationCount = 0;
  const points = result.timestamp.flatMap((timestamp, index) => {
    const close = closeSeries[index];
    const adjustedClose = adjustedSeries[index];
    if (typeof close !== "number" || !Number.isFinite(close) || close <= 0) {
      missingObservationCount += 1;
      return [];
    }
    const open = openSeries[index];
    const high = highSeries[index];
    const low = lowSeries[index];
    const volume = volumeSeries[index];
    return [{ date: toIsoDate(timestamp), close, adjustedClose: typeof adjustedClose === "number" ? adjustedClose : undefined, open: typeof open === "number" && Number.isFinite(open) ? open : undefined, high: typeof high === "number" && Number.isFinite(high) ? high : undefined, low: typeof low === "number" && Number.isFinite(low) ? low : undefined, volume: typeof volume === "number" && Number.isFinite(volume) ? volume : undefined }];
  });

  const dividends = Object.values(result.events?.dividends ?? {}).flatMap(event => {
    if (!event.date || typeof event.amount !== "number") return [];
    return [{ date: toIsoDate(event.date), type: "dividend" as const, amount: event.amount, label: `股利 ${event.amount}` }];
  });
  const splits = Object.values(result.events?.splits ?? {}).flatMap(event => {
    if (!event.date || !event.numerator || !event.denominator) return [];
    return [{
      date: toIsoDate(event.date),
      type: "split" as const,
      splitTo: event.numerator,
      splitFrom: event.denominator,
      label: `拆股 ${event.denominator}: ${event.numerator}`,
    }];
  });

  return {
    ticker: result.meta?.symbol ?? requestedTicker.toUpperCase(),
    name: result.meta?.longName ?? result.meta?.shortName ?? requestedTicker.toUpperCase(),
    currency: result.meta?.currency ?? "UNKNOWN",
    exchangeName: result.meta?.exchangeName ?? "Unknown exchange",
    points,
    actions: [...dividends, ...splits].sort((a, b) => a.date.localeCompare(b.date)),
    missingObservationCount,
    marketType: classifyMarket(result.meta?.symbol ?? requestedTicker),
  };
}

export async function loadChart(ticker: string, startDate: string) {
  try {
    const period1 = Math.floor(Date.parse(`${startDate}T00:00:00Z`) / 1000);
    const period2 = Math.floor(Date.now() / 1000);
    const response = await callDataApi("YahooFinance/get_stock_chart", {
      query: {
        symbol: ticker.toUpperCase(),
        region: "US",
        interval: "1d",
        period1: String(period1),
        period2: String(period2),
        includeAdjustedClose: "true",
        events: "div,split",
      },
    });
    return normalizeChart(response, ticker);
  } catch (error) {
    console.error("[simulation.preview] market-data request failed", { ticker, error });
    throw error;
  }
}

export async function createSimulationPreview(input: SimulationInput) {
  const asset = await loadChart(input.ticker, input.purchaseDate);
  if (asset.marketType === "futures") {
    throw new Error("FUTURES_CONTRACT_SPEC_REQUIRED");
  }
  if (asset.currency !== input.investmentCurrency) {
    const error = new Error("CURRENCY_CONVERSION_REQUIRED");
    Object.assign(error, { quoteCurrency: asset.currency });
    throw error;
  }
  const simulation = calculateSimulation(asset.points, input, asset.actions);
  const dataAsOf = simulation.points.at(-1)?.date ?? simulation.resolvedPurchaseDate;
  let benchmark: ReturnType<typeof calculateBenchmarkReturn> | null = null;
  let benchmarkWarning: string | null = null;

  if (input.benchmarkTicker?.trim()) {
    try {
      const benchmarkData = await loadChart(input.benchmarkTicker, simulation.resolvedPurchaseDate);
      const benchmarkReturn = calculateBenchmarkReturn(
        benchmarkData.points,
        simulation.resolvedPurchaseDate,
        dataAsOf,
        input.returnBasis
      );
      benchmark = benchmarkReturn ? { ...benchmarkReturn, ticker: benchmarkData.ticker } : null;
      if (!benchmark) benchmarkWarning = "基準資料無法對齊到相同持有期間，因此未顯示比較。";
    } catch {
      benchmarkWarning = "目前無法取得指定大盤基準資料；資產模擬結果不受影響。";
    }
  }

  const visibleEvents = asset.actions.filter(action => action.date >= simulation.resolvedPurchaseDate && action.date <= dataAsOf);
  const longestGapDays = simulation.points.reduce((largestGap, point, index, all) => {
    if (index === 0) return largestGap;
    const previous = Date.parse(`${all[index - 1].date}T00:00:00Z`);
    const current = Date.parse(`${point.date}T00:00:00Z`);
    return Math.max(largestGap, Math.round((current - previous) / 86_400_000));
  }, 0);

  return {
    asset: { ticker: asset.ticker, name: asset.name, quoteCurrency: asset.currency, exchangeName: asset.exchangeName, marketType: asset.marketType },
    input,
    returnBasisLabel: input.returnBasis === "price" ? "價格報酬（不含股利再投資）" : "股利再投資總報酬代理（adjusted close）",
    simulation,
    benchmark,
    benchmarkWarning,
    corporateActions: visibleEvents,
    dataQuality: {
      sourceName: SOURCE_NAME,
      dataPulledAt: new Date().toISOString(),
      coverageStart: asset.points.at(0)?.date ?? null,
      coverageEnd: asset.points.at(-1)?.date ?? null,
      dataAsOf,
      resolvedPurchaseDate: simulation.resolvedPurchaseDate,
      alignmentRule: input.purchaseDate === simulation.resolvedPurchaseDate ? "輸入日為有效交易日" : "輸入日對齊至下一個可用交易日",
      missingObservationCount: asset.missingObservationCount,
      longestGapDays,
      calculatorVersion: CALCULATOR_VERSION,
      rawSnapshotStatus: "本次預覽保留來源、拉取時間與計算版本；儲存情境時將建立不可變資料快照。",
    },
    disclosures: {
      historicalCounterfactual: true,
      priceReturn: input.returnBasis === "price" ? "納入：供應商提供、已按拆股正規化的日收盤價。未納入：股利。假設股數以相同的拆股正規化單位呈現。" : "未選用",
      totalReturn: input.returnBasis === "total_return" ? "納入：adjusted close 作為股利再投資代理。" : "未選用",
      splits: "納入：可取得的拆股事件與供應商已正規化的價、股基準；不再重複調整股數。其他公司行動可能不完整。",
      transactionCost: input.transactionCostBps > 0 ? `納入：一次性 ${input.transactionCostBps} bps。` : "未納入：目前假設 0 bps。",
      tax: "未納入：稅務受司法管轄區、帳戶與個案影響。",
      fx: "僅於投入幣別與報價幣別一致時計算；跨幣別情境須使用經驗證的歷史 FX 序列。",
      gapHandling: "缺失收盤價不插補；連續日期差距會記錄於資料品質資訊。",
      marketScope: asset.marketType === "taiwan_twse" ? "市場分類：臺股上市（.TW）。仍須自行確認交易制度、整股／零股、漲跌停與資料延遲。" : asset.marketType === "taiwan_otc" ? "市場分類：臺股上櫃（.TWO）。仍須自行確認交易制度、整股／零股、漲跌停與資料延遲。" : asset.marketType === "crypto" ? "市場分類：加密資產。日線取決於資料供應商的交易所與時間桶；市場 24/7、費率、滑價與保管風險未納入。" : asset.marketType === "us_equity" ? "市場分類：美股／ETF 類別。日線回測不模擬盤中觸價、點差、滑價、停牌或委託失敗。" : "市場分類未能可靠辨識；請核對代號、交易所、幣別與資料範圍。",
    },
  };
}
