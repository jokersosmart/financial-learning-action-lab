import { calculateAdvisorBacktest, type AdvisorStrategyInput } from "../shared/advisor";
import { loadChart } from "./simulationEngine";

const SOURCE_NAME = "Yahoo Finance chart data via Manus Data API";
const CALCULATOR_VERSION = "2026.08.26-advisor-v1";

export async function createAdvisorPreview(input: AdvisorStrategyInput) {
  const asset = await loadChart(input.ticker, input.startDate);
  if (asset.currency !== input.investmentCurrency) {
    const error = new Error("CURRENCY_CONVERSION_REQUIRED");
    Object.assign(error, { quoteCurrency: asset.currency, ticker: asset.ticker });
    throw error;
  }
  const backtest = calculateAdvisorBacktest(asset.points, input);
  return {
    asset: { ticker: asset.ticker, name: asset.name, quoteCurrency: asset.currency, exchangeName: asset.exchangeName },
    input,
    backtest,
    dataQuality: {
      sourceName: SOURCE_NAME,
      dataPulledAt: new Date().toISOString(),
      coverageStart: asset.points.at(0)?.date ?? null,
      coverageEnd: asset.points.at(-1)?.date ?? null,
      dataAsOf: backtest.dataAsOf,
      calculatorVersion: CALCULATOR_VERSION,
      alignmentRule: "入場、出場與風險訊號均使用前一交易日及更早資料；交易在下一個交易日收盤價執行。",
      rawSnapshotStatus: "預覽保留策略版本、資金條件、規則、訊號／成交日與資料時間；持久化版本將保存不可變快照。",
    },
    disclosures: {
      historicalBacktest: true,
      capitalProfile: `資金用途：${input.profile.capitalPurpose}；期限：${input.profile.holdingHorizon}；最大可承受回撤：${Math.round(input.profile.maxTolerableDrawdownPct * 100)}%；每筆風險預算：${Math.round(input.profile.riskPerTradePct * 100)}%。這些是使用者設定，不是系統適合度判斷。`,
      exitOrder: `出場優先順序：${input.exitPriority.join(" → ")}。同日多個條件成立時只執行第一個滿足的規則。`,
      addOn: input.addOnThresholdPct === null ? "未啟用加碼。" : `加碼規則：前一交易日收盤低於目前平均成本 ${Math.round(input.addOnThresholdPct * 100)}%，最多 ${input.addOnMaxCount} 次、每次 ${input.addOnAmount}、冷卻 ${input.addOnCooldownTradingDays} 個交易日；加碼新增本金會獨立列示。`,
      execution: "日線回測以訊號日 t-1 的已知收盤資料判定，於 t 日收盤價成交；未納入跳空、滑價、流動性與委託失敗。",
      stops: "固定止損、止盈、移動停利與時間停損是歷史日線條件，不保證真實市場可在門檻價格成交。",
      priceBasis: input.returnBasis === "total_return" ? "使用 adjusted close 作為股利再投資總報酬代理；稅務與部分企業行動未完整重建。" : "使用供應商日收盤價作為價格報酬；不含股利再投入。",
      taxesAndFx: "未納入稅務；投入幣別與報價幣別不一致時停止計算，不自行換匯。",
    },
  };
}
