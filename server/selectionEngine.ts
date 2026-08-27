import { invokeLLM } from "./_core/llm";
import { loadChart } from "./simulationEngine";
import {
  type AiSelectionAssist,
  type SelectionCandidate,
  type SelectionFilters,
  type SelectionInstrument,
  type SelectionMarket,
  belongsToMarket,
  normalizeTickerList,
} from "../shared/selection";

const DAY_MS = 86_400_000;

function dateBefore(days: number) {
  return new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function extractExplicitTickers(text: string) {
  return normalizeTickerList(text.match(/(?:\d{4}\.(?:TW|TWO|HK)|[A-Z][A-Z0-9.^-]{0,15})/gi) ?? []);
}

function fallbackAssist(intent: string): AiSelectionAssist {
  const lower = intent.toLowerCase();
  const explicitTickers = extractExplicitTickers(intent);
  const declaredMarket: SelectionMarket | null = /台|臺|tw|台股|臺股/.test(lower) ? "tw" : /港|hk|港股/.test(lower) ? "hk" : /美|us|美股/.test(lower) ? "us" : null;
  const tickerMarkets = new Set<SelectionMarket>(explicitTickers.flatMap(ticker => (['us', 'tw', 'hk'] as SelectionMarket[]).filter(candidateMarket => belongsToMarket(ticker, candidateMarket))));
  const market: SelectionMarket | null = tickerMarkets.size === 1 ? Array.from(tickerMarkets)[0]! : declaredMarket;
  const instrument: SelectionInstrument | null = /股票期貨/.test(intent) ? "stock_futures" : /單純期貨|期貨/.test(intent) ? "futures" : /股票|股/.test(intent) ? "stock" : null;
  return {
    market,
    instrument,
    explicitTickers,
    unresolvedTerms: explicitTickers.length ? [] : intent.trim() ? [intent.trim()] : [],
    suggestedFilters: {},
    clarification: explicitTickers.length ? "未能取得 AI 轉譯，已僅以規則擷取文字中明確出現的代號；請確認市場與商品類別。" : "AI 轉譯目前無法使用；請提供交易所代號（例如 AAPL、2330.TW、0700.HK），系統不會根據公司名稱猜測代號。",
  };
}

export async function assistSelection(intent: string): Promise<AiSelectionAssist> {
  const fallback = fallbackAssist(intent);
  try {
    const response = await invokeLLM({
      model: "gpt-5-mini",
      maxTokens: 800,
      messages: [
        { role: "system", content: "你是投資研究工具的輸入轉譯器。只提取使用者明確輸入的代號；絕不根據公司名稱、熱門標的或常識自行產生、推測或推薦代號。這不是投資建議。" },
        { role: "user", content: `將下列文字轉成結構化研究設定：${intent}` },
      ],
      outputSchema: {
        name: "selection_assist",
        strict: true,
        schema: {
          type: "object",
          properties: {
            market: { type: ["string", "null"], enum: ["us", "tw", "hk", null] },
            instrument: { type: ["string", "null"], enum: ["stock", "stock_futures", "futures", null] },
            explicitTickers: { type: "array", items: { type: "string" }, maxItems: 10 },
            unresolvedTerms: { type: "array", items: { type: "string" }, maxItems: 6 },
            suggestedFilters: {
              type: "object",
              properties: {
                minMomentumPct: { type: "number" },
                requireAboveLongMa: { type: "boolean" },
                minAverageVolume: { type: "number" },
                maxCandidates: { type: "integer" },
              },
              required: [],
              additionalProperties: false,
            },
            clarification: { type: "string" },
          },
          required: ["market", "instrument", "explicitTickers", "unresolvedTerms", "suggestedFilters", "clarification"],
          additionalProperties: false,
        },
      },
    });
    const rawContent = response.choices[0]?.message.content;
    const text = typeof rawContent === "string" ? rawContent : "";
    if (!text) return fallback;
    const parsed = JSON.parse(text) as AiSelectionAssist;
    const explicitInput = new Set(fallback.explicitTickers);
    return {
      ...parsed,
      explicitTickers: normalizeTickerList(parsed.explicitTickers).filter(ticker => explicitInput.has(ticker)),
      unresolvedTerms: Array.from(new Set(parsed.unresolvedTerms.map(value => value.trim()).filter(Boolean))).slice(0, 6),
      suggestedFilters: parsed.suggestedFilters ?? {},
    };
  } catch (error) {
    console.warn("[selection.assist] using no-inference fallback", error);
    return fallback;
  }
}

export async function screenCandidates(input: { market: SelectionMarket; instrument: SelectionInstrument; tickers: string[]; filters: SelectionFilters }) {
  if (input.instrument !== "stock") {
    return {
      candidates: [] as SelectionCandidate[],
      dataAsOf: null,
      warning: "股票期貨與單純期貨必須先提供可驗證的合約乘數、保證金、到期與展期方法；目前不以股票日線規則篩選，避免將連續價格誤當成可交易部位。",
    };
  }
  const eligibleTickers = normalizeTickerList(input.tickers).filter(ticker => belongsToMarket(ticker, input.market));
  if (!eligibleTickers.length) {
    return { candidates: [] as SelectionCandidate[], dataAsOf: null, warning: "候選池沒有符合所選市場代號格式的標的。請使用美股 AAPL、臺股 2330.TW 或港股 0700.HK 格式。" };
  }
  const charts = await Promise.allSettled(eligibleTickers.map(ticker => loadChart(ticker, dateBefore(180))));
  const candidates: SelectionCandidate[] = charts.flatMap((result, index) => {
    const ticker = eligibleTickers[index]!;
    if (result.status === "rejected") {
      return [{ ticker, name: ticker, quoteCurrency: "UNKNOWN", market: input.market, lastDate: "", lastClose: 0, momentum60d: null, aboveLongMa: null, averageVolume20d: null, passed: false, reasons: ["無法取得完整日線資料"], dataWarning: "資料不足，未以估計值替代。" }];
    }
    const points = result.value.points;
    const last = points.at(-1);
    const anchor = points.at(-61);
    const closes = points.slice(-60).map(point => point.close);
    const averageVolume20d = mean(points.slice(-20).map(point => point.volume).filter((value): value is number => typeof value === "number" && Number.isFinite(value)));
    const longMa = mean(closes);
    const momentum60d = last && anchor ? last.close / anchor.close - 1 : null;
    const aboveLongMa = last && longMa ? last.close >= longMa : null;
    const reasons = [
      momentum60d === null ? "60 日動能資料不足" : `60 日動能 ${(momentum60d * 100).toFixed(1)}%`,
      aboveLongMa === null ? "60 日均線資料不足" : aboveLongMa ? "收盤價高於 60 日均線" : "收盤價低於 60 日均線",
      averageVolume20d === null ? "20 日成交量資料不足" : `20 日平均量 ${Math.round(averageVolume20d).toLocaleString()}`,
    ];
    const passed = Boolean(last && momentum60d !== null && aboveLongMa !== null && momentum60d >= input.filters.minMomentumPct && (!input.filters.requireAboveLongMa || aboveLongMa) && (averageVolume20d === null || averageVolume20d >= input.filters.minAverageVolume));
    return [{ ticker: result.value.ticker, name: result.value.name, quoteCurrency: result.value.currency, market: input.market, lastDate: last?.date ?? "", lastClose: last?.close ?? 0, momentum60d, aboveLongMa, averageVolume20d, passed, reasons, dataWarning: result.value.missingObservationCount ? `略過 ${result.value.missingObservationCount} 筆無收盤價觀測。` : null }];
  });
  const ordered = candidates.sort((a, b) => (Number(b.passed) - Number(a.passed)) || ((b.momentum60d ?? -Infinity) - (a.momentum60d ?? -Infinity)));
  return {
    candidates: ordered.slice(0, input.filters.maxCandidates),
    dataAsOf: ordered.find(candidate => candidate.lastDate)?.lastDate ?? null,
    warning: "候選僅來自明示的現存研究池，以近期日線規則排序；不含 point-in-time 成分股與下市標的，存在存活者偏誤。這是研究篩選，不是投資建議。",
  };
}
