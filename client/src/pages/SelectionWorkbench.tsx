import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bot, Check, ChevronLeft, ChevronRight, Download, Filter, GripVertical, Info, Lightbulb, Link2, ListFilter, RotateCcw, Scale, ShieldAlert, Sparkles, WandSparkles, X } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputGuardrail, ResearchFieldGuide } from "@/components/ResearchFieldGuide";
import { FieldLabel, ResearchNotebook, WorkspaceOnboardingTour } from "@/components/ResearchLearningTools";
import { trpc } from "@/lib/trpc";
import { belongsToMarket, DEFAULT_SELECTION_FILTERS, MARKET_CONFIGURATION, normalizeTickerList, type AiSelectionAssist, type SelectionCandidate, type SelectionFilters, type SelectionInstrument, type SelectionMarket } from "../../../shared/selection";
import "./selection-comparison.css";

type SelectionMode = "self" | "screen";
type DemoTransition = "idle" | "leaving" | "entering";
type DemoGuideStep = 0 | 1 | 2 | 3;

const DEMO_COMPARISON_METRICS = [
  { key: "momentum" as const, label: "60 日動能", getValue: (candidate: SelectionCandidate) => candidate.momentum60d ?? 0, format: (value: number) => `${(value * 100).toFixed(1)}%` },
  { key: "price" as const, label: "示範價格", getValue: (candidate: SelectionCandidate) => candidate.lastClose ?? 0, format: (value: number) => value.toLocaleString() },
  { key: "volume" as const, label: "20 日平均量", getValue: (candidate: SelectionCandidate) => candidate.averageVolume20d ?? 0, format: (value: number) => Math.round(value).toLocaleString() },
];

type DemoComparisonMetricKey = (typeof DEMO_COMPARISON_METRICS)[number]["key"];
type DemoComparisonHighlight = "auto" | DemoComparisonMetricKey;
type ClearedDemoComparison = { tickers: string[]; highlight: DemoComparisonHighlight; clearedAt: number };
type DemoComparisonExportFormat = "png" | "pdf";
type DemoComparisonBaseline = "comparison_mean" | "synthetic_market";
type DemoWatermarkPosition = "center" | "top_left" | "top_right" | "bottom_left" | "bottom_right";
type DemoComparisonShareState = { version: 1; market: SelectionMarket; filters: SelectionFilters; selectedTickers: string[]; comparedTickers: string[]; highlight: DemoComparisonHighlight; baseline: DemoComparisonBaseline; colorVisionFriendly: boolean };

const instrumentOptions: Array<{ value: SelectionInstrument; label: string; note: string }> = [
  { value: "stock", label: "單純股票", note: "可用日線篩選並帶入既有模擬與回測。" },
  { value: "stock_futures", label: "股票期貨", note: "需合約乘數、保證金與到期／展期資料。" },
  { value: "futures", label: "單純期貨", note: "需合約乘數、保證金與到期／展期資料。" },
];

export const DEMO_TOOLTIP_DELAY_MS = 240;
export const DEMO_COMPARISON_UNDO_MS = 5000;
export const DEMO_EXPORT_TITLE_LIMIT = 60;
export const DEMO_EXPORT_NOTE_LIMIT = 120;
export const DEMO_EXPORT_WATERMARK_LIMIT = 36;
export const DEMO_WATERMARK_OPACITY_MIN = 8;
export const DEMO_WATERMARK_OPACITY_MAX = 32;
export const DEMO_WATERMARK_PREFERENCES_KEY = "historical-investment.demo-comparison.watermark-preferences.v1";
export const DEMO_COMPARISON_SHARE_HASH_KEY = "demo-comparison";

const selectionTour = [
  { title: "先用合成示範辨認流程", description: "示範候選可讓你理解市場、商品、條件、候選與比較的關係；它不是市場資料。", hint: "示範資料不能帶入回測，也不構成推薦。" },
  { title: "再定義正式研究邊界", description: "市場決定代號格式；股票期貨與期貨仍需完整合約資料，不能以股票日線替代。", hint: "正式篩選只使用你明確輸入的研究池。" },
  { title: "讀懂篩選門檻的作用", description: "60 日動能、均線與平均量是可重複的觀察條件；調高門檻通常減少候選。", hint: "載入筆記只帶回設定，會停在審閱狀態，直到你手動開始正式研究。" },
] as const;

const selectionNoteFields = [
  { key: "market", label: "市場", format: (value: unknown) => value === "tw" ? "臺股" : value === "hk" ? "港股" : "美股" },
  { key: "instrument", label: "商品類別", format: (value: unknown) => value === "stock_futures" ? "股票期貨" : value === "futures" ? "單純期貨" : "單純股票" },
  { key: "mode", label: "選股方式", format: (value: unknown) => value === "self" ? "自選＋AI 協助" : "規則式候選" },
  { key: "poolText", label: "研究池" }, { key: "selfText", label: "自選輸入" },
  { key: "filters", label: "篩選條件", format: () => "已保存動能、均線、平均量與候選數" },
] as const;

function readSelectionSettings(settings: Record<string, unknown>) {
  const filterInput = settings.filters && typeof settings.filters === "object" && !Array.isArray(settings.filters) ? settings.filters as Partial<SelectionFilters> : {};
  const filters: SelectionFilters = {
    minMomentumPct: typeof filterInput.minMomentumPct === "number" && Number.isFinite(filterInput.minMomentumPct) ? Math.min(5, Math.max(-1, filterInput.minMomentumPct)) : DEFAULT_SELECTION_FILTERS.minMomentumPct,
    requireAboveLongMa: typeof filterInput.requireAboveLongMa === "boolean" ? filterInput.requireAboveLongMa : DEFAULT_SELECTION_FILTERS.requireAboveLongMa,
    minAverageVolume: typeof filterInput.minAverageVolume === "number" && Number.isFinite(filterInput.minAverageVolume) ? Math.min(1_000_000_000_000, Math.max(0, filterInput.minAverageVolume)) : DEFAULT_SELECTION_FILTERS.minAverageVolume,
    maxCandidates: typeof filterInput.maxCandidates === "number" && Number.isFinite(filterInput.maxCandidates) ? Math.min(10, Math.max(1, Math.round(filterInput.maxCandidates))) : DEFAULT_SELECTION_FILTERS.maxCandidates,
  };
  return {
    market: isSelectionMarket(settings.market) ? settings.market : "us" as SelectionMarket,
    instrument: settings.instrument === "stock_futures" || settings.instrument === "futures" ? settings.instrument as SelectionInstrument : "stock" as SelectionInstrument,
    mode: settings.mode === "self" ? "self" as SelectionMode : "screen" as SelectionMode,
    selfText: typeof settings.selfText === "string" ? settings.selfText.slice(0, 800) : "",
    poolText: typeof settings.poolText === "string" ? settings.poolText.slice(0, 800) : "",
    filters,
  };
}

function loadDemoWatermarkPreferences() {
  const defaults = { opacity: 13, position: "center" as DemoWatermarkPosition };
  if (typeof window === "undefined") return defaults;
  try {
    const saved = JSON.parse(window.localStorage.getItem(DEMO_WATERMARK_PREFERENCES_KEY) ?? "null") as { opacity?: unknown; position?: unknown } | null;
    const positions: DemoWatermarkPosition[] = ["center", "top_left", "top_right", "bottom_left", "bottom_right"];
    return { opacity: typeof saved?.opacity === "number" && Number.isFinite(saved.opacity) ? Math.min(DEMO_WATERMARK_OPACITY_MAX, Math.max(DEMO_WATERMARK_OPACITY_MIN, saved.opacity)) : defaults.opacity, position: typeof saved?.position === "string" && positions.includes(saved.position as DemoWatermarkPosition) ? saved.position as DemoWatermarkPosition : defaults.position };
  } catch {
    return defaults;
  }
}

function isSelectionMarket(value: unknown): value is SelectionMarket {
  return value === "us" || value === "tw" || value === "hk";
}

function parseSharedDemoFilters(value: unknown): SelectionFilters | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Partial<SelectionFilters>;
  if (typeof input.minMomentumPct !== "number" || typeof input.requireAboveLongMa !== "boolean" || typeof input.minAverageVolume !== "number" || typeof input.maxCandidates !== "number") return null;
  return { minMomentumPct: input.minMomentumPct, requireAboveLongMa: input.requireAboveLongMa, minAverageVolume: Math.max(0, input.minAverageVolume), maxCandidates: Math.min(10, Math.max(1, Math.round(input.maxCandidates))) };
}

const DEMO_CANDIDATES: Record<SelectionMarket, SelectionCandidate[]> = {
  us: [
    { ticker: "SIM-US-A", name: "示範候選 Alpha（非市場資料）", quoteCurrency: "示範 USD", market: "us", lastDate: "示範時間點", lastClose: 124.8, momentum60d: 0.168, aboveLongMa: true, averageVolume20d: 2_480_000, passed: true, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
    { ticker: "SIM-US-B", name: "示範候選 Beta（非市場資料）", quoteCurrency: "示範 USD", market: "us", lastDate: "示範時間點", lastClose: 86.4, momentum60d: 0.051, aboveLongMa: true, averageVolume20d: 860_000, passed: true, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
    { ticker: "SIM-US-C", name: "示範候選 Gamma（非市場資料）", quoteCurrency: "示範 USD", market: "us", lastDate: "示範時間點", lastClose: 61.2, momentum60d: -0.024, aboveLongMa: false, averageVolume20d: 410_000, passed: false, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
  ],
  tw: [
    { ticker: "SIM-TW-A", name: "示範候選 Alpha（非市場資料）", quoteCurrency: "示範 TWD", market: "tw", lastDate: "示範時間點", lastClose: 824, momentum60d: 0.121, aboveLongMa: true, averageVolume20d: 1_680_000, passed: true, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
    { ticker: "SIM-TW-B", name: "示範候選 Beta（非市場資料）", quoteCurrency: "示範 TWD", market: "tw", lastDate: "示範時間點", lastClose: 95.3, momentum60d: 0.036, aboveLongMa: true, averageVolume20d: 720_000, passed: true, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
    { ticker: "SIM-TW-C", name: "示範候選 Gamma（非市場資料）", quoteCurrency: "示範 TWD", market: "tw", lastDate: "示範時間點", lastClose: 44.1, momentum60d: -0.018, aboveLongMa: false, averageVolume20d: 350_000, passed: false, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
  ],
  hk: [
    { ticker: "SIM-HK-A", name: "示範候選 Alpha（非市場資料）", quoteCurrency: "示範 HKD", market: "hk", lastDate: "示範時間點", lastClose: 476.2, momentum60d: 0.142, aboveLongMa: true, averageVolume20d: 3_110_000, passed: true, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
    { ticker: "SIM-HK-B", name: "示範候選 Beta（非市場資料）", quoteCurrency: "示範 HKD", market: "hk", lastDate: "示範時間點", lastClose: 73.5, momentum60d: 0.047, aboveLongMa: true, averageVolume20d: 980_000, passed: true, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
    { ticker: "SIM-HK-C", name: "示範候選 Gamma（非市場資料）", quoteCurrency: "示範 HKD", market: "hk", lastDate: "示範時間點", lastClose: 38.6, momentum60d: -0.031, aboveLongMa: false, averageVolume20d: 290_000, passed: false, reasons: [], dataWarning: "可互動示範資料，不是即時、延遲或歷史市場報價。" },
  ],
};

export function buildDemoComparisonShareHash(state: DemoComparisonShareState) {
  const params = new URLSearchParams();
  params.set(DEMO_COMPARISON_SHARE_HASH_KEY, JSON.stringify(state));
  return `#${params.toString()}`;
}

export function parseDemoComparisonShareHash(hash: string): DemoComparisonShareState | null {
  try {
    const value = new URLSearchParams(hash.replace(/^#/, "")).get(DEMO_COMPARISON_SHARE_HASH_KEY);
    const parsed = value ? JSON.parse(value) as Partial<DemoComparisonShareState> : null;
    const filters = parseSharedDemoFilters(parsed?.filters);
    if (!parsed || parsed.version !== 1 || !isSelectionMarket(parsed.market) || !filters || !Array.isArray(parsed.selectedTickers) || !Array.isArray(parsed.comparedTickers) || (parsed.highlight !== "auto" && !DEMO_COMPARISON_METRICS.some(metric => metric.key === parsed.highlight)) || (parsed.baseline !== "comparison_mean" && parsed.baseline !== "synthetic_market") || typeof parsed.colorVisionFriendly !== "boolean") return null;
    const availableTickers = new Set(DEMO_CANDIDATES[parsed.market].map(candidate => candidate.ticker));
    const normalize = (tickers: unknown[]) => tickers.filter((ticker): ticker is string => typeof ticker === "string" && availableTickers.has(ticker)).filter((ticker, index, values) => values.indexOf(ticker) === index);
    return { version: 1, market: parsed.market, filters, selectedTickers: normalize(parsed.selectedTickers).slice(0, 5), comparedTickers: normalize(parsed.comparedTickers).slice(0, 3), highlight: parsed.highlight as DemoComparisonHighlight, baseline: parsed.baseline as DemoComparisonBaseline, colorVisionFriendly: parsed.colorVisionFriendly };
  } catch {
    return null;
  }
}

function pctInput(value: number) {
  return Number.isFinite(value) ? Math.round(value * 100) : 0;
}

function routeFor(path: "/" | "/contributions" | "/advisor", ticker: string, currency: string) {
  return `${path}?ticker=${encodeURIComponent(ticker)}&currency=${encodeURIComponent(currency)}`;
}

function csvCell(value: string | number | boolean) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

export function buildDemoSelectionCsv({ market, filters, candidates, selectedTickers }: { market: SelectionMarket; filters: SelectionFilters; candidates: SelectionCandidate[]; selectedTickers: string[] }) {
  const config = MARKET_CONFIGURATION[market];
  const metadataRows: Array<[string, string | number | boolean]> = [
    ["資料狀態", "合成示範資料／非市場資料／非績效"],
    ["市場", config.label],
    ["示範幣別", `示範 ${config.currency}`],
    ["最小 60 日動能（%）", pctInput(filters.minMomentumPct)],
    ["需高於 60 日均線", filters.requireAboveLongMa],
    ["最小 20 日平均量", filters.minAverageVolume],
    ["最多候選數", filters.maxCandidates],
    ["注意事項", "此檔案僅供操作預覽；不得視為市場報價、歷史績效、研究結論或投資建議。"],
  ];
  const header = ["ticker", "名稱", "市場", "示範幣別", "示範時間點", "示範價格", "60 日動能（%）", "高於 60 日均線", "20 日平均量", "符合目前條件", "已選取", "資料狀態"];
  const candidateRows = candidates.map(candidate => [candidate.ticker, candidate.name ?? "", config.label, candidate.quoteCurrency, candidate.lastDate, candidate.lastClose ?? "", candidate.momentum60d === null ? "N/A" : (candidate.momentum60d * 100).toFixed(1), candidate.aboveLongMa === true, candidate.averageVolume20d ?? "N/A", candidate.passed, selectedTickers.includes(candidate.ticker), candidate.dataWarning ?? "合成示範資料"]);
  return [
    ["Historical Investment Visualizer — Interactive Demo CSV Export"].map(csvCell).join(","),
    ["警示：以下資料均為合成示範，不是即時、延遲或歷史市場資料。"].map(csvCell).join(","),
    "",
    ["設定名稱", "設定值"].map(csvCell).join(","),
    ...metadataRows.map(row => row.map(csvCell).join(",")),
    "",
    header.map(csvCell).join(","),
    ...candidateRows.map(row => row.map(csvCell).join(",")),
  ].join("\r\n");
}

export function buildDemoSparklineSeries(candidate: SelectionCandidate) {
  const momentum = candidate.momentum60d ?? 0;
  const wobble = [0, -0.017, 0.009, -0.011, 0.018, -0.006, 0.012, 0];
  return wobble.map((offset, index) => Number((100 * (1 + momentum * (index / (wobble.length - 1)) + offset)).toFixed(2)));
}

export function getLargestDemoComparisonDifference(candidates: SelectionCandidate[]) {
  if (candidates.length < 2) return null;
  const comparisons = DEMO_COMPARISON_METRICS.map(metric => {
    const values = candidates.map(metric.getValue).filter(Number.isFinite);
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    return { ...metric, minimum, maximum, relativeSpread: (maximum - minimum) / Math.max(Math.abs(maximum), Math.abs(minimum), 1) };
  });
  return comparisons.reduce((largest, current) => current.relativeSpread > largest.relativeSpread ? current : largest);
}

export function getDemoComparisonDifference(candidates: SelectionCandidate[], highlight: DemoComparisonHighlight) {
  if (highlight === "auto") return getLargestDemoComparisonDifference(candidates);
  if (candidates.length < 2) return null;
  const metric = DEMO_COMPARISON_METRICS.find(item => item.key === highlight);
  if (!metric) return null;
  const values = candidates.map(metric.getValue).filter(Number.isFinite);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  return { ...metric, minimum, maximum, relativeSpread: (maximum - minimum) / Math.max(Math.abs(maximum), Math.abs(minimum), 1) };
}

function getDemoComparisonMetric(candidates: SelectionCandidate[], highlight: DemoComparisonHighlight) {
  const selected = getDemoComparisonDifference(candidates, highlight);
  if (selected) return selected;
  if (highlight !== "auto") return DEMO_COMPARISON_METRICS.find(metric => metric.key === highlight) ?? DEMO_COMPARISON_METRICS[0]!;
  return DEMO_COMPARISON_METRICS[0]!;
}

export function getDemoComparisonMeanDifference(candidate: SelectionCandidate, candidates: SelectionCandidate[], highlight: DemoComparisonHighlight) {
  const metric = getDemoComparisonMetric(candidates, highlight);
  const values = candidates.map(metric.getValue).filter(value => Number.isFinite(value));
  if (!values.length) return null;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (Math.abs(average) < 0.000001) return { average, percentage: null };
  return { average, percentage: ((metric.getValue(candidate) - average) / Math.abs(average)) * 100 };
}

export function getDemoSyntheticMarketBaselineDifference(candidate: SelectionCandidate, market: SelectionMarket, highlight: DemoComparisonHighlight) {
  return getDemoComparisonMeanDifference(candidate, DEMO_CANDIDATES[market], highlight);
}

function escapeSvgText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function buildDemoComparisonReportSvg({ market, candidates, highlight, title, note, watermark, watermarkOpacity, watermarkPosition, includePageNumber }: { market: SelectionMarket; candidates: SelectionCandidate[]; highlight: DemoComparisonHighlight; title?: string; note?: string; watermark?: string; watermarkOpacity?: number; watermarkPosition?: DemoWatermarkPosition; includePageNumber?: boolean }) {
  const width = 1200;
  const height = 480;
  const metric = getDemoComparisonMetric(candidates, highlight);
  const maximum = Math.max(...candidates.map(metric.getValue), 1);
  const difference = getDemoComparisonDifference(candidates, highlight);
  const config = MARKET_CONFIGURATION[market];
  const reportTitle = title?.trim().slice(0, DEMO_EXPORT_TITLE_LIMIT) || "合成示範候選比較";
  const reportNote = note?.trim().slice(0, DEMO_EXPORT_NOTE_LIMIT) || "";
  const reportWatermark = watermark?.trim().slice(0, DEMO_EXPORT_WATERMARK_LIMIT) || "";
  const bars = candidates.map((candidate, index) => {
    const value = metric.getValue(candidate);
    const y = 228 + index * 68;
    const barWidth = Math.max(8, Math.round((value / maximum) * 680));
    return `<text x="70" y="${y + 18}" font-size="18" font-weight="700" fill="#173d30">${escapeSvgText(candidate.ticker)}</text><text x="70" y="${y + 42}" font-size="14" fill="#637167">${escapeSvgText(candidate.name ?? "合成示範候選")}</text><rect x="300" y="${y}" width="700" height="38" rx="8" fill="#e8efe9"/><rect x="300" y="${y}" width="${barWidth}" height="38" rx="8" fill="#287255"/><text x="1028" y="${y + 25}" font-size="18" font-weight="700" fill="#173d30">${escapeSvgText(metric.format(value))}</text>`;
  }).join("");
  const highlightText = difference ? `${highlight === "auto" ? "自動最大差異" : "自訂高亮"}：${difference.label}，範圍 ${difference.format(difference.minimum)} 至 ${difference.format(difference.maximum)}` : `高亮指標：${metric.label}`;
  const noteMarkup = reportNote ? `<text x="70" y="428" font-family="Noto Sans TC, Arial, sans-serif" font-size="13" fill="#4b6254">備註：${escapeSvgText(reportNote)}</text>` : "";
  const watermarkAnchors: Record<DemoWatermarkPosition, { x: number; y: number; rotate: number }> = { center: { x: 600, y: 290, rotate: -24 }, top_left: { x: 265, y: 245, rotate: -24 }, top_right: { x: 935, y: 245, rotate: -24 }, bottom_left: { x: 285, y: 372, rotate: -24 }, bottom_right: { x: 915, y: 372, rotate: -24 } };
  const watermarkAnchor = watermarkAnchors[watermarkPosition ?? "center"];
  const safeOpacity = Math.min(DEMO_WATERMARK_OPACITY_MAX, Math.max(DEMO_WATERMARK_OPACITY_MIN, watermarkOpacity ?? 13)) / 100;
  const watermarkMarkup = reportWatermark ? `<text x="${watermarkAnchor.x}" y="${watermarkAnchor.y}" font-family="Noto Sans TC, Arial, sans-serif" font-size="32" font-weight="700" fill="#287255" opacity="${safeOpacity.toFixed(2)}" text-anchor="middle" transform="rotate(${watermarkAnchor.rotate} ${watermarkAnchor.x} ${watermarkAnchor.y})">${escapeSvgText(reportWatermark)}</text>` : "";
  const pageMarkup = includePageNumber ? `<text x="1124" y="420" font-family="DM Mono, Arial, sans-serif" font-size="11" fill="#637167" text-anchor="end">第 1 頁 / 1</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#faf8f1"/><rect x="42" y="38" width="1116" height="404" rx="20" fill="#fffdf8" stroke="#bed2c3"/><text x="70" y="88" font-family="Noto Sans TC, Arial, sans-serif" font-size="15" letter-spacing="2" fill="#287255">HISTORICAL INVESTMENT VISUALIZER · COMPARISON EXPORT</text><text x="70" y="135" font-family="Noto Sans TC, Arial, sans-serif" font-size="34" font-weight="700" fill="#17261e">${escapeSvgText(reportTitle)}</text><text x="70" y="166" font-family="Noto Sans TC, Arial, sans-serif" font-size="16" fill="#637167">${escapeSvgText(config.label)} · ${escapeSvgText(metric.label)} · ${escapeSvgText(highlightText)}</text><line x1="70" y1="192" x2="1130" y2="192" stroke="#dce7de"/>${watermarkMarkup}${noteMarkup}${pageMarkup}<text x="70" y="458" font-family="Noto Sans TC, Arial, sans-serif" font-size="15" font-weight="700" fill="#9a5546">警示：所有候選、數值與圖表均為合成示範資料／非市場資料／非績效；不得視為報價、歷史表現、研究結論或投資建議。</text>${bars}</svg>`;
}

async function renderDemoReportAsPng(svg: string) {
  const source = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("無法產生示範比較圖片")); image.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 960;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("目前瀏覽器無法建立圖片匯出畫布");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function downloadDataUrl(dataUrl: string, fileName: string) {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function DemoSparkline({ candidate }: { candidate: SelectionCandidate }) {
  const values = buildDemoSparklineSeries(candidate);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, 1);
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 100},${28 - ((value - min) / range) * 24}`).join(" ");
  return <figure className={`demo-sparkline ${candidate.passed ? "is-positive" : "is-negative"}`} aria-label={`${candidate.ticker} 合成示範趨勢，非市場資料`}><svg viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-hidden="true"><path d="M0 31.5H100" className="sparkline-baseline" /><polyline points={points} /></svg><figcaption>合成示範趨勢 · 非市場資料</figcaption></figure>;
}

function DemoComparisonBarChart({ candidates, highlight, market, baseline, colorVisionFriendly, onBaselineChange, onColorVisionFriendlyChange }: { candidates: SelectionCandidate[]; highlight: DemoComparisonHighlight; market: SelectionMarket; baseline: DemoComparisonBaseline; colorVisionFriendly: boolean; onBaselineChange: (baseline: DemoComparisonBaseline) => void; onColorVisionFriendlyChange: (value: boolean) => void }) {
  const [activeTicker, setActiveTicker] = useState<string | null>(null);
  const metric = getDemoComparisonMetric(candidates, highlight);
  const maximum = Math.max(...candidates.map(metric.getValue), 1);
  const activeCandidate = candidates.find(candidate => candidate.ticker === activeTicker);
  const baselineDifference = activeCandidate ? baseline === "comparison_mean" ? getDemoComparisonMeanDifference(activeCandidate, candidates, highlight) : getDemoSyntheticMarketBaselineDifference(activeCandidate, market, highlight) : null;
  const baselineLabel = baseline === "comparison_mean" ? "目前比較平均值" : "合成示範整體基準";
  const baselineDifferenceState = baselineDifference?.percentage === null ? "not-computable" : baselineDifference ? baselineDifference.percentage > 0 ? "above-baseline" : baselineDifference.percentage < 0 ? "below-baseline" : "at-baseline" : "not-computable";
  const baselineDifferenceText = baselineDifference?.percentage === null ? `${baselineLabel}為 0，未計算百分比差異` : baselineDifference ? baselineDifference.percentage > 0 ? `高於${baselineLabel} +${baselineDifference.percentage.toFixed(1)}%` : baselineDifference.percentage < 0 ? `低於${baselineLabel} ${baselineDifference.percentage.toFixed(1)}%` : `等於${baselineLabel} 0.0%` : "無法計算基準差異";
  return <section className={`comparison-bar-chart ${colorVisionFriendly ? "is-color-vision-friendly" : ""}`} role="region" aria-label={`合成示範 ${metric.label} 長條圖`}><div><p className="section-kicker">Visual comparison / 合成示範</p><h4>{metric.label} 相對比較</h4><small>依目前高亮指標繪製；長條與數值均為合成示範資料，非市場表現。</small></div><div className="comparison-bar-list" role="img" aria-label={`目前比較候選的合成示範 ${metric.label} 相對長條圖`}><label className="comparison-baseline-toggle"><span>差異對比基準</span><select aria-label="長條圖差異對比基準" value={baseline} onChange={event => onBaselineChange(event.target.value as DemoComparisonBaseline)}><option value="comparison_mean">目前比較平均值</option><option value="synthetic_market">合成示範整體基準（非市場）</option></select></label><label className="comparison-color-mode"><input type="checkbox" aria-label="色盲友善差異色彩" checked={colorVisionFriendly} onChange={event => onColorVisionFriendlyChange(event.target.checked)} /><span>色盲友善差異色彩</span><small>高於採藍色；低於採橙色；文字與正負號維持可讀。</small></label>{baseline === "synthetic_market" && <small className="comparison-baseline-disclosure">「合成示範整體基準」由本頁固定示範候選計算，不是整體市場、指數或市場基準值。</small>}{candidates.map(candidate => { const value = metric.getValue(candidate); const width = Math.max(5, Math.round((value / maximum) * 100)); const isActive = candidate.ticker === activeTicker; return <div className={`comparison-bar-row ${isActive ? "is-active" : ""}`} key={candidate.ticker} tabIndex={0} aria-describedby={isActive ? "comparison-bar-tooltip" : undefined} onMouseEnter={() => setActiveTicker(candidate.ticker)} onMouseLeave={() => setActiveTicker(null)} onFocus={() => setActiveTicker(candidate.ticker)} onBlur={() => setActiveTicker(null)}><strong>{candidate.ticker}</strong><span><i style={{ width: `${width}%` }} /></span><b>{metric.format(value)}</b></div>; })}{activeCandidate && <div id="comparison-bar-tooltip" className="comparison-bar-tooltip" role="tooltip"><strong>{activeCandidate.ticker}</strong><span>{metric.label}</span><b>{metric.format(metric.getValue(activeCandidate))}</b><em className={`comparison-baseline-difference ${baselineDifferenceState}`}>{baselineDifferenceText}</em><small>{baseline === "comparison_mean" ? "合成示範資料／非市場資料" : "合成示範整體基準／非市場資料"}</small></div>}</div></section>;
}

function DemoComparisonExportPanel({ title, note, watermark, watermarkOpacity, watermarkPosition, includePageNumber, isExporting, onTitleChange, onNoteChange, onWatermarkChange, onWatermarkOpacityChange, onWatermarkPositionChange, onPageNumberChange, onPreview, onExport }: { title: string; note: string; watermark: string; watermarkOpacity: number; watermarkPosition: DemoWatermarkPosition; includePageNumber: boolean; isExporting: boolean; onTitleChange: (value: string) => void; onNoteChange: (value: string) => void; onWatermarkChange: (value: string) => void; onWatermarkOpacityChange: (value: number) => void; onWatermarkPositionChange: (value: DemoWatermarkPosition) => void; onPageNumberChange: (value: boolean) => void; onPreview: () => void; onExport: (format: DemoComparisonExportFormat) => void }) {
  return <section className="comparison-export-panel" aria-label="匯出合成示範比較"><div><strong>匯出比較結果</strong><small>PNG 與 PDF 只含目前合成候選、目前高亮指標與不可移除的非市場資料警示；產生與下載均在瀏覽器中完成。</small></div><div className="comparison-export-fields"><label><span>匯出標題（選填）</span><input aria-label="匯出標題（選填）" value={title} maxLength={DEMO_EXPORT_TITLE_LIMIT} onChange={event => onTitleChange(event.target.value)} placeholder="例如：我的示範比較" /><small className={title.length >= DEMO_EXPORT_TITLE_LIMIT * .85 ? "near-limit" : ""}>{title.length}/{DEMO_EXPORT_TITLE_LIMIT} 字</small></label><label><span>備註（選填）</span><textarea aria-label="備註（選填）" value={note} maxLength={DEMO_EXPORT_NOTE_LIMIT} onChange={event => onNoteChange(event.target.value)} placeholder="例如：僅供討論操作流程" /><small className={note.length >= DEMO_EXPORT_NOTE_LIMIT * .85 ? "near-limit" : ""}>{note.length}/{DEMO_EXPORT_NOTE_LIMIT} 字</small></label><label><span>PDF 浮水印（選填）</span><input aria-label="PDF 浮水印（選填）" value={watermark} maxLength={DEMO_EXPORT_WATERMARK_LIMIT} onChange={event => onWatermarkChange(event.target.value)} placeholder="例如：Internal demo" /><small className={watermark.length >= DEMO_EXPORT_WATERMARK_LIMIT * .85 ? "near-limit" : ""}>{watermark.length}/{DEMO_EXPORT_WATERMARK_LIMIT} 字</small></label><label><span>浮水印位置</span><select aria-label="PDF 浮水印位置" value={watermarkPosition} onChange={event => onWatermarkPositionChange(event.target.value as DemoWatermarkPosition)}><option value="center">中央</option><option value="top_left">左上</option><option value="top_right">右上</option><option value="bottom_left">左下</option><option value="bottom_right">右下</option></select><small>避免與固定資料警示重疊。</small></label><label><span>浮水印透明度</span><input aria-label="PDF 浮水印透明度" type="range" min={DEMO_WATERMARK_OPACITY_MIN} max={DEMO_WATERMARK_OPACITY_MAX} value={watermarkOpacity} onChange={event => onWatermarkOpacityChange(Number(event.target.value))} /><small>{watermarkOpacity}%（{DEMO_WATERMARK_OPACITY_MIN}%–{DEMO_WATERMARK_OPACITY_MAX}%）</small></label><label className="comparison-pdf-option"><input type="checkbox" aria-label="PDF 加入頁碼" checked={includePageNumber} onChange={event => onPageNumberChange(event.target.checked)} /><span>PDF 加入頁碼</span><small>僅影響 PDF；顯示「第 1 頁 / 1」。</small></label></div><div className="comparison-export-actions"><Button type="button" variant="outline" disabled={isExporting} onClick={onPreview}>預覽 PDF</Button><Button type="button" variant="outline" disabled={isExporting} onClick={() => onExport("png")}><Download size={14} />{isExporting ? "正在建立…" : "匯出 PNG"}</Button><Button type="button" variant="outline" disabled={isExporting} onClick={() => onExport("pdf")}><Download size={14} />{isExporting ? "正在建立…" : "匯出 PDF"}</Button></div></section>;
}

function DemoComparisonSharePanel({ link, copied, onCreate }: { link: string | null; copied: boolean; onCreate: () => void }) {
  return <section className="comparison-share-panel" aria-label="分享合成示範比較"><div><strong>產生分享連結</strong><small>連結只保存這一頁的合成示範市場、篩選條件、比較順序、圖表指標與資料警示；不含真實市場資料、帳戶或回測結果。</small></div><Button type="button" variant="outline" onClick={onCreate}><Link2 size={14} />{copied ? "已複製分享連結" : "產生分享連結"}</Button>{link && <label><span>可分享的合成示範連結</span><input aria-label="可分享的合成示範連結" readOnly value={link} onFocus={event => event.currentTarget.select()} /><small>{copied ? "已嘗試複製到剪貼簿；也可點欄位後自行複製。" : "請點欄位後複製；瀏覽器禁止剪貼簿時不會影響連結內容。"}</small></label>}</section>;
}

function DemoPdfPreviewDialog({ open, onOpenChange, svg, isExporting, onExport }: { open: boolean; onOpenChange: (open: boolean) => void; svg: string; isExporting: boolean; onExport: () => void }) {
  const source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="demo-pdf-preview-dialog"><DialogHeader><DialogTitle>PDF 匯出預覽</DialogTitle><DialogDescription>此預覽即為目前標題、備註、頁碼與浮水印將套用到 PDF 的合成示範報表；固定非市場資料／非績效警示不可移除。</DialogDescription></DialogHeader><figure className="demo-pdf-preview-canvas"><img src={source} alt="合成示範比較 PDF 預覽" /></figure><DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>返回調整</Button><Button type="button" disabled={isExporting} onClick={onExport}><Download size={14} />{isExporting ? "正在建立…" : "下載 PDF"}</Button></DialogFooter></DialogContent></Dialog>;
}

function DemoCandidateReasonTooltip({ candidate, filters, isCompared, comparisonFull, onToggleComparison }: { candidate: SelectionCandidate; filters: SelectionFilters; isCompared: boolean; comparisonFull: boolean; onToggleComparison: (ticker: string) => void }) {
  const [open, setOpen] = useState(false);
  const momentum = candidate.momentum60d ?? 0;
  const averageVolume = candidate.averageVolume20d ?? 0;
  const isAboveLongMa = candidate.aboveLongMa === true;
  const reasons = [
    { label: "60 日動能", value: `${(momentum * 100).toFixed(1)}%`, threshold: `門檻 ${(filters.minMomentumPct * 100).toFixed(1)}%`, passed: momentum >= filters.minMomentumPct },
    { label: "60 日均線", value: isAboveLongMa ? "收盤價高於均線" : "收盤價低於均線", threshold: filters.requireAboveLongMa ? "需高於均線" : "此條件未啟用", passed: !filters.requireAboveLongMa || isAboveLongMa },
    { label: "20 日平均量", value: Math.round(averageVolume).toLocaleString(), threshold: `門檻 ${Math.round(filters.minAverageVolume).toLocaleString()}`, passed: averageVolume >= filters.minAverageVolume },
  ];

  return <Tooltip delayDuration={DEMO_TOOLTIP_DELAY_MS} skipDelayDuration={0} open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild>
      <button type="button" className="candidate-reason-trigger" aria-label={`查看 ${candidate.ticker} 的篩選理由`} onClick={event => { event.preventDefault(); setOpen(current => !current); }}>
        <Info size={13} />
      </button>
    </TooltipTrigger>
    <TooltipContent side="left" sideOffset={9} className="candidate-reason-tooltip" onPointerDownOutside={() => setOpen(false)} onEscapeKeyDown={() => setOpen(false)}>
      <div className="candidate-tooltip-heading"><strong>{candidate.ticker} 的條件理由</strong><button type="button" className="candidate-tooltip-close" aria-label={`關閉 ${candidate.ticker} 的篩選理由`} onClick={() => setOpen(false)}><X size={13} /></button></div>
      <ul>
        {reasons.map(reason => <li key={reason.label} className={reason.passed ? "met" : "not-met"}><span>{reason.label}</span><b>{reason.passed ? "符合" : "未符合"}</b><small><em className={reason.passed ? "value-met" : "value-not-met"}>{reason.passed && <Check aria-hidden="true" size={12} strokeWidth={3} />}{reason.value}</em><i> · {reason.threshold}</i></small></li>)}
      </ul>
      <DemoSparkline candidate={candidate} />
      <Button type="button" size="sm" variant={isCompared ? "secondary" : "outline"} className="tooltip-compare-button" disabled={!isCompared && comparisonFull} onClick={() => onToggleComparison(candidate.ticker)}><Scale size={13} />{isCompared ? "移出比較" : comparisonFull ? "比較清單已滿" : "加入比較"}</Button>
      <p>以上均為合成示範數值，僅用來說明規則判定。</p>
    </TooltipContent>
  </Tooltip>;
}

function DemoOperationGuide({ step, isPlaying, onPlay }: { step: DemoGuideStep; isPlaying: boolean; onPlay: () => void }) {
  const steps: Array<[Exclude<DemoGuideStep, 0>, string, string]> = [[1, "開啟候選理由", "點候選旁的資訊圖示。"], [2, "加入並拖曳比較", "最多選三檔，再拖曳調整順序。"], [3, "閱讀差異高亮", "查看相對差異最大的合成數值。"]];
  return <aside className={`demo-guide ${isPlaying ? "is-playing" : ""}`} aria-label="示範比較操作導覽" aria-live="polite"><div className="demo-guide-heading"><div><strong>操作導覽</strong><small>所有步驟都只操作合成示範資料。</small></div><Button type="button" variant="ghost" className="demo-guide-play" onClick={onPlay} disabled={isPlaying}>{isPlaying ? "導覽播放中…" : "播放操作導覽"}</Button></div><ol>{steps.map(([number, title, note]) => <li key={number} className={step === number ? "active" : step > number ? "complete" : ""}><span>{number}</span><div><strong>{title}</strong><small>{note}</small></div></li>)}</ol></aside>;
}

function DemoComparisonBoard({ candidates, draggingTicker, onDraggingChange, onRemove, onReorder, onMove }: { candidates: SelectionCandidate[]; draggingTicker: string | null; onDraggingChange: (ticker: string | null) => void; onRemove: (ticker: string) => void; onReorder: (source: string, target: string) => void; onMove: (ticker: string, offset: -1 | 1) => void }) {
  const largestDifference = getLargestDemoComparisonDifference(candidates);
  return <section className="demo-comparison enhanced" aria-label="示範候選比較卡"><div><p className="section-kicker">Comparison / 合成示範</p><h3>並排比較 {candidates.length}/3</h3><small>拖曳卡片調整順序；也可用卡片內前後排列按鈕。僅比較合成示範數值，不連線市場資料、不產生回測或投資建議。</small>{largestDifference && <p className="comparison-difference-summary" role="status"><Sparkles size={13} />差異高亮：<strong>{largestDifference.label}</strong>在已比較候選的相對差異最大（範圍 {largestDifference.format(largestDifference.minimum)} 至 {largestDifference.format(largestDifference.maximum)}）。</p>}</div><div className="demo-comparison-grid">{candidates.map((candidate, index) => <article key={candidate.ticker} draggable className={draggingTicker === candidate.ticker ? "is-dragging" : ""} onDragStart={event => { onDraggingChange(candidate.ticker); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", candidate.ticker); }} onDragOver={event => event.preventDefault()} onDrop={() => { if (draggingTicker) onReorder(draggingTicker, candidate.ticker); onDraggingChange(null); }} onDragEnd={() => onDraggingChange(null)}><div className="comparison-card-controls"><span className="comparison-drag-handle" aria-label={`${candidate.ticker} 可拖曳排序`}><GripVertical size={15} /></span><button type="button" aria-label={`將 ${candidate.ticker} 往前排列`} disabled={index === 0} onClick={() => onMove(candidate.ticker, -1)}><ChevronLeft size={13} /></button><button type="button" aria-label={`將 ${candidate.ticker} 往後排列`} disabled={index === candidates.length - 1} onClick={() => onMove(candidate.ticker, 1)}><ChevronRight size={13} /></button><button type="button" aria-label={`從比較移除 ${candidate.ticker}`} onClick={() => onRemove(candidate.ticker)}><X size={13} /></button></div><strong>{candidate.ticker}</strong><span>{candidate.name}</span><DemoSparkline candidate={candidate} />{DEMO_COMPARISON_METRICS.map(metric => <small key={metric.key} className={largestDifference?.key === metric.key ? "largest-difference" : ""}>{metric.label}：{metric.format(metric.getValue(candidate))}{largestDifference?.key === metric.key && <b>差異最大</b>}</small>)}</article>)}</div></section>;
}

function EnhancedDemoComparisonBoard({ candidates, draggingTicker, dropTargetTicker, highlight, onDraggingChange, onDropTargetChange, onHighlightChange, onRemove, onClear, onReorder, onMove }: { candidates: SelectionCandidate[]; draggingTicker: string | null; dropTargetTicker: string | null; highlight: DemoComparisonHighlight; onDraggingChange: (ticker: string | null) => void; onDropTargetChange: (ticker: string | null) => void; onHighlightChange: (value: DemoComparisonHighlight) => void; onRemove: (ticker: string) => void; onClear: () => void; onReorder: (source: string, target: string) => void; onMove: (ticker: string, offset: -1 | 1) => void }) {
  const highlightedDifference = getDemoComparisonDifference(candidates, highlight);
  const summaryPrefix = highlight === "auto" ? "相對差異最大" : "自訂高亮";
  return <section className={`demo-comparison enhanced enhanced-controls ${draggingTicker ? "is-dragging-cards" : ""}`} aria-label="示範候選比較卡"><div><p className="section-kicker">Comparison / 合成示範</p><div className="comparison-heading-row"><h3>並排比較 {candidates.length}/3</h3><Button type="button" variant="ghost" className="comparison-clear" onClick={onClear}><X size={13} />一鍵清空</Button></div><small>拖曳卡片調整順序；也可用卡片內前後排列按鈕。僅比較合成示範數值，不連線市場資料、不產生回測或投資建議。</small><label className="comparison-highlight-select"><span>高亮指標</span><select value={highlight} onChange={event => onHighlightChange(event.target.value as DemoComparisonHighlight)}><option value="auto">自動：最大相對差異</option>{DEMO_COMPARISON_METRICS.map(metric => <option key={metric.key} value={metric.key}>{metric.label}</option>)}</select></label>{highlightedDifference && <p className="comparison-difference-summary" role="status"><Sparkles size={13} />{summaryPrefix}：<strong>{highlightedDifference.label}</strong>（範圍 {highlightedDifference.format(highlightedDifference.minimum)} 至 {highlightedDifference.format(highlightedDifference.maximum)}）。</p>}</div><div className="demo-comparison-grid">{candidates.map((candidate, index) => <article key={candidate.ticker} draggable className={`${draggingTicker === candidate.ticker ? "is-dragging" : ""} ${dropTargetTicker === candidate.ticker && draggingTicker !== candidate.ticker ? "is-drop-target" : ""}`} onDragStart={event => { onDraggingChange(candidate.ticker); if (event.dataTransfer) { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", candidate.ticker); } }} onDragEnter={event => { event.preventDefault(); if (draggingTicker && draggingTicker !== candidate.ticker) onDropTargetChange(candidate.ticker); }} onDragOver={event => event.preventDefault()} onDrop={() => { if (draggingTicker) onReorder(draggingTicker, candidate.ticker); onDraggingChange(null); onDropTargetChange(null); }} onDragEnd={() => { onDraggingChange(null); onDropTargetChange(null); }}><div className="comparison-card-controls"><span className="comparison-drag-handle" aria-label={`${candidate.ticker} 可拖曳排序`}><GripVertical size={15} /></span><button type="button" aria-label={`將 ${candidate.ticker} 往前排列`} disabled={index === 0} onClick={() => onMove(candidate.ticker, -1)}><ChevronLeft size={13} /></button><button type="button" aria-label={`將 ${candidate.ticker} 往後排列`} disabled={index === candidates.length - 1} onClick={() => onMove(candidate.ticker, 1)}><ChevronRight size={13} /></button><button type="button" aria-label={`從比較移除 ${candidate.ticker}`} onClick={() => onRemove(candidate.ticker)}><X size={13} /></button></div><strong>{candidate.ticker}</strong><span>{candidate.name}</span><DemoSparkline candidate={candidate} />{DEMO_COMPARISON_METRICS.map(metric => <small key={metric.key} className={highlightedDifference?.key === metric.key ? "largest-difference" : ""}>{metric.label}：{metric.format(metric.getValue(candidate))}{highlightedDifference?.key === metric.key && <b>{highlight === "auto" ? "差異最大" : "已高亮"}</b>}</small>)}</article>)}</div></section>;
}

export default function SelectionWorkbench() {
  const [market, setMarket] = useState<SelectionMarket>("us");
  const [instrument, setInstrument] = useState<SelectionInstrument>("stock");
  const [mode, setMode] = useState<SelectionMode>("screen");
  const [selfText, setSelfText] = useState("");
  const [poolText, setPoolText] = useState("");
  const [filters, setFilters] = useState<SelectionFilters>(DEFAULT_SELECTION_FILTERS);
  const [isDemo, setIsDemo] = useState(true);
  const [transition, setTransition] = useState<DemoTransition>("idle");
  const [isResearchConfirmOpen, setIsResearchConfirmOpen] = useState(false);
  const [selectedTickers, setSelectedTickers] = useState<string[]>([DEMO_CANDIDATES.us[0]!.ticker]);
  const [comparedTickers, setComparedTickers] = useState<string[]>([]);
  const [draggingComparisonTicker, setDraggingComparisonTicker] = useState<string | null>(null);
  const [comparisonDropTarget, setComparisonDropTarget] = useState<string | null>(null);
  const [comparisonHighlight, setComparisonHighlight] = useState<DemoComparisonHighlight>("auto");
  const [clearedComparison, setClearedComparison] = useState<ClearedDemoComparison | null>(null);
  const [undoNow, setUndoNow] = useState(0);
  const [isComparisonExporting, setIsComparisonExporting] = useState(false);
  const [comparisonExportError, setComparisonExportError] = useState<string | null>(null);
  const [comparisonExportTitle, setComparisonExportTitle] = useState("");
  const [comparisonExportNote, setComparisonExportNote] = useState("");
  const [comparisonExportWatermark, setComparisonExportWatermark] = useState("");
  const [comparisonExportWatermarkOpacity, setComparisonExportWatermarkOpacity] = useState(() => loadDemoWatermarkPreferences().opacity);
  const [comparisonExportWatermarkPosition, setComparisonExportWatermarkPosition] = useState<DemoWatermarkPosition>(() => loadDemoWatermarkPreferences().position);
  const [includeComparisonPageNumber, setIncludeComparisonPageNumber] = useState(true);
  const [isComparisonPdfPreviewOpen, setIsComparisonPdfPreviewOpen] = useState(false);
  const [comparisonBaseline, setComparisonBaseline] = useState<DemoComparisonBaseline>("comparison_mean");
  const [isColorVisionFriendly, setIsColorVisionFriendly] = useState(false);
  const [comparisonShareLink, setComparisonShareLink] = useState<string | null>(null);
  const [isComparisonShareCopied, setIsComparisonShareCopied] = useState(false);
  const comparisonUndoTimer = useRef<number | null>(null);
  const [demoGuideStep, setDemoGuideStep] = useState<DemoGuideStep>(0);
  const [isDemoGuidePlaying, setIsDemoGuidePlaying] = useState(false);
  const [assistantResult, setAssistantResult] = useState<AiSelectionAssist | null>(null);
  const assistant = trpc.selection.assist.useMutation();
  const screenInput = useMemo(() => ({ market, instrument, tickers: normalizeTickerList(poolText), filters }), [market, instrument, poolText, filters]);
  const formalSelectionIssue = useMemo(() => {
    if (mode !== "screen" || isDemo) return null;
    if (instrument !== "stock") return "股票期貨與單純期貨尚缺合約乘數、保證金、到期與展期資料，不能以股票日線篩選。";
    if (!screenInput.tickers.length) return "請先輸入至少一檔研究池代號；系統不會自行補入或推薦候選。";
    if (screenInput.tickers.length > 10) return "研究池最多 10 檔，請先縮小範圍以保留逐檔可解釋性。";
    const mismatched = screenInput.tickers.filter(ticker => !belongsToMarket(ticker, market));
    if (mismatched.length) return `${mismatched.join("、")} 不符合目前 ${MARKET_CONFIGURATION[market].label} 的代號格式。`;
    if (!Number.isFinite(filters.minMomentumPct) || filters.minMomentumPct < -1 || filters.minMomentumPct > 5) return "最小 60 日動能須在 -100% 至 500% 間，避免空白或錯置單位。";
    if (!Number.isFinite(filters.minAverageVolume) || filters.minAverageVolume < 0 || filters.minAverageVolume > 1_000_000_000_000) return "最小 20 日平均量須為 0 到 1 兆間的數字。";
    if (!Number.isFinite(filters.maxCandidates) || filters.maxCandidates < 1 || filters.maxCandidates > 10) return "最多候選數須在 1–10 間。";
    return null;
  }, [mode, isDemo, instrument, screenInput.tickers, market, filters]);
  const screening = trpc.selection.screen.useQuery(screenInput, { enabled: mode === "screen" && !isDemo && !formalSelectionIssue && screenInput.tickers.length > 0, retry: false, staleTime: 0 });
  const config = MARKET_CONFIGURATION[market];
  const demoCandidates = useMemo(() => DEMO_CANDIDATES[market].map(candidate => {
    const passed = candidate.momentum60d !== null && candidate.aboveLongMa !== null && candidate.averageVolume20d !== null && candidate.momentum60d >= filters.minMomentumPct && (!filters.requireAboveLongMa || candidate.aboveLongMa) && candidate.averageVolume20d >= filters.minAverageVolume;
    return { ...candidate, passed, reasons: [`示範 60 日動能 ${(candidate.momentum60d! * 100).toFixed(1)}%`, candidate.aboveLongMa ? "示範收盤價高於 60 日均線" : "示範收盤價低於 60 日均線", `示範 20 日平均量 ${Math.round(candidate.averageVolume20d!).toLocaleString()}`] };
  }).sort((a, b) => Number(b.passed) - Number(a.passed) || (b.momentum60d ?? -Infinity) - (a.momentum60d ?? -Infinity)).slice(0, filters.maxCandidates), [market, filters]);
  const comparedCandidates = useMemo(() => comparedTickers.map(ticker => demoCandidates.find(candidate => candidate.ticker === ticker)).filter((candidate): candidate is SelectionCandidate => Boolean(candidate)), [comparedTickers, demoCandidates]);
  const largestDemoDifference = useMemo(() => getLargestDemoComparisonDifference(comparedCandidates), [comparedCandidates]);
  const showingDemo = mode === "screen" && isDemo;
  const activeScreening = showingDemo ? { candidates: demoCandidates, dataAsOf: "示範時間點", warning: "這是用於操作預覽的合成示範資料；不連線市場資料、不代表歷史績效，也不能作為研究結論或投資建議。" } : screening.data;
  const selfTickers = normalizeTickerList(selfText);
  const invalidSelfTickers = selfTickers.filter(ticker => !belongsToMarket(ticker, market));
  const validSelfTickers = selfTickers.filter(ticker => belongsToMarket(ticker, market));
  const displayedTickers = mode === "self" ? validSelfTickers : selectedTickers.filter(ticker => !showingDemo || demoCandidates.some(candidate => candidate.ticker === ticker && candidate.passed));
  const transitionClass = transition === "leaving" ? "is-leaving-demo" : transition === "entering" ? "is-entering-research" : "";
  const undoRemainingMs = clearedComparison ? Math.max(0, DEMO_COMPARISON_UNDO_MS - (undoNow - clearedComparison.clearedAt)) : 0;
  const undoProgress = clearedComparison ? Math.min(100, Math.max(0, (undoRemainingMs / DEMO_COMPARISON_UNDO_MS) * 100)) : 0;
  const comparisonPdfPreviewSvg = useMemo(() => buildDemoComparisonReportSvg({ market, candidates: comparedCandidates, highlight: comparisonHighlight, title: comparisonExportTitle, note: comparisonExportNote, watermark: comparisonExportWatermark, watermarkOpacity: comparisonExportWatermarkOpacity, watermarkPosition: comparisonExportWatermarkPosition, includePageNumber: includeComparisonPageNumber }), [market, comparedCandidates, comparisonHighlight, comparisonExportTitle, comparisonExportNote, comparisonExportWatermark, comparisonExportWatermarkOpacity, comparisonExportWatermarkPosition, includeComparisonPageNumber]);

  useEffect(() => () => { if (comparisonUndoTimer.current !== null) window.clearTimeout(comparisonUndoTimer.current); }, []);
  useEffect(() => {
    if (!clearedComparison) return;
    setUndoNow(Date.now());
    const interval = window.setInterval(() => setUndoNow(Date.now()), 100);
    return () => window.clearInterval(interval);
  }, [clearedComparison?.clearedAt]);
  useEffect(() => {
    try {
      window.localStorage.setItem(DEMO_WATERMARK_PREFERENCES_KEY, JSON.stringify({ opacity: comparisonExportWatermarkOpacity, position: comparisonExportWatermarkPosition }));
    } catch {
      // Browser privacy settings can block storage; the current export still uses the in-memory selection.
    }
  }, [comparisonExportWatermarkOpacity, comparisonExportWatermarkPosition]);
  useEffect(() => {
    const shared = parseDemoComparisonShareHash(window.location.hash);
    if (!shared) return;
    setMarket(shared.market);
    setInstrument("stock");
    setMode("screen");
    setIsDemo(true);
    setFilters(shared.filters);
    setSelectedTickers(shared.selectedTickers);
    setComparedTickers(shared.comparedTickers);
    setComparisonHighlight(shared.highlight);
    setComparisonBaseline(shared.baseline);
    setIsColorVisionFriendly(shared.colorVisionFriendly);
  }, []);
  useEffect(() => {
    setComparisonShareLink(null);
    setIsComparisonShareCopied(false);
  }, [market, filters, selectedTickers, comparedTickers, comparisonHighlight, comparisonBaseline, isColorVisionFriendly]);

  const applyAssistant = async () => {
    const result = await assistant.mutateAsync({ intent: selfText });
    setAssistantResult(result);
    if (result.market) setMarket(result.market);
    if (result.instrument) setInstrument(result.instrument);
    if (result.explicitTickers.length) setSelfText(result.explicitTickers.join(", "));
    setFilters(current => ({ ...current, ...result.suggestedFilters, maxCandidates: Math.min(10, Math.max(1, result.suggestedFilters.maxCandidates ?? current.maxCandidates)) }));
  };

  const toggleCandidate = (ticker: string) => setSelectedTickers(current => current.includes(ticker) ? current.filter(value => value !== ticker) : [...current, ticker].slice(0, 5));
  const toggleComparison = (ticker: string) => {
    if (clearedComparison) {
      if (comparisonUndoTimer.current !== null) window.clearTimeout(comparisonUndoTimer.current);
      setClearedComparison(null);
      comparisonUndoTimer.current = null;
    }
    setComparedTickers(current => current.includes(ticker) ? current.filter(value => value !== ticker) : current.length >= 3 ? current : [...current, ticker]);
  };
  const reorderComparison = (sourceTicker: string, targetTicker: string) => setComparedTickers(current => {
    const sourceIndex = current.indexOf(sourceTicker);
    const targetIndex = current.indexOf(targetTicker);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return current;
    const next = [...current];
    const [moved] = next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, moved!);
    return next;
  });
  const moveComparison = (ticker: string, offset: -1 | 1) => setComparedTickers(current => {
    const index = current.indexOf(ticker);
    const targetIndex = index + offset;
    if (index < 0 || targetIndex < 0 || targetIndex >= current.length) return current;
    const next = [...current];
    [next[index], next[targetIndex]] = [next[targetIndex]!, next[index]!];
    return next;
  });
  const clearComparison = () => {
    if (!comparedTickers.length) return;
    if (comparisonUndoTimer.current !== null) window.clearTimeout(comparisonUndoTimer.current);
    const clearedAt = Date.now();
    setClearedComparison({ tickers: [...comparedTickers], highlight: comparisonHighlight, clearedAt });
    setUndoNow(clearedAt);
    setComparedTickers([]);
    setDraggingComparisonTicker(null);
    setComparisonDropTarget(null);
    comparisonUndoTimer.current = window.setTimeout(() => { setClearedComparison(null); comparisonUndoTimer.current = null; }, DEMO_COMPARISON_UNDO_MS);
  };
  const restoreClearedComparison = () => {
    if (!clearedComparison) return;
    if (comparisonUndoTimer.current !== null) window.clearTimeout(comparisonUndoTimer.current);
    setComparedTickers(clearedComparison.tickers);
    setComparisonHighlight(clearedComparison.highlight);
    setClearedComparison(null);
    comparisonUndoTimer.current = null;
  };
  const exportDemoComparison = async (format: DemoComparisonExportFormat) => {
    if (!comparedCandidates.length || isComparisonExporting) return;
    setIsComparisonExporting(true);
    setComparisonExportError(null);
    try {
      const svg = buildDemoComparisonReportSvg({ market, candidates: comparedCandidates, highlight: comparisonHighlight, title: comparisonExportTitle, note: comparisonExportNote, watermark: format === "pdf" ? comparisonExportWatermark : undefined, watermarkOpacity: comparisonExportWatermarkOpacity, watermarkPosition: comparisonExportWatermarkPosition, includePageNumber: format === "pdf" && includeComparisonPageNumber });
      const png = await renderDemoReportAsPng(svg);
      const stem = `historical-investment-demo-comparison-${market}`;
      if (format === "png") downloadDataUrl(png, `${stem}.png`);
      else {
        const { jsPDF } = await import("jspdf");
        const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [1200, 480], hotfixes: ["px_scaling"] });
        pdf.addImage(png, "PNG", 0, 0, 1200, 480);
        pdf.save(`${stem}.pdf`);
        setIsComparisonPdfPreviewOpen(false);
      }
    } catch (error) {
      setComparisonExportError(error instanceof Error ? error.message : "目前無法匯出示範比較結果");
    } finally {
      setIsComparisonExporting(false);
    }
  };
  const createDemoComparisonShareLink = async () => {
    if (!comparedCandidates.length || typeof window === "undefined") return;
    const state: DemoComparisonShareState = { version: 1, market, filters, selectedTickers, comparedTickers, highlight: comparisonHighlight, baseline: comparisonBaseline, colorVisionFriendly: isColorVisionFriendly };
    const url = `${window.location.origin}${window.location.pathname}${buildDemoComparisonShareHash(state)}`;
    setComparisonShareLink(url);
    setIsComparisonShareCopied(false);
    try {
      await window.navigator.clipboard?.writeText(url);
      setIsComparisonShareCopied(true);
    } catch {
      // The URL remains visible for manual copying when a browser blocks clipboard access.
    }
  };
  const playDemoGuide = () => {
    if (isDemoGuidePlaying) return;
    const reduceMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setIsDemoGuidePlaying(true);
    if (reduceMotion) {
      setDemoGuideStep(3);
      window.setTimeout(() => { setDemoGuideStep(0); setIsDemoGuidePlaying(false); }, 1000);
      return;
    }
    setDemoGuideStep(1);
    window.setTimeout(() => setDemoGuideStep(2), 850);
    window.setTimeout(() => setDemoGuideStep(3), 1700);
    window.setTimeout(() => { setDemoGuideStep(0); setIsDemoGuidePlaying(false); }, 2700);
  };
  const loadDemo = () => {
    setMarket("us");
    setInstrument("stock");
    setMode("screen");
    setFilters(DEFAULT_SELECTION_FILTERS);
    setSelfText("");
    setPoolText("");
    setSelectedTickers([DEMO_CANDIDATES.us[0]!.ticker]);
    setComparedTickers([]);
    setDraggingComparisonTicker(null);
    setComparisonDropTarget(null);
    setComparisonHighlight("auto");
    setComparisonBaseline("comparison_mean");
    setIsColorVisionFriendly(false);
    setComparisonShareLink(null);
    setIsComparisonShareCopied(false);
    setClearedComparison(null);
    setComparisonExportError(null);
    setComparisonExportTitle("");
    setComparisonExportNote("");
    setComparisonExportWatermark("");
    setIncludeComparisonPageNumber(true);
    setIsComparisonPdfPreviewOpen(false);
    setDemoGuideStep(0);
    setIsDemoGuidePlaying(false);
    setAssistantResult(null);
    setTransition("idle");
    setIsResearchConfirmOpen(false);
    setIsDemo(true);
  };
  const applySelectionNote = (settings: Record<string, unknown>) => {
    const restored = readSelectionSettings(settings);
    setMarket(restored.market);
    setInstrument(restored.instrument);
    setMode(restored.mode);
    setSelfText(restored.selfText);
    setPoolText(restored.poolText);
    setFilters(restored.filters);
    setSelectedTickers([]);
    setComparedTickers([]);
    setClearedComparison(null);
    setComparisonShareLink(null);
    setAssistantResult(null);
    setTransition("idle");
    setIsDemo(false);
  };
  const finishResearchTransition = () => {
    setIsDemo(false);
    setPoolText("");
    setSelectedTickers([]);
    setComparedTickers([]);
    setComparisonBaseline("comparison_mean");
    setIsColorVisionFriendly(false);
    setComparisonShareLink(null);
    setIsComparisonShareCopied(false);
    setClearedComparison(null);
    setIsComparisonPdfPreviewOpen(false);
    setTransition("entering");
    window.setTimeout(() => setTransition("idle"), 190);
  };
  const beginResearch = () => setIsResearchConfirmOpen(true);
  const confirmBeginResearch = () => {
    setIsResearchConfirmOpen(false);
    const reduceMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      setIsDemo(false);
      setPoolText("");
      setSelectedTickers([]);
      setComparedTickers([]);
      return;
    }
    setTransition("leaving");
    window.setTimeout(finishResearchTransition, 180);
  };
  const exportDemoCsv = () => {
    const content = `\uFEFF${buildDemoSelectionCsv({ market, filters, candidates: demoCandidates, selectedTickers })}`;
    const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `historical-investment-demo-${market}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const readyForResearch = displayedTickers.length > 0 && instrument === "stock";

  return <main className="app-shell selection-shell">
    <header className="strategy-topbar">
      <div><p className="eyebrow"><WandSparkles size={15} /> Guided Selection</p><h1>從市場開始，<br />再讓規則挑出研究候選。</h1></div>
      <div className="strategy-topbar-actions"><p><ShieldAlert size={17} />候選清單依你明示的研究池與公開日線規則排序，不是推薦、預測或買賣建議。</p><div className="topbar-demo-actions"><Button type="button" variant="outline" className="demo-trigger" onClick={loadDemo}><Sparkles size={15} />載入互動示範</Button><Link href="/" className="back-link"><ArrowLeft size={15} />單一情境模擬</Link></div></div>
    </header>

    <section className="selection-layout">
      <section className="selection-card" aria-labelledby="selection-heading">
        <div className="selection-heading"><p className="section-kicker">01 / 市場與商品</p><h2 id="selection-heading">先限制研究邊界。</h2><p>每個選項都會決定代號格式、報價幣別、資料可得性及是否能進入目前的日線回測。</p></div>
        <WorkspaceOnboardingTour workspace="selection" workspaceTitle="選股入口" steps={[...selectionTour]} onLoadExample={loadDemo} />
        <ResearchFieldGuide title="新手先走這三步，不必先懂所有術語" summary="頁面預設開啟合成互動示範。先操作它理解條件，再決定是否切入需要自行輸入研究池的正式歷史研究。" items={[
          { label: "選市場", example: "美股／USD／AAPL 格式", why: "市場決定代號格式與資料幣別。", impact: "換市場後，舊市場代號不會被送入下游，避免格式混用。", guardrail: "臺股需 .TW 或 .TWO；港股需四位數 .HK。" },
          { label: "選商品類別", example: "單純股票", why: "先確認目前有沒有足夠資料做金額型模擬。", impact: "股票可進日線研究；期貨與股票期貨會安全停止。", guardrail: "沒有合約規格時，系統不會把股票資料套成衍生商品。" },
          { label: "選股方式", example: "預設規則式示範", why: "分開「自己指定標的」與「在研究池套規則」。", impact: "AI 僅整理明示代號；規則候選只從你提供的研究池產生。" },
          { label: "篩選數字", example: "60 日動能 0%／均線開啟／平均量 0", why: "將觀察條件變成可重複的門檻。", impact: "提高門檻通常會減少候選；結果不是推薦，也不等於未來表現。" },
        ]} />
        <div className="selection-step"><FieldLabel title="市場" lesson={{ title: "市場", example: "美股／USD／AAPL", why: "市場決定可接受的代號格式與報價幣別。", impact: "切換市場會清除跨市場候選與比較。", limit: "市場不是標的推薦；各市場資料可得性不同。" }} /><div className="choice-grid three">{(Object.keys(MARKET_CONFIGURATION) as SelectionMarket[]).map(value => <button type="button" key={value} className={market === value ? "choice-card active" : "choice-card"} onClick={() => { setMarket(value); setSelectedTickers(isDemo ? [DEMO_CANDIDATES[value][0]!.ticker] : []); setComparedTickers([]); setClearedComparison(null); }}><strong>{MARKET_CONFIGURATION[value].label}</strong><small>{MARKET_CONFIGURATION[value].currency} · {MARKET_CONFIGURATION[value].format}</small></button>)}</div></div>
        <div className="selection-step"><FieldLabel title="商品類別" lesson={{ title: "商品類別", example: "單純股票", why: "先確認資料足以支援金額型研究。", impact: "股票可用日線篩選；衍生商品會安全停止。", limit: "期貨與股票期貨需要乘數、保證金、到期與展期資料。" }} /><div className="choice-grid">{instrumentOptions.map(option => <button type="button" key={option.value} className={instrument === option.value ? "choice-card active" : "choice-card"} onClick={() => { setInstrument(option.value); setSelectedTickers([]); }}><strong>{option.label}</strong><small>{option.note}</small></button>)}</div></div>
        {instrument !== "stock" && <div className="selection-guardrail"><ShieldAlert size={18} /><p><strong>目前先停止金額型篩選與回測。</strong>期貨與股票期貨需有可驗證的乘數、保證金、到期、展期、交易時段與合約流動性資料；系統不會把股票日線套用到衍生商品。</p></div>}
      </section>

      <section className="selection-card" aria-label="選股方式">
        <div className="selection-heading"><p className="section-kicker">02 / 選股方式</p><h2>自己指定，或先定義篩選。</h2></div>
        <div className="mode-toggle"><button type="button" className={mode === "self" ? "active" : ""} onClick={() => { setMode("self"); setIsDemo(false); setSelectedTickers([]); setComparedTickers([]); setClearedComparison(null); setTransition("idle"); }}><Bot size={15} />自選＋AI 協助</button><button type="button" className={mode === "screen" ? "active" : ""} onClick={() => { setMode("screen"); setIsDemo(false); setSelectedTickers([]); setComparedTickers([]); setClearedComparison(null); setTransition("idle"); }}><Filter size={15} />規則式候選</button></div>
        {mode === "self" ? <div className="selection-mode-panel"><label className="selection-label"><FieldLabel title="代號或描述" lesson={{ title: "代號或描述", example: "AAPL, MSFT；60 日動能為正", why: "用明確代號限定自選研究範圍。", impact: "AI 只整理已明示代號與條件，不會自行推薦。", limit: "公司名稱或熱門程度不足以推測代號。" }} /><textarea value={selfText} onChange={event => setSelfText(event.target.value)} placeholder={`輸入明確代號，例如 ${config.format}；也可描述你的研究條件，AI 只會轉譯已明示代號與條件。`} /><small>範例：AAPL, MSFT，僅研究 60 日動能為正的標的。AI 不會由公司名稱、熱門程度或文字暗示猜測／推薦代號。</small></label><Button type="button" variant="outline" onClick={applyAssistant} disabled={!selfText.trim() || assistant.isPending}>{assistant.isPending ? "正在整理條件…" : <><Sparkles size={15} />以 AI 整理輸入</>}</Button>{assistantResult && <div className="assistant-result"><strong>AI 轉譯結果</strong><p>{assistantResult.clarification}</p><span>明確代號：{assistantResult.explicitTickers.join("、") || "未擷取"}</span>{assistantResult.unresolvedTerms.length > 0 && <small>仍待確認：{assistantResult.unresolvedTerms.join("、")}</small>}</div>}{assistant.error && <p className="selection-error">AI 目前無法整理輸入；你仍可直接以代號進行研究。</p>}</div> : <div className={`selection-mode-panel ${transitionClass}`}>{showingDemo ? <div className="demo-panel"><strong>可互動示範已載入</strong><p>預設：美股／單純股票／動能至少 0%。切換市場、調整條件與勾選候選，即可預覽篩選行為；示範代號不會查詢市場資料，也不能帶入正式回測。</p><div className="demo-panel-actions"><Button type="button" variant="outline" onClick={beginResearch} disabled={transition === "leaving"}>{transition === "leaving" ? "正在切換正式研究…" : "開始正式研究"}</Button><Button type="button" variant="ghost" className="demo-reset" onClick={loadDemo} disabled={transition === "leaving"}><RotateCcw size={14} />重設為預設值</Button><Button type="button" variant="ghost" className="demo-export" onClick={exportDemoCsv} disabled={transition === "leaving"}>匯出資料 CSV</Button></div></div> : <label className="selection-label"><FieldLabel title="研究池代號（最多 10 檔）" lesson={{ title: "研究池代號", example: "AAPL, MSFT, NVDA", why: "它界定規則可以檢查的候選集合。", impact: "調整研究池會改變可比較候選與篩選結果。", limit: "沒有 point-in-time 成分股與下市資料，不能稱為全市場選股。" }} /><textarea value={poolText} onChange={event => { setPoolText(event.target.value); setSelectedTickers([]); }} placeholder={`請自行輸入同一市場的研究池，例如 ${config.format}`} /><small>範例：AAPL, MSFT, NVDA。候選只會由此研究池篩出；沒有 point-in-time 成分股或下市標的資料，不能稱為全市場選股。</small></label>}<div className="filter-grid"><label><FieldLabel title="最小 60 日動能（%）" lesson={{ title: "最小 60 日動能", example: "0%", why: "設定近期變化的最低觀察門檻。", impact: "提高通常會減少候選，並非品質或未來表現保證。", limit: "日線動能是歷史觀察值，不是預測。" }} /><input type="number" min="-100" max="500" value={pctInput(filters.minMomentumPct)} onChange={event => { const value = Number(event.target.value); setFilters({ ...filters, minMomentumPct: Number.isFinite(value) ? value / 100 : 0 }); }} /><small>範例：0。提高門檻會縮小候選範圍。</small></label><label><FieldLabel title="最小 20 日平均量" lesson={{ title: "最小 20 日平均量", example: "0", why: "用可見成交量門檻排除較低流動性的候選。", impact: "提高會減少候選，不保證可成交或降低風險。", limit: "平均量不等同期貨或股票期貨的流動性。" }} /><input type="number" min="0" max="1000000000000" value={filters.minAverageVolume} onChange={event => { const value = Number(event.target.value); setFilters({ ...filters, minAverageVolume: Number.isFinite(value) ? Math.max(0, value) : 0 }); }} /><small>範例：0。提高可排除較低流動性候選。</small></label><label className="check-line"><input type="checkbox" checked={filters.requireAboveLongMa} onChange={event => setFilters({ ...filters, requireAboveLongMa: event.target.checked })} /> 收盤價高於 60 日均線 <small>開啟時只保留符合此趨勢條件的候選。</small></label><label><FieldLabel title="最多候選數" lesson={{ title: "最多候選數", example: "5", why: "保留能逐檔閱讀的候選數。", impact: "只限制顯示數量，不改變資料或製造推薦排名。", limit: "策略回測最多可帶入五檔。" }} /><input type="number" min="1" max="10" value={filters.maxCandidates} onChange={event => { const value = Number(event.target.value); setFilters({ ...filters, maxCandidates: Number.isFinite(value) ? Math.min(10, Math.max(1, value)) : 1 }); }} /><small>範例：5。只限制顯示數，不代表排名推薦。</small></label></div>{!showingDemo && <InputGuardrail message={formalSelectionIssue} />}</div>}
        <ResearchNotebook workspace="selection" settings={{ market, instrument, mode, selfText, poolText, filters }} onApplySettings={applySelectionNote} fields={[...selectionNoteFields]} />
      </section>

      <section className={`selection-card selection-results ${transitionClass}`} aria-live="polite">
        <div className="selection-heading"><p className="section-kicker">03 / 研究候選</p><h2>候選先可解釋，<br />再帶入回測。</h2></div>
        {showingDemo && <DemoOperationGuide step={demoGuideStep} isPlaying={isDemoGuidePlaying} onPlay={playDemoGuide} />}
        {mode === "self" && <div className="selection-summary"><ListFilter size={24} /><p>{selfTickers.length ? `已擷取 ${validSelfTickers.length} 個符合 ${config.label} 格式的明確代號；請確認它們為單純股票。` : "輸入明確交易所代號後，才會開啟下游研究工具。"}</p></div>}
        {mode === "self" && invalidSelfTickers.length > 0 && <p className="selection-error" role="alert">{invalidSelfTickers.join("、")} 不符合目前選擇的 {config.label} 代號格式，尚未帶入研究工具。請改選市場或修正代號。</p>}
        {mode === "screen" && !showingDemo && !poolText.trim() && <div className="selection-summary"><Lightbulb size={24} /><p>先輸入一組你定義的研究池，再用動能、均線與成交量條件篩選。候選排序不是推薦。</p></div>}
        {screening.isFetching && !showingDemo && <div className="loading-state compact"><span>正在讀取研究池的近期日線資料…</span></div>}
        {screening.error && !showingDemo && <div className="selection-error"><strong>目前無法完成候選排序</strong><p>{screening.error.message}</p></div>}
        {showingDemo && comparedCandidates.length > 0 && <><EnhancedDemoComparisonBoard candidates={comparedCandidates} draggingTicker={draggingComparisonTicker} dropTargetTicker={comparisonDropTarget} highlight={comparisonHighlight} onDraggingChange={setDraggingComparisonTicker} onDropTargetChange={setComparisonDropTarget} onHighlightChange={setComparisonHighlight} onRemove={toggleComparison} onClear={clearComparison} onReorder={reorderComparison} onMove={moveComparison} /><DemoComparisonExportPanel title={comparisonExportTitle} note={comparisonExportNote} watermark={comparisonExportWatermark} watermarkOpacity={comparisonExportWatermarkOpacity} watermarkPosition={comparisonExportWatermarkPosition} includePageNumber={includeComparisonPageNumber} isExporting={isComparisonExporting} onTitleChange={setComparisonExportTitle} onNoteChange={setComparisonExportNote} onWatermarkChange={setComparisonExportWatermark} onWatermarkOpacityChange={setComparisonExportWatermarkOpacity} onWatermarkPositionChange={setComparisonExportWatermarkPosition} onPageNumberChange={setIncludeComparisonPageNumber} onPreview={() => setIsComparisonPdfPreviewOpen(true)} onExport={format => void exportDemoComparison(format)} /><DemoComparisonBarChart candidates={comparedCandidates} highlight={comparisonHighlight} market={market} baseline={comparisonBaseline} colorVisionFriendly={isColorVisionFriendly} onBaselineChange={setComparisonBaseline} onColorVisionFriendlyChange={setIsColorVisionFriendly} /><DemoComparisonSharePanel link={comparisonShareLink} copied={isComparisonShareCopied} onCreate={() => void createDemoComparisonShareLink()} /></>}
        {showingDemo && clearedComparison && <aside className="comparison-undo" role="status"><div><strong>比較清單已清空</strong><small>還有 {Math.ceil(undoRemainingMs / 1000)} 秒可復原原本的排序與高亮指標。</small><div className="comparison-undo-progress" role="progressbar" aria-label="復原剩餘時間" aria-valuemin={0} aria-valuemax={DEMO_COMPARISON_UNDO_MS} aria-valuenow={Math.round(undoRemainingMs)}><i style={{ width: `${undoProgress}%` }} /></div></div><Button type="button" onClick={restoreClearedComparison}><RotateCcw size={14} />復原</Button></aside>}
        {showingDemo && comparisonExportError && <p className="selection-error" role="alert">{comparisonExportError}</p>}
        {mode === "screen" && activeScreening && <><p className={showingDemo ? "selection-disclosure demo-disclosure" : "selection-disclosure"}>{showingDemo ? "示範模式：" : "資料截止日："}{activeScreening.dataAsOf}。{activeScreening.warning}</p>{showingDemo && comparedTickers.length > 0 && <section className="demo-comparison" aria-label="示範候選比較"><div><p className="section-kicker">Comparison / 合成示範</p><h3>並排比較 {comparedTickers.length}/3</h3><small>僅比較合成示範數值；不連線市場資料、不產生回測或投資建議。</small></div><div className="demo-comparison-grid">{comparedTickers.map(ticker => { const candidate = demoCandidates.find(item => item.ticker === ticker); return candidate ? <article key={ticker}><button type="button" aria-label={`從比較移除 ${ticker}`} onClick={() => toggleComparison(ticker)}><X size={13} /></button><strong>{candidate.ticker}</strong><span>{candidate.name}</span><DemoSparkline candidate={candidate} /><small>60 日動能：{candidate.momentum60d === null ? "N/A" : `${(candidate.momentum60d * 100).toFixed(1)}%`}</small></article> : null; })}</div></section>}<div className="candidate-list">{activeScreening.candidates.map(candidate => <label className={candidate.passed ? "candidate-row passed" : "candidate-row"} key={candidate.ticker}><input type="checkbox" disabled={!candidate.passed || instrument !== "stock"} checked={selectedTickers.includes(candidate.ticker)} onChange={() => toggleCandidate(candidate.ticker)} /><div><div className="candidate-name-line"><strong>{candidate.ticker}</strong>{showingDemo && <DemoCandidateReasonTooltip candidate={candidate} filters={filters} isCompared={comparedTickers.includes(candidate.ticker)} comparisonFull={comparedTickers.length >= 3} onToggleComparison={toggleComparison} />}</div><span>{candidate.name}</span><small>{candidate.reasons.join(" · ")}</small><small>{showingDemo ? "示範時間點" : "資料列截止日"}：{candidate.lastDate} · 報價幣別：{candidate.quoteCurrency}</small>{candidate.dataWarning && <small className="warning">{candidate.dataWarning}</small>}</div><div className="candidate-metrics"><b className={candidate.passed ? "pass" : "fail"}>{candidate.passed ? "符合" : "未符合"}</b><span>{candidate.momentum60d === null ? "N/A" : `${(candidate.momentum60d * 100).toFixed(1)}%`}</span></div></label>)}</div></>}
        {readyForResearch && <div className={showingDemo ? "handoff-card demo-handoff" : "handoff-card"}><div><span>{showingDemo ? `已勾選 ${displayedTickers.length} 檔示範候選` : `已選 ${displayedTickers.length} 檔研究標的`}</span><strong>{displayedTickers.join(" · ")}</strong><small>{showingDemo ? "這是帶入流程的視覺預覽；示範代號不會離開本頁，也不會執行回測。" : "會帶入後續表單，不會自動執行回測或生成投資建議。"}</small></div><div className="handoff-actions">{showingDemo ? <><Button type="button" disabled><BarChartIcon />預覽帶入策略回測 <ArrowRight size={15} /></Button>{displayedTickers.length === 1 && <><span className="handoff-link disabled">單一情境</span><span className="handoff-link disabled">策略師</span><span className="handoff-link disabled">投入計畫</span></>}</> : <><Link href={`/strategy?tickers=${encodeURIComponent(displayedTickers.join(","))}&currency=${config.currency}`}><Button type="button"><BarChartIcon />帶入策略回測 <ArrowRight size={15} /></Button></Link>{displayedTickers.length === 1 && <><Link href={routeFor("/", displayedTickers[0]!, config.currency)} className="handoff-link">單一情境</Link><Link href={routeFor("/advisor", displayedTickers[0]!, config.currency)} className="handoff-link">策略師</Link><Link href={routeFor("/contributions", displayedTickers[0]!, config.currency)} className="handoff-link">投入計畫</Link></>}</>}</div></div>}
        {displayedTickers.length > 5 && <p className="selection-error">策略回測目前最多帶入 5 檔標的，請移除部分候選。</p>}
      </section>
    </section>
    <AlertDialog open={isResearchConfirmOpen} onOpenChange={setIsResearchConfirmOpen}>
      <AlertDialogContent className="demo-confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>要離開互動示範嗎？</AlertDialogTitle>
          <AlertDialogDescription>目前的合成候選、篩選條件與勾選狀態會被清除，接著進入需要自行輸入研究池的正式研究流程。此操作不會啟動回測或產生投資建議。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>保留示範</AlertDialogCancel>
          <AlertDialogAction onClick={confirmBeginResearch}>清除示範並開始研究</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <DemoPdfPreviewDialog open={isComparisonPdfPreviewOpen} onOpenChange={setIsComparisonPdfPreviewOpen} svg={comparisonPdfPreviewSvg} isExporting={isComparisonExporting} onExport={() => void exportDemoComparison("pdf")} />
  </main>;
}

function BarChartIcon() { return <ListFilter size={15} />; }
