import { calculateBenchmarkReturn, type MarketPoint } from "../shared/simulation";
import { calculateStrategyBacktest, type StrategyInput } from "../shared/strategy";
import { loadChart } from "./simulationEngine";

const SOURCE_NAME = "Yahoo Finance chart data via Manus Data API";
const CALCULATOR_VERSION = "2026.08.26-strategy-v1";
const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

function warmupStartDate(startDate: string, input: StrategyInput) {
  const requiredTradingDays = Math.max(input.momentumLookback + 1, input.longMaWindow) + 5;
  return new Date(Date.parse(`${startDate}T00:00:00Z`) - requiredTradingDays * 3 * 86_400_000).toISOString().slice(0, 10);
}

export async function createStrategyPreview(input: StrategyInput) {
  const seriesByTicker: Record<string, MarketPoint[]> = {};
  const universe: Array<{ ticker: string; name: string; exchangeName: string; quoteCurrency: string; coverageStart: string | null; coverageEnd: string | null }> = [];
  const chartStartDate = warmupStartDate(input.startDate, input);

  for (const ticker of input.universeTickers) {
    const asset = await loadChart(ticker, chartStartDate);
    if (asset.currency !== input.investmentCurrency) {
      const error = new Error("CURRENCY_CONVERSION_REQUIRED");
      Object.assign(error, { quoteCurrency: asset.currency, ticker: asset.ticker });
      throw error;
    }
    seriesByTicker[asset.ticker] = asset.points;
    universe.push({ ticker: asset.ticker, name: asset.name, exchangeName: asset.exchangeName, quoteCurrency: asset.currency, coverageStart: asset.points.at(0)?.date ?? null, coverageEnd: asset.points.at(-1)?.date ?? null });
    await pause(600);
  }

  const strategy = calculateStrategyBacktest(seriesByTicker, { ...input, universeTickers: universe.map(asset => asset.ticker) });
  let benchmark: { ticker: string; cumulativeReturn: number } | null = null;
  let benchmarkWarning: string | null = null;
  try {
    const benchmarkData = await loadChart(input.benchmarkTicker, strategy.resolvedStartDate);
    const benchmarkReturn = calculateBenchmarkReturn(benchmarkData.points, strategy.resolvedStartDate, strategy.dataAsOf, input.returnBasis);
    benchmark = benchmarkReturn ? { ticker: benchmarkData.ticker, cumulativeReturn: benchmarkReturn.cumulativeReturn } : null;
    if (!benchmark) benchmarkWarning = "基準資料無法完全對齊回測區間，因此未顯示比較。";
  } catch {
    benchmarkWarning = "目前無法取得指定大盤基準資料；策略回測結果未受影響。";
  }

  const rebalanceLabel = input.rebalanceFrequency === "monthly" ? "月度" : "季度";
  const exitLabel = input.exitRule === "short_ma" ? `收盤跌破 ${input.shortMaWindow} 日均線後轉為現金` : "持有至下一個再平衡日";

  return {
    input,
    universe,
    strategy,
    chartSeries: Object.fromEntries(Object.entries(seriesByTicker).map(([ticker, points]) => [ticker, points.filter(point => point.date >= strategy.resolvedStartDate && point.date <= strategy.dataAsOf)])),
    benchmark,
    benchmarkWarning,
    dataQuality: {
      sourceName: SOURCE_NAME,
      dataPulledAt: new Date().toISOString(),
      coverageStart: strategy.resolvedStartDate,
      coverageEnd: strategy.dataAsOf,
      calculatorVersion: CALCULATOR_VERSION,
      signalExecutionRule: "訊號使用前一個交易日及更早的收盤資料；交易在下一個交易日的收盤價執行。",
      universeWarning: "自訂今日可見股票池可能產生存活者偏誤；本回測不代表當時完整可投資宇宙。",
      rawSnapshotStatus: "預覽保留來源、資料時間、規則與計算版本；持久化版本將保存不可變快照。",
    },
    disclosures: {
      historicalBacktest: true,
      informationLag: "已納入至少一個交易日的訊號／成交間隔，避免以同日收盤價產生訊號又同日成交。",
      transactionCost: `已納入每次進出 ${input.transactionCostBps} bps 的固定交易成本；未納入滑價、流動性與市場衝擊。`,
      ruleConfiguration: `再平衡：${rebalanceLabel}。出場：${exitLabel}。`,
      survivorshipBias: "可能存在：自訂今日可見股票池以目前可查代號為主，未重建歷史下市、併購或指數成分變動。",
      overfitting: "此為樣本內規則研究，未經樣本外驗證；正報酬不代表規則對未來有效。",
      taxesAndFx: "未納入稅務；投入幣別與各標的報價幣別不一致時，系統停止計算而不自行換匯。",
    },
  };
}
