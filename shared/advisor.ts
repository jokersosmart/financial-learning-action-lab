import type { MarketPoint, ReturnBasis } from "./simulation";

export type CapitalPurpose = "long_term" | "education" | "home" | "emergency" | "other";
export type HoldingHorizon = "under_1y" | "one_to_three" | "three_to_seven" | "over_7y";
export type EntryRule = "immediate" | "drawdown" | "sma_cross";
export type ExitReason = "stop_loss" | "trailing_stop" | "take_profit" | "time_stop";
export type AdvisorTradeReason = "entry" | "add_on" | ExitReason;

export type StrategistProfile = {
  capitalPurpose: CapitalPurpose;
  holdingHorizon: HoldingHorizon;
  maxTolerableDrawdownPct: number;
  riskPerTradePct: number;
  capitalBudget: number;
};

export type AdvisorStrategyInput = {
  ticker: string;
  startDate: string;
  initialAmount: number;
  investmentCurrency: string;
  returnBasis: ReturnBasis;
  transactionCostBps: number;
  allowFractionalShares: boolean;
  profile: StrategistProfile;
  strategyName: string;
  strategyVersion: string;
  entryRule: EntryRule;
  entryWindow: number;
  entryThresholdPct: number;
  addOnThresholdPct: number | null;
  addOnMaxCount: number;
  addOnCooldownTradingDays: number;
  addOnAmount: number;
  fixedStopLossPct: number | null;
  fixedTakeProfitPct: number | null;
  trailingStopPct: number | null;
  maxHoldingTradingDays: number | null;
  exitPriority: ExitReason[];
};

export type AdvisorTrade = {
  side: "BUY" | "SELL";
  signalDate: string | null;
  executionDate: string;
  price: number;
  shares: number;
  grossValue: number;
  cost: number;
  reason: AdvisorTradeReason;
  triggerDescription: string;
};

export type AdvisorPoint = {
  date: string;
  value: number;
  returnPct: number;
  drawdownPct: number;
  status: "waiting" | "holding" | "exited";
  close: number;
  adjustedClose?: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  totalContributed: number;
};

export type AdvisorResult = {
  points: AdvisorPoint[];
  trades: AdvisorTrade[];
  metrics: { endingValue: number; totalContributed: number; profitLoss: number; profitLossPct: number; maxDrawdown: number; maxDrawdownDate: string; entryDate: string | null; exitDate: string | null; exitReason: ExitReason | null; holdingTradingDays: number | null; riskBudget: number; addOnCount: number };
  resolvedStartDate: string;
  dataAsOf: string;
};

function priceFor(point: MarketPoint, basis: ReturnBasis) {
  return basis === "total_return" ? point.adjustedClose ?? point.close : point.close;
}

function roundedShares(value: number, allowFractionalShares: boolean) {
  return allowFractionalShares ? value : Math.floor(value);
}

function average(values: number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function resolveStartIndex(points: MarketPoint[], date: string) {
  return points.findIndex(point => point.date >= date);
}

function detectEntry(points: MarketPoint[], index: number, input: AdvisorStrategyInput) {
  if (input.entryRule === "immediate") return { triggered: true, description: "開始日後第一個有效交易日投入" };
  const signalIndex = index - 1;
  if (signalIndex < input.entryWindow) return { triggered: false, description: "暖機資料不足" };
  const current = priceFor(points[signalIndex], input.returnBasis);
  if (input.entryRule === "drawdown") {
    const prices = points.slice(signalIndex - input.entryWindow + 1, signalIndex + 1).map(point => priceFor(point, input.returnBasis));
    const peak = Math.max(...prices);
    const drawdown = current / peak - 1;
    const prior = points.slice(signalIndex - input.entryWindow, signalIndex).map(point => priceFor(point, input.returnBasis));
    const priorPeak = prior.length ? Math.max(...prior) : peak;
    const previousDrawdown = prior.length ? prior.at(-1)! / priorPeak - 1 : 0;
    return { triggered: drawdown <= -input.entryThresholdPct && previousDrawdown > -input.entryThresholdPct, description: `${input.entryWindow} 日內自高點回檔 ${Math.round(input.entryThresholdPct * 100)}%` };
  }
  const currentSma = average(points.slice(signalIndex - input.entryWindow + 1, signalIndex + 1).map(point => priceFor(point, input.returnBasis)));
  const priorSma = average(points.slice(signalIndex - input.entryWindow, signalIndex).map(point => priceFor(point, input.returnBasis)));
  const previous = priceFor(points[signalIndex - 1], input.returnBasis);
  return { triggered: previous <= priorSma && current > currentSma, description: `收盤價上穿 ${input.entryWindow} 日均線` };
}

function detectExit(previousPrice: number, knownHigh: number, averageCost: number, heldTradingDays: number, input: AdvisorStrategyInput) {
  const matches = new Map<ExitReason, string>();
  if (input.fixedStopLossPct !== null && previousPrice <= averageCost * (1 - input.fixedStopLossPct)) matches.set("stop_loss", `收盤低於平均成本 ${Math.round(input.fixedStopLossPct * 100)}%`);
  if (input.trailingStopPct !== null && previousPrice <= knownHigh * (1 - input.trailingStopPct)) matches.set("trailing_stop", `收盤自已知高水位回落 ${Math.round(input.trailingStopPct * 100)}%`);
  if (input.fixedTakeProfitPct !== null && previousPrice >= averageCost * (1 + input.fixedTakeProfitPct)) matches.set("take_profit", `收盤高於平均成本 ${Math.round(input.fixedTakeProfitPct * 100)}%`);
  if (input.maxHoldingTradingDays !== null && heldTradingDays >= input.maxHoldingTradingDays) matches.set("time_stop", `持有達 ${input.maxHoldingTradingDays} 個交易日`);
  for (const reason of input.exitPriority) {
    const description = matches.get(reason);
    if (description) return { reason, description };
  }
  return null;
}

function detectAddOn(previousPrice: number, averageCost: number, index: number, lastAddIndex: number | null, addOnCount: number, totalContributed: number, input: AdvisorStrategyInput) {
  if (input.addOnThresholdPct === null || input.addOnAmount <= 0 || input.addOnMaxCount <= 0) return null;
  if (addOnCount >= input.addOnMaxCount || totalContributed >= input.profile.capitalBudget) return null;
  if (lastAddIndex !== null && index - lastAddIndex <= input.addOnCooldownTradingDays) return null;
  if (previousPrice > averageCost * (1 - input.addOnThresholdPct)) return null;
  return { description: `收盤低於目前平均成本 ${Math.round(input.addOnThresholdPct * 100)}%，在剩餘資金預算內加碼` };
}

export function calculateAdvisorBacktest(sourcePoints: MarketPoint[], input: AdvisorStrategyInput): AdvisorResult {
  const points = sourcePoints.filter(point => Number.isFinite(point.close) && point.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  const startIndex = resolveStartIndex(points, input.startDate);
  if (startIndex < 0) throw new Error("OUT_OF_RANGE");
  if (input.profile.capitalBudget < input.initialAmount) throw new Error("CAPITAL_BUDGET_TOO_SMALL");
  const costRate = input.transactionCostBps / 10_000;
  let cash = input.initialAmount;
  let shares = 0;
  let averageCost = 0;
  let totalCostBasis = 0;
  let totalContributed = input.initialAmount;
  let entryIndex: number | null = null;
  let exitReason: ExitReason | null = null;
  let exitDate: string | null = null;
  let knownHigh = 0;
  let peak = input.initialAmount;
  let maxDrawdown = 0;
  let maxDrawdownDate = points[startIndex].date;
  let addOnCount = 0;
  let lastAddIndex: number | null = null;
  const trades: AdvisorTrade[] = [];
  const resultPoints: AdvisorPoint[] = [];

  for (let index = startIndex; index < points.length; index += 1) {
    const point = points[index];
    const price = priceFor(point, input.returnBasis);
    if (shares === 0 && exitDate === null) {
      const entry = index === startIndex && input.entryRule === "immediate" ? { triggered: true, description: "開始日後第一個有效交易日投入" } : detectEntry(points, index, input);
      if (entry.triggered) {
        const grossValue = cash / (1 + costRate);
        const boughtShares = roundedShares(grossValue / price, input.allowFractionalShares);
        if (boughtShares <= 0) throw new Error("INSUFFICIENT_CAPITAL");
        const usedGross = boughtShares * price;
        const cost = usedGross * costRate;
        cash -= usedGross + cost;
        shares = boughtShares;
        totalCostBasis = usedGross + cost;
        averageCost = totalCostBasis / shares;
        entryIndex = index;
        knownHigh = price;
        trades.push({ side: "BUY", signalDate: input.entryRule === "immediate" ? null : points[index - 1]?.date ?? null, executionDate: point.date, price, shares, grossValue: usedGross, cost, reason: "entry", triggerDescription: entry.description });
      }
    } else if (shares > 0 && entryIndex !== null && index > entryIndex) {
      const priorPrice = priceFor(points[index - 1], input.returnBasis);
      knownHigh = Math.max(knownHigh, priorPrice);
      const exit = detectExit(priorPrice, knownHigh, averageCost, index - entryIndex, input);
      if (exit) {
        const grossValue = shares * price;
        const cost = grossValue * costRate;
        cash += grossValue - cost;
        trades.push({ side: "SELL", signalDate: points[index - 1].date, executionDate: point.date, price, shares, grossValue, cost, reason: exit.reason, triggerDescription: exit.description });
        shares = 0;
        exitReason = exit.reason;
        exitDate = point.date;
      } else {
        const addOn = detectAddOn(priorPrice, averageCost, index, lastAddIndex, addOnCount, totalContributed, input);
        if (addOn) {
          const allocation = Math.min(input.addOnAmount, input.profile.capitalBudget - totalContributed);
          const grossValue = allocation / (1 + costRate);
          const boughtShares = roundedShares(grossValue / price, input.allowFractionalShares);
          if (boughtShares > 0) {
            const usedGross = boughtShares * price;
            const cost = usedGross * costRate;
            cash += allocation - usedGross - cost;
            totalContributed += allocation;
            shares += boughtShares;
            totalCostBasis += usedGross + cost;
            averageCost = totalCostBasis / shares;
            addOnCount += 1;
            lastAddIndex = index;
            trades.push({ side: "BUY", signalDate: points[index - 1].date, executionDate: point.date, price, shares: boughtShares, grossValue: usedGross, cost, reason: "add_on", triggerDescription: addOn.description });
          }
        }
      }
    }
    const value = cash + shares * price;
    if (value >= peak) peak = value;
    const drawdownPct = peak > 0 ? value / peak - 1 : 0;
    if (drawdownPct < maxDrawdown) { maxDrawdown = drawdownPct; maxDrawdownDate = point.date; }
    resultPoints.push({ date: point.date, value, returnPct: value / totalContributed - 1, drawdownPct, status: shares > 0 ? "holding" : exitDate ? "exited" : "waiting", close: point.close, adjustedClose: point.adjustedClose, open: point.open, high: point.high, low: point.low, volume: point.volume, totalContributed });
  }
  const finalPoint = resultPoints.at(-1);
  if (!finalPoint) throw new Error("NO_TRADING_DATA");
  return { points: resultPoints, trades, resolvedStartDate: points[startIndex].date, dataAsOf: finalPoint.date, metrics: { endingValue: finalPoint.value, totalContributed, profitLoss: finalPoint.value - totalContributed, profitLossPct: finalPoint.value / totalContributed - 1, maxDrawdown, maxDrawdownDate, entryDate: entryIndex === null ? null : points[entryIndex].date, exitDate, exitReason, holdingTradingDays: entryIndex === null ? null : (exitDate ? points.findIndex(point => point.date === exitDate) - entryIndex : points.length - 1 - entryIndex), riskBudget: input.initialAmount * input.profile.riskPerTradePct, addOnCount } };
}
