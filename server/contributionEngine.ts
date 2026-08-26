import { calculateContributionPlan, calculateNoAdditionalContributionPlan, type ContributionPlanInput } from "../shared/contribution";
import { loadChart } from "./simulationEngine";

const SOURCE_NAME = "Yahoo Finance chart data via Manus Data API";
const CALCULATOR_VERSION = "2026.08.26-contribution-v1";

export async function createContributionPreview(input: ContributionPlanInput) {
  const asset = await loadChart(input.ticker, input.startDate);
  if (asset.currency !== input.investmentCurrency) {
    const error = new Error("CURRENCY_CONVERSION_REQUIRED");
    Object.assign(error, { quoteCurrency: asset.currency, ticker: asset.ticker });
    throw error;
  }

  const plan = calculateContributionPlan(asset.points, input);
  const noAdditionalContribution = calculateNoAdditionalContributionPlan(asset.points, input);
  const dataAsOf = plan.dataAsOf;
  const visibleEvents = asset.actions.filter(action => action.date >= plan.resolvedStartDate && action.date <= dataAsOf);
  const longestGapDays = asset.points.reduce((largestGap, point, index, all) => {
    if (index === 0) return largestGap;
    return Math.max(largestGap, Math.round((Date.parse(`${point.date}T00:00:00Z`) - Date.parse(`${all[index - 1].date}T00:00:00Z`)) / 86_400_000));
  }, 0);

  return {
    asset: { ticker: asset.ticker, name: asset.name, quoteCurrency: asset.currency, exchangeName: asset.exchangeName },
    input,
    returnBasisLabel: input.returnBasis === "price" ? "價格報酬（不含股利再投資）" : "股利再投資總報酬代理（adjusted close）",
    plan,
    noAdditionalContribution,
    comparison: {
      continuousContributionEndingValue: plan.metrics.endingValue,
      noAdditionalContributionEndingValue: noAdditionalContribution.metrics.endingValue,
      endingValueDifference: plan.metrics.endingValue - noAdditionalContribution.metrics.endingValue,
      additionalCapital: plan.metrics.totalContributions - noAdditionalContribution.metrics.totalContributions,
      note: "終值差額同時包含後續新增本金與其歷史價格／股利代理變動，不可單獨稱為複利或策略優勢。",
    },
    corporateActions: visibleEvents,
    dataQuality: {
      sourceName: SOURCE_NAME,
      dataPulledAt: new Date().toISOString(),
      coverageStart: asset.points.at(0)?.date ?? null,
      coverageEnd: asset.points.at(-1)?.date ?? null,
      dataAsOf,
      resolvedStartDate: plan.resolvedStartDate,
      alignmentRule: "一次性與定期排程日對齊下一個有效交易日；事件訊號以 t-1 收盤資料判定，於 t 成交。",
      missingObservationCount: asset.missingObservationCount,
      longestGapDays,
      calculatorVersion: CALCULATOR_VERSION,
      rawSnapshotStatus: "預覽保留投入規則、觸發批次、資料來源、拉取時間與計算版本；持久化版本將保存不可變快照。",
    },
    disclosures: {
      historicalContributionPlan: true,
      cashFlow: input.contributionMode === "lump_sum" ? "一次性投入：只有首筆現金流。" : input.contributionMode === "dca" ? `定期定額：依${input.dcaFrequency === "monthly" ? "月" : "季"}排程投入，超過資料截止日的排程不執行並列示。` : "事件投入：觸發訊號使用前一交易日及更早資料，於下一交易日成交。",
      comparison: "持續投入與不再投入的對照，固定首筆日期、金額、報酬基準與成本；終值差額包含後續新增本金，不能單獨稱為複利。",
      priceReturn: input.returnBasis === "price" ? "納入：供應商提供、已按拆股正規化的日收盤價。未納入：股利。" : "未選用",
      totalReturn: input.returnBasis === "total_return" ? "納入：adjusted close 作為股利再投資總報酬代理；稅與部分企業行動未完整重建。" : "未選用",
      transactionCost: input.transactionCostBps > 0 ? `每一筆已執行投入均納入 ${input.transactionCostBps} bps 固定交易成本。` : "未納入交易成本：目前假設 0 bps。",
      taxesAndFx: "未納入稅務；投入幣別與報價幣別不一致時停止計算，不自行換匯。",
      fractionalShares: input.allowFractionalShares ? "已假設允許零股，投入可精確分割。" : "已假設僅能整股；買不到 1 股的批次列為未執行。",
    },
  };
}
