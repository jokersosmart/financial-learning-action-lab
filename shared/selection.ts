export type SelectionMarket = "us" | "tw" | "hk";
export type SelectionInstrument = "stock" | "stock_futures" | "futures";

export type SelectionFilters = {
  minMomentumPct: number;
  requireAboveLongMa: boolean;
  minAverageVolume: number;
  maxCandidates: number;
};

export type SelectionCandidate = {
  ticker: string;
  name: string;
  quoteCurrency: string;
  market: SelectionMarket;
  lastDate: string;
  lastClose: number;
  momentum60d: number | null;
  aboveLongMa: boolean | null;
  averageVolume20d: number | null;
  passed: boolean;
  reasons: string[];
  dataWarning: string | null;
};

export type AiSelectionAssist = {
  market: SelectionMarket | null;
  instrument: SelectionInstrument | null;
  explicitTickers: string[];
  unresolvedTerms: string[];
  suggestedFilters: Partial<SelectionFilters>;
  clarification: string;
};

export const MARKET_CONFIGURATION: Record<SelectionMarket, { label: string; currency: string; format: string }> = {
  us: { label: "美股", currency: "USD", format: "AAPL、MSFT" },
  tw: { label: "臺股", currency: "TWD", format: "2330.TW、6488.TWO" },
  hk: { label: "港股", currency: "HKD", format: "0700.HK、9988.HK" },
};

export const DEFAULT_SELECTION_FILTERS: SelectionFilters = {
  minMomentumPct: 0,
  requireAboveLongMa: true,
  minAverageVolume: 0,
  maxCandidates: 5,
};

export function belongsToMarket(ticker: string, market: SelectionMarket) {
  const symbol = ticker.trim().toUpperCase();
  if (market === "tw") return /^\d{4}(?:\.TW|\.TWO)$/.test(symbol);
  if (market === "hk") return /^\d{4}\.HK$/.test(symbol);
  return /^[A-Z.^][A-Z0-9.^-]{0,15}$/.test(symbol) && !symbol.endsWith(".TW") && !symbol.endsWith(".TWO") && !symbol.endsWith(".HK") && !symbol.endsWith("=F");
}

export function normalizeTickerList(value: string | string[]) {
  const values = Array.isArray(value) ? value : value.split(/[，,\s]+/);
  return Array.from(new Set(values.map(ticker => ticker.trim().toUpperCase()).filter(Boolean))).slice(0, 10);
}
