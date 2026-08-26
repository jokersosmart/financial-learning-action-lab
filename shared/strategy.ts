import type { MarketPoint, ReturnBasis } from "./simulation";

export type RebalanceFrequency = "monthly" | "quarterly";
export type ExitRule = "short_ma" | "rebalance_only";

export type StrategyInput = {
  universeTickers: string[];
  startDate: string;
  initialAmount: number;
  investmentCurrency: string;
  returnBasis: ReturnBasis;
  benchmarkTicker: string;
  momentumLookback: number;
  shortMaWindow: number;
  longMaWindow: number;
  rebalanceFrequency: RebalanceFrequency;
  exitRule: ExitRule;
  transactionCostBps: number;
};

export type StrategySignal = {
  date: string;
  ticker: string;
  momentum: number;
  smaShort: number;
  smaLong: number;
  trendEligible: boolean;
  rank: number | null;
};

export type StrategyTrade = {
  signalDate: string;
  executionDate: string;
  ticker: string;
  side: "BUY" | "SELL";
  price: number;
  shares: number;
  grossValue: number;
  cost: number;
  reason: "monthly_rebalance" | "trend_exit";
};

export type StrategyPoint = {
  date: string;
  value: number;
  returnPct: number;
  drawdownPct: number;
  holdingTicker: string | null;
  cashWeight: number;
  isHighWaterMark: boolean;
};

export type StrategyMetrics = {
  endingValue: number;
  cumulativeReturn: number;
  annualizedReturn: number | null;
  maxDrawdown: number;
  maxDrawdownDate: string;
  highWaterDate: string;
  durationDays: number;
  tradeCount: number;
  winRate: number | null;
};

export type StrategyBacktest = {
  points: StrategyPoint[];
  signals: StrategySignal[];
  trades: StrategyTrade[];
  metrics: StrategyMetrics;
  resolvedStartDate: string;
  dataAsOf: string;
};

function priceFor(point: MarketPoint, basis: ReturnBasis) {
  return basis === "total_return" ? point.adjustedClose ?? point.close : point.close;
}

function average(values: number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function dayDistance(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function isRebalanceDate(dates: string[], index: number, frequency: RebalanceFrequency) {
  if (index === 0) return true;
  if (dates[index - 1].slice(0, 7) === dates[index].slice(0, 7)) return false;
  if (frequency === "monthly") return true;
  const month = Number(dates[index].slice(5, 7));
  return month === 1 || month === 4 || month === 7 || month === 10;
}

function latestAtOrBefore(points: MarketPoint[], date: string) {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    if (points[index].date <= date) return points[index];
  }
  return undefined;
}

function pointsUntil(points: MarketPoint[], date: string) {
  let end = points.findIndex(point => point.date > date);
  if (end === -1) end = points.length;
  return points.slice(0, end);
}

function makeSignal(ticker: string, points: MarketPoint[], signalDate: string, input: StrategyInput): StrategySignal | null {
  const history = pointsUntil(points, signalDate);
  const minimumObservations = Math.max(input.momentumLookback + 1, input.longMaWindow);
  if (history.length < minimumObservations) return null;

  const closes = history.map(point => priceFor(point, input.returnBasis));
  const latest = closes.at(-1);
  const momentumBase = closes.at(-(input.momentumLookback + 1));
  if (!latest || !momentumBase) return null;

  const smaShort = average(closes.slice(-input.shortMaWindow));
  const smaLong = average(closes.slice(-input.longMaWindow));
  const momentum = latest / momentumBase - 1;
  return { date: signalDate, ticker, momentum, smaShort, smaLong, trendEligible: latest > smaShort && latest > smaLong, rank: null };
}

export function calculateStrategyBacktest(seriesByTicker: Record<string, MarketPoint[]>, input: StrategyInput): StrategyBacktest {
  const normalizedSeries = Object.fromEntries(
    Object.entries(seriesByTicker).map(([ticker, points]) => [ticker, [...points].filter(point => Number.isFinite(point.close) && point.close > 0).sort((a, b) => a.date.localeCompare(b.date))])
  ) as Record<string, MarketPoint[]>;
  const dates = Array.from(new Set(Object.values(normalizedSeries).flatMap(points => points.map(point => point.date)))).filter(date => date >= input.startDate).sort();
  if (dates.length < Math.max(input.momentumLookback + 2, input.longMaWindow + 2)) throw new Error("INSUFFICIENT_HISTORY");

  const costRate = input.transactionCostBps / 10_000;
  let cash = input.initialAmount;
  let holdingTicker: string | null = null;
  let shares = 0;
  let entryGross = 0;
  let runningPeak = input.initialAmount;
  let highWaterDate = dates[0];
  let maxDrawdown = 0;
  let maxDrawdownDate = dates[0];
  const signals: StrategySignal[] = [];
  const trades: StrategyTrade[] = [];
  const points: StrategyPoint[] = [];
  let closedTrades = 0;
  let winningTrades = 0;

  const sellHolding = (executionDate: string, signalDate: string, reason: StrategyTrade["reason"]) => {
    if (!holdingTicker || shares <= 0) return;
    const point = latestAtOrBefore(normalizedSeries[holdingTicker], executionDate);
    if (!point) return;
    const price = priceFor(point, input.returnBasis);
    const grossValue = shares * price;
    const cost = grossValue * costRate;
    cash += grossValue - cost;
    trades.push({ signalDate, executionDate, ticker: holdingTicker, side: "SELL", price, shares, grossValue, cost, reason });
    closedTrades += 1;
    if (grossValue - cost > entryGross) winningTrades += 1;
    shares = 0;
    holdingTicker = null;
    entryGross = 0;
  };

  const buyHolding = (ticker: string, executionDate: string, signalDate: string) => {
    const point = latestAtOrBefore(normalizedSeries[ticker], executionDate);
    if (!point || cash <= 0) return;
    const price = priceFor(point, input.returnBasis);
    const grossValue = cash / (1 + costRate);
    const cost = grossValue * costRate;
    shares = grossValue / price;
    cash = 0;
    holdingTicker = ticker;
    entryGross = grossValue + cost;
    trades.push({ signalDate, executionDate, ticker, side: "BUY", price, shares, grossValue, cost, reason: "monthly_rebalance" });
  };

  dates.forEach((date, index) => {
    const signalDate = dates[index - 1];
    if (signalDate && holdingTicker && input.exitRule === "short_ma") {
      const holdingSignal = makeSignal(holdingTicker, normalizedSeries[holdingTicker], signalDate, input);
      if (holdingSignal && !holdingSignal.trendEligible) sellHolding(date, signalDate, "trend_exit");
    }

    if (signalDate && isRebalanceDate(dates, index, input.rebalanceFrequency)) {
      const eligible = input.universeTickers.flatMap(ticker => {
        const signal = makeSignal(ticker, normalizedSeries[ticker] ?? [], signalDate, input);
        return signal ? [signal] : [];
      }).filter(signal => signal.trendEligible).sort((a, b) => b.momentum - a.momentum).map((signal, signalIndex) => ({ ...signal, rank: signalIndex + 1 }));
      signals.push(...eligible);
      const selected = eligible[0]?.ticker ?? null;
      if (selected !== holdingTicker) {
        sellHolding(date, signalDate, "monthly_rebalance");
        if (selected) buyHolding(selected, date, signalDate);
      }
    }

    const holdingPoint = holdingTicker ? latestAtOrBefore(normalizedSeries[holdingTicker], date) : undefined;
    const holdingValue = holdingTicker && holdingPoint ? shares * priceFor(holdingPoint, input.returnBasis) : 0;
    const value = cash + holdingValue;
    if (value >= runningPeak) {
      runningPeak = value;
      highWaterDate = date;
    }
    const drawdownPct = value / runningPeak - 1;
    if (drawdownPct < maxDrawdown) {
      maxDrawdown = drawdownPct;
      maxDrawdownDate = date;
    }
    points.push({ date, value, returnPct: value / input.initialAmount - 1, drawdownPct, holdingTicker, cashWeight: value > 0 ? cash / value : 1, isHighWaterMark: date === highWaterDate });
  });

  const finalPoint = points.at(-1);
  if (!finalPoint) throw new Error("INSUFFICIENT_HISTORY");
  const durationDays = dayDistance(points[0].date, finalPoint.date);
  return {
    points,
    signals,
    trades,
    resolvedStartDate: points[0].date,
    dataAsOf: finalPoint.date,
    metrics: {
      endingValue: finalPoint.value,
      cumulativeReturn: finalPoint.returnPct,
      annualizedReturn: durationDays >= 2 ? Math.pow(finalPoint.value / input.initialAmount, 365.2425 / durationDays) - 1 : null,
      maxDrawdown,
      maxDrawdownDate,
      highWaterDate,
      durationDays,
      tradeCount: trades.length,
      winRate: closedTrades > 0 ? winningTrades / closedTrades : null,
    },
  };
}
