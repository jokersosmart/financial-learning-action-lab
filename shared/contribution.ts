import type { MarketPoint, ReturnBasis } from "./simulation";

export type ContributionMode = "lump_sum" | "dca" | "event";
export type DcaFrequency = "monthly" | "quarterly";
export type EventRule = "drawdown" | "sma_cross" | "specified_dates";

export type ContributionPlanInput = {
  ticker: string;
  startDate: string;
  initialAmount: number;
  contributionMode: ContributionMode;
  contributionAmount: number;
  dcaFrequency: DcaFrequency;
  dcaPeriods: number;
  eventRule: EventRule;
  eventThresholdPct: number;
  eventWindow: number;
  eventDates: string[];
  maxEventContributions: number;
  cooldownTradingDays: number;
  investmentCurrency: string;
  returnBasis: ReturnBasis;
  transactionCostBps: number;
  allowFractionalShares: boolean;
};

export type ContributionBatch = {
  requestedDate: string;
  signalDate: string | null;
  executionDate: string;
  source: "initial" | "dca" | "event";
  eventRule: EventRule | null;
  triggerLabel: string;
  plannedAmount: number;
  price: number;
  shares: number;
  cost: number;
  endingValue: number;
  profitLoss: number;
  profitLossPct: number;
};

export type ContributionPoint = {
  date: string;
  value: number;
  contributedCapital: number;
  profitLoss: number;
  profitLossPct: number;
  drawdownPct: number;
  price: number;
  adjustedClose?: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  contributionCount: number;
};

export type ContributionMetrics = {
  totalContributions: number;
  endingValue: number;
  profitLoss: number;
  profitLossPct: number;
  moneyWeightedAnnualReturn: number | null;
  maxDrawdown: number;
  maxDrawdownDate: string;
  profitableBatchCount: number;
  losingBatchCount: number;
  profitableBatchRatio: number | null;
  losingBatchRatio: number | null;
  executedContributionCount: number;
  skippedContributionCount: number;
};

export type ContributionPlanResult = {
  points: ContributionPoint[];
  batches: ContributionBatch[];
  metrics: ContributionMetrics;
  resolvedStartDate: string;
  dataAsOf: string;
  skippedSchedules: Array<{ requestedDate: string; reason: string }>;
};

function toUtcDate(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

function isoDate(value: Date) {
  return value.toISOString().slice(0, 10);
}

function priceFor(point: MarketPoint, basis: ReturnBasis) {
  return basis === "total_return" ? point.adjustedClose ?? point.close : point.close;
}

function roundedShares(value: number, allowFractionalShares: boolean) {
  return allowFractionalShares ? value : Math.floor(value);
}

function average(values: number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function findExecutionIndex(points: MarketPoint[], requestedDate: string) {
  return points.findIndex(point => point.date >= requestedDate);
}

function addMonths(startDate: string, months: number) {
  const date = toUtcDate(startDate);
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const endOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(originalDay, endOfMonth));
  return isoDate(date);
}

function xnpv(rate: number, cashflows: Array<{ date: string; amount: number }>) {
  const firstDate = Date.parse(`${cashflows[0].date}T00:00:00Z`);
  return cashflows.reduce((sum, flow) => {
    const days = (Date.parse(`${flow.date}T00:00:00Z`) - firstDate) / 86_400_000;
    return sum + flow.amount / Math.pow(1 + rate, days / 365.2425);
  }, 0);
}

function calculateXirr(cashflows: Array<{ date: string; amount: number }>) {
  if (cashflows.length < 2 || !cashflows.some(flow => flow.amount < 0) || !cashflows.some(flow => flow.amount > 0)) return null;
  let low = -0.9999;
  let high = 10;
  let lowValue = xnpv(low, cashflows);
  let highValue = xnpv(high, cashflows);
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || lowValue * highValue > 0) return null;
  for (let index = 0; index < 100; index += 1) {
    const middle = (low + high) / 2;
    const value = xnpv(middle, cashflows);
    if (Math.abs(value) < 0.000001) return middle;
    if (value * lowValue > 0) {
      low = middle;
      lowValue = value;
    } else {
      high = middle;
      highValue = value;
    }
  }
  return (low + high) / 2;
}

type PendingContribution = {
  requestedDate: string;
  signalDate: string | null;
  executionIndex: number;
  source: ContributionBatch["source"];
  eventRule: EventRule | null;
  triggerLabel: string;
  plannedAmount: number;
};

function buildDcaSchedules(points: MarketPoint[], input: ContributionPlanInput, startIndex: number) {
  const schedules: PendingContribution[] = [];
  const skipped: Array<{ requestedDate: string; reason: string }> = [];
  for (let period = 1; period < input.dcaPeriods; period += 1) {
    const requestedDate = addMonths(input.startDate, period * (input.dcaFrequency === "monthly" ? 1 : 3));
    const executionIndex = findExecutionIndex(points, requestedDate);
    if (executionIndex < 0) {
      skipped.push({ requestedDate, reason: "資料截止日在排程日之前，未執行後續投入。" });
      continue;
    }
    if (executionIndex <= startIndex) continue;
    schedules.push({ requestedDate, signalDate: null, executionIndex, source: "dca", eventRule: null, triggerLabel: input.dcaFrequency === "monthly" ? "每月定期定額" : "每季定期定額", plannedAmount: input.contributionAmount });
  }
  return { schedules, skipped };
}

function buildEventSchedules(points: MarketPoint[], input: ContributionPlanInput, startIndex: number) {
  const schedules: PendingContribution[] = [];
  const skipped: Array<{ requestedDate: string; reason: string }> = [];
  let lastExecutionIndex = -Infinity;
  let triggerCount = 0;
  const requestedEventDates = new Set(input.eventDates);

  for (let index = startIndex + 1; index < points.length && triggerCount < input.maxEventContributions; index += 1) {
    const signalIndex = index - 1;
    const signalDate = points[signalIndex].date;
    if (index - lastExecutionIndex <= input.cooldownTradingDays) continue;
    let triggered = false;
    let triggerLabel = "";
    if (input.eventRule === "specified_dates") {
      triggered = requestedEventDates.has(signalDate);
      triggerLabel = "指定日期事件";
    } else if (input.eventRule === "drawdown") {
      if (signalIndex + 1 < input.eventWindow) continue;
      const prices = points.slice(Math.max(0, signalIndex - input.eventWindow + 1), signalIndex + 1).map(point => priceFor(point, input.returnBasis));
      const current = prices.at(-1) ?? 0;
      const peak = Math.max(...prices);
      const drawdown = peak > 0 ? current / peak - 1 : 0;
      const previousPrices = points.slice(Math.max(0, signalIndex - input.eventWindow), signalIndex).map(point => priceFor(point, input.returnBasis));
      const previousPeak = previousPrices.length > 0 ? Math.max(...previousPrices) : peak;
      const previousDrawdown = previousPeak > 0 && previousPrices.length > 0 ? (previousPrices.at(-1)! / previousPeak) - 1 : 0;
      triggered = drawdown <= -input.eventThresholdPct && previousDrawdown > -input.eventThresholdPct;
      triggerLabel = `${input.eventWindow} 日內自高點回檔 ${Math.round(input.eventThresholdPct * 100)}%`;
    } else {
      if (signalIndex + 1 < input.eventWindow + 1) continue;
      const currentSeries = points.slice(signalIndex - input.eventWindow + 1, signalIndex + 1).map(point => priceFor(point, input.returnBasis));
      const previousSeries = points.slice(signalIndex - input.eventWindow, signalIndex).map(point => priceFor(point, input.returnBasis));
      const currentSma = average(currentSeries);
      const previousSma = average(previousSeries);
      const currentPrice = priceFor(points[signalIndex], input.returnBasis);
      const previousPrice = priceFor(points[signalIndex - 1], input.returnBasis);
      triggered = previousPrice <= previousSma && currentPrice > currentSma;
      triggerLabel = `收盤價上穿 ${input.eventWindow} 日均線`;
    }
    if (!triggered) continue;
    schedules.push({ requestedDate: signalDate, signalDate, executionIndex: index, source: "event", eventRule: input.eventRule, triggerLabel, plannedAmount: input.contributionAmount });
    lastExecutionIndex = index;
    triggerCount += 1;
  }
  return { schedules, skipped };
}

export function calculateContributionPlan(sourcePoints: MarketPoint[], input: ContributionPlanInput): ContributionPlanResult {
  const points = sourcePoints.filter(point => Number.isFinite(point.close) && point.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  const startIndex = findExecutionIndex(points, input.startDate);
  if (startIndex < 0) throw new Error("OUT_OF_RANGE");
  if (input.initialAmount <= 0 || input.contributionAmount < 0) throw new Error("INVALID_CONTRIBUTION_AMOUNT");
  const initialSchedule: PendingContribution = { requestedDate: input.startDate, signalDate: null, executionIndex: startIndex, source: "initial", eventRule: null, triggerLabel: "首筆投入", plannedAmount: input.initialAmount };
  let scheduleResult: { schedules: PendingContribution[]; skipped: Array<{ requestedDate: string; reason: string }> } = { schedules: [], skipped: [] };
  if (input.contributionMode === "dca") scheduleResult = buildDcaSchedules(points, input, startIndex);
  if (input.contributionMode === "event") scheduleResult = buildEventSchedules(points, input, startIndex);
  const schedulesByIndex = new Map<number, PendingContribution[]>();
  for (const schedule of [initialSchedule, ...scheduleResult.schedules]) {
    const atIndex = schedulesByIndex.get(schedule.executionIndex) ?? [];
    atIndex.push(schedule);
    schedulesByIndex.set(schedule.executionIndex, atIndex);
  }

  const costRate = input.transactionCostBps / 10_000;
  let totalShares = 0;
  let totalContributions = 0;
  let runningPeak = 0;
  let maxDrawdown = 0;
  let maxDrawdownDate = points[startIndex].date;
  const batches: ContributionBatch[] = [];
  const resultPoints: ContributionPoint[] = [];

  for (let index = startIndex; index < points.length; index += 1) {
    const point = points[index];
    const price = priceFor(point, input.returnBasis);
    for (const schedule of schedulesByIndex.get(index) ?? []) {
      const grossValue = schedule.plannedAmount / (1 + costRate);
      const shares = roundedShares(grossValue / price, input.allowFractionalShares);
      if (shares <= 0) {
        scheduleResult.skipped.push({ requestedDate: schedule.requestedDate, reason: "金額不足以在整股與成本假設下買入 1 股。" });
        continue;
      }
      const usedGross = shares * price;
      const cost = usedGross * costRate;
      const actualAmount = usedGross + cost;
      totalShares += shares;
      totalContributions += actualAmount;
      batches.push({ requestedDate: schedule.requestedDate, signalDate: schedule.signalDate, executionDate: point.date, source: schedule.source, eventRule: schedule.eventRule, triggerLabel: schedule.triggerLabel, plannedAmount: actualAmount, price, shares, cost, endingValue: 0, profitLoss: 0, profitLossPct: 0 });
    }
    const value = totalShares * price;
    if (value >= runningPeak) runningPeak = value;
    const drawdownPct = runningPeak > 0 ? value / runningPeak - 1 : 0;
    if (drawdownPct < maxDrawdown) {
      maxDrawdown = drawdownPct;
      maxDrawdownDate = point.date;
    }
    resultPoints.push({ date: point.date, value, contributedCapital: totalContributions, profitLoss: value - totalContributions, profitLossPct: totalContributions > 0 ? value / totalContributions - 1 : 0, drawdownPct, price: point.close, adjustedClose: point.adjustedClose, open: point.open, high: point.high, low: point.low, volume: point.volume, contributionCount: batches.length });
  }
  const finalPoint = resultPoints.at(-1);
  if (!finalPoint || totalContributions <= 0) throw new Error("INSUFFICIENT_CAPITAL");
  const finalPrice = priceFor(points.at(-1)!, input.returnBasis);
  const settledBatches = batches.map(batch => {
    const endingValue = batch.shares * finalPrice;
    const profitLoss = endingValue - batch.plannedAmount;
    return { ...batch, endingValue, profitLoss, profitLossPct: profitLoss / batch.plannedAmount };
  });
  const profitableBatchCount = settledBatches.filter(batch => batch.profitLoss > 0).length;
  const losingBatchCount = settledBatches.filter(batch => batch.profitLoss < 0).length;
  const cashflows = [...settledBatches.map(batch => ({ date: batch.executionDate, amount: -batch.plannedAmount })), { date: finalPoint.date, amount: finalPoint.value }].sort((a, b) => a.date.localeCompare(b.date));

  return {
    points: resultPoints,
    batches: settledBatches,
    resolvedStartDate: points[startIndex].date,
    dataAsOf: finalPoint.date,
    skippedSchedules: scheduleResult.skipped,
    metrics: {
      totalContributions,
      endingValue: finalPoint.value,
      profitLoss: finalPoint.value - totalContributions,
      profitLossPct: finalPoint.value / totalContributions - 1,
      moneyWeightedAnnualReturn: calculateXirr(cashflows),
      maxDrawdown,
      maxDrawdownDate,
      profitableBatchCount,
      losingBatchCount,
      profitableBatchRatio: settledBatches.length > 0 ? profitableBatchCount / settledBatches.length : null,
      losingBatchRatio: settledBatches.length > 0 ? losingBatchCount / settledBatches.length : null,
      executedContributionCount: settledBatches.length,
      skippedContributionCount: scheduleResult.skipped.length,
    },
  };
}

export function calculateNoAdditionalContributionPlan(sourcePoints: MarketPoint[], input: ContributionPlanInput) {
  return calculateContributionPlan(sourcePoints, { ...input, contributionMode: "lump_sum", contributionAmount: 0, dcaPeriods: 1, maxEventContributions: 0 });
}
