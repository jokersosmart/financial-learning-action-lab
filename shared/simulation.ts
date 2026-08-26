export type ReturnBasis = "price" | "total_return";

export type CorporateAction = {
  date: string;
  type: "dividend" | "split";
  label: string;
  amount?: number;
  splitFrom?: number;
  splitTo?: number;
};

export type MarketPoint = {
  date: string;
  close: number;
  adjustedClose?: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
};

export type SimulationInput = {
  ticker: string;
  purchaseDate: string;
  initialAmount: number;
  investmentCurrency: string;
  returnBasis: ReturnBasis;
  benchmarkTicker?: string;
  transactionCostBps: number;
  allowFractionalShares: boolean;
};

export type SimulationPoint = {
  date: string;
  value: number;
  returnPct: number;
  drawdownPct: number;
  close: number;
  adjustedClose?: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  isHighWaterMark: boolean;
};

export type SimulationMetrics = {
  sharesPurchased: number;
  entryPrice: number;
  endingValue: number;
  cumulativeReturn: number;
  annualizedReturn: number | null;
  maxDrawdown: number;
  maxDrawdownDate: string;
  highWaterDate: string;
  durationDays: number;
};

export type SimulationResult = {
  points: SimulationPoint[];
  metrics: SimulationMetrics;
  resolvedPurchaseDate: string;
};

function dateDistanceInDays(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function roundedShares(value: number, allowFractionalShares: boolean) {
  return allowFractionalShares ? value : Math.floor(value);
}

export function resolvePurchaseIndex(points: MarketPoint[], purchaseDate: string) {
  return points.findIndex(point => point.date >= purchaseDate);
}

export function calculateSimulation(
  sourcePoints: MarketPoint[],
  input: SimulationInput,
  _actions: CorporateAction[] = []
): SimulationResult {
  const points = sourcePoints
    .filter(point => Number.isFinite(point.close) && point.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const purchaseIndex = resolvePurchaseIndex(points, input.purchaseDate);

  if (purchaseIndex < 0) {
    throw new Error("OUT_OF_RANGE");
  }

  const investableAmount = input.initialAmount * (1 - input.transactionCostBps / 10_000);
  const startingPoint = points[purchaseIndex];
  const entryPrice = input.returnBasis === "total_return" ? startingPoint.adjustedClose ?? startingPoint.close : startingPoint.close;
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    throw new Error("MISSING_ENTRY_PRICE");
  }

  const sharesPurchased = roundedShares(investableAmount / startingPoint.close, input.allowFractionalShares);
  if (sharesPurchased <= 0) {
    throw new Error("INSUFFICIENT_CAPITAL");
  }

  let runningPeak = 0;
  let maxDrawdown = 0;
  let maxDrawdownDate = startingPoint.date;
  let highWaterDate = startingPoint.date;

  const resultPoints = points.slice(purchaseIndex).map(point => {
    const value = input.returnBasis === "total_return"
      ? investableAmount * ((point.adjustedClose ?? point.close) / entryPrice)
      : sharesPurchased * point.close;

    if (value >= runningPeak) {
      runningPeak = value;
      highWaterDate = point.date;
    }
    const drawdownPct = runningPeak > 0 ? value / runningPeak - 1 : 0;
    if (drawdownPct < maxDrawdown) {
      maxDrawdown = drawdownPct;
      maxDrawdownDate = point.date;
    }

    return {
      date: point.date,
      value,
      returnPct: value / input.initialAmount - 1,
      drawdownPct,
      close: point.close,
      adjustedClose: point.adjustedClose,
      open: point.open,
      high: point.high,
      low: point.low,
      volume: point.volume,
      isHighWaterMark: point.date === highWaterDate,
    };
  });

  const finalPoint = resultPoints.at(-1);
  if (!finalPoint) {
    throw new Error("NO_TRADING_DATA");
  }
  const durationDays = dateDistanceInDays(startingPoint.date, finalPoint.date);
  const annualizedReturn = durationDays >= 2
    ? Math.pow(finalPoint.value / input.initialAmount, 365.2425 / durationDays) - 1
    : null;

  return {
    points: resultPoints,
    resolvedPurchaseDate: startingPoint.date,
    metrics: {
      sharesPurchased,
      entryPrice: startingPoint.close,
      endingValue: finalPoint.value,
      cumulativeReturn: finalPoint.value / input.initialAmount - 1,
      annualizedReturn,
      maxDrawdown,
      maxDrawdownDate,
      highWaterDate,
      durationDays,
    },
  };
}

export function calculateBenchmarkReturn(
  sourcePoints: MarketPoint[],
  purchaseDate: string,
  dataAsOf: string,
  returnBasis: ReturnBasis
) {
  const points = sourcePoints
    .filter(point => Number.isFinite(point.close) && point.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const startIndex = resolvePurchaseIndex(points, purchaseDate);
  const endPoint = [...points].reverse().find(point => point.date <= dataAsOf);
  const startPoint = points[startIndex];
  if (!startPoint || !endPoint) return null;
  const startValue = returnBasis === "total_return" ? startPoint.adjustedClose ?? startPoint.close : startPoint.close;
  const endValue = returnBasis === "total_return" ? endPoint.adjustedClose ?? endPoint.close : endPoint.close;
  if (!startValue || !endValue) return null;
  return {
    ticker: "",
    resolvedPurchaseDate: startPoint.date,
    dataAsOf: endPoint.date,
    cumulativeReturn: endValue / startValue - 1,
  };
}
