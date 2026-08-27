import React, { useEffect, useMemo, useState } from "react";
import "./CandlestickPanel.css";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type CandlePoint = { date: string; open?: number; high?: number; low?: number; close: number; volume?: number };
export type CandleMarkerKind = "contribution" | "entry" | "add_on" | "exit" | "signal" | "corporate_action";
export type CandleMarker = { id?: string; date: string; label: string; kind: CandleMarkerKind; signalDate?: string | null; executionDate?: string | null; price?: number | null; quantity?: number | null; amount?: number | null; detail?: string };
export type CandleReferenceLine = { id: string; label: string; price: number; kind: "stop_loss" | "take_profit" | "trailing_stop"; detail: string };

const markerColor: Record<CandleMarkerKind, string> = { contribution: "#8f704b", entry: "#177a5e", add_on: "#b1781a", exit: "#a1433e", signal: "#7456a6", corporate_action: "#516ca7" };
const markerIcon: Record<CandleMarkerKind, string> = { contribution: "＋", entry: "B", add_on: "＋", exit: "S", signal: "◇", corporate_action: "◆" };
const referenceColor: Record<CandleReferenceLine["kind"], string> = { stop_loss: "#b84a47", take_profit: "#188267", trailing_stop: "#9d6e18" };
const formatNumber = (value: number) => new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 }).format(value);
const visibleBounds = (total: number, start: number, end: number) => {
  const size = Math.max(2, Math.min(total, end - start));
  const safeStart = Math.max(0, Math.min(total - size, start));
  return { start: safeStart, end: safeStart + size };
};

type ActiveHint = { type: "marker"; item: CandleMarker; x: number; y: number } | { type: "line"; item: CandleReferenceLine; x: number; y: number };
type WindowRange = { start: number; end: number };
type ChartBookmark = { id: string; name: string; scope: string; startDate: string; endDate: string; visibleCount: number; mode: "latest" | "events" | "custom"; createdAt: string };
type StrategyEventSort = "time" | "pnl" | "return" | "drawdown";
type StrategyEventMetrics = { pnl: number; returnPct: number; maxDrawdownPct: number; costBasis: number };
type StrategyEventBookmark = { id: string; name: string; marker: CandleMarker; start: number; end: number; visibleCount: number; eventIndex: number; metrics: StrategyEventMetrics | null };
const bookmarkStoragePrefix = "historical-investment-visualizer:kline-bookmarks:";
const playbackDelays = { slow: 440, normal: 240, fast: 110 } as const;
type PlaybackSpeed = keyof typeof playbackDelays;

type CandlestickPanelProps = { points: CandlePoint[]; markers?: CandleMarker[]; referenceLines?: CandleReferenceLine[]; bookmarkScope?: string; fullscreen?: boolean; analysisTitle?: string };

export function CandlestickPanel({ points, markers = [], referenceLines = [], bookmarkScope, fullscreen = true, analysisTitle = "K 棒全螢幕分析" }: CandlestickPanelProps) {
  const candles = useMemo(() => points.filter(point => [point.open, point.high, point.low, point.close].every(value => typeof value === "number" && Number.isFinite(value))), [points]);
  const sourceKey = useMemo(() => candles.map(point => point.date).join("|"), [candles]);
  const resolvedBookmarkScope = useMemo(() => bookmarkScope ?? `ohlc:${candles.map(point => `${point.date}:${point.close}`).join("|")}`, [bookmarkScope, candles]);
  const bookmarkStorageKey = `${bookmarkStoragePrefix}${resolvedBookmarkScope}`;
  const defaultRange = useMemo<WindowRange>(() => ({ start: Math.max(0, candles.length - Math.min(160, candles.length)), end: candles.length }), [candles.length]);
  const [range, setRange] = useState<WindowRange>(defaultRange);
  const [activeHint, setActiveHint] = useState<ActiveHint | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [viewMode, setViewMode] = useState<"latest" | "events" | "custom">("latest");
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [rangeError, setRangeError] = useState("");
  const [dragState, setDragState] = useState<{ pointerId: number; x: number; range: WindowRange } | null>(null);
  const [touchState, setTouchState] = useState<{ kind: "pan"; x: number; range: WindowRange } | { kind: "pinch"; distance: number; range: WindowRange } | null>(null);
  const [bookmarkName, setBookmarkName] = useState("");
  const [bookmarks, setBookmarks] = useState<ChartBookmark[]>([]);
  const [strategyEventSort, setStrategyEventSort] = useState<StrategyEventSort>("time");
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playCursor, setPlayCursor] = useState<number | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>("normal");
  const sample = useMemo(() => candles.slice(range.start, range.end), [candles, range]);
  const movingAverages = useMemo(() => candles.map((_, index) => {
    const average = (windowSize: number) => index < windowSize - 1 ? null : candles.slice(index - windowSize + 1, index + 1).reduce((total, point) => total + point.close, 0) / windowSize;
    return { ma5: average(5), ma10: average(10) };
  }), [candles]);
  const strategyEventBookmarks = useMemo<StrategyEventBookmark[]>(() => {
    const names: Partial<Record<CandleMarkerKind, string>> = { entry: "入場", add_on: "加碼", exit: "出場" };
    const ordered = markers.map((marker, index) => ({ marker, index, executionDate: marker.executionDate ?? marker.date, eventIndex: candles.findIndex(point => point.date === (marker.executionDate ?? marker.date)) })).filter(item => item.eventIndex >= 0).sort((left, right) => left.eventIndex - right.eventIndex);
    let costBasis = 0;
    let quantity = 0;
    let entryIndex: number | null = null;
    const generated = ordered.flatMap(({ marker, index, executionDate, eventIndex }) => {
      const eventName = names[marker.kind];
      if (!eventName) return [];
      const amount = marker.amount ?? ((marker.price ?? 0) * (marker.quantity ?? 0));
      if (marker.kind === "entry") {
        costBasis = amount;
        quantity = marker.quantity ?? (marker.price ? amount / marker.price : 0);
        entryIndex = eventIndex;
      } else if (marker.kind === "add_on" && entryIndex !== null) {
        costBasis += amount;
        quantity += marker.quantity ?? (marker.price ? amount / marker.price : 0);
      }
      let metrics: StrategyEventMetrics | null = null;
      if (marker.kind === "exit" && entryIndex !== null && costBasis > 0) {
        const proceeds = amount || ((marker.price ?? 0) * quantity);
        const interval = candles.slice(entryIndex, eventIndex + 1);
        let peak = interval[0]?.close ?? 0;
        const maxDrawdownPct = interval.reduce((worst, point) => {
          peak = Math.max(peak, point.close);
          return Math.min(worst, ((point.close / Math.max(0.000001, peak)) - 1) * 100);
        }, 0);
        metrics = { pnl: proceeds - costBasis, returnPct: ((proceeds / costBasis) - 1) * 100, maxDrawdownPct, costBasis };
        costBasis = 0;
        quantity = 0;
        entryIndex = null;
      }
      const start = Math.max(0, eventIndex - 20);
      const end = Math.min(candles.length, eventIndex + 21);
      const suffix = marker.kind === "exit" && marker.label ? ` · ${marker.label}` : "";
      return [{ id: `strategy-event:${marker.id ?? `${executionDate}-${marker.kind}-${index}`}`, name: `${eventName}${suffix} · ${executionDate}`, marker: { ...marker, executionDate }, start, end, visibleCount: end - start, eventIndex, metrics }];
    });
    const valueFor = (bookmark: StrategyEventBookmark) => strategyEventSort === "pnl" ? bookmark.metrics?.pnl : strategyEventSort === "return" ? bookmark.metrics?.returnPct : bookmark.metrics?.maxDrawdownPct;
    return [...generated].sort((left, right) => {
      if (strategyEventSort === "time") return left.eventIndex - right.eventIndex;
      const leftValue = valueFor(left);
      const rightValue = valueFor(right);
      if (leftValue === undefined || leftValue === null) return rightValue === undefined || rightValue === null ? left.eventIndex - right.eventIndex : 1;
      if (rightValue === undefined || rightValue === null) return -1;
      const direction = strategyEventSort === "drawdown" ? 1 : -1;
      return (leftValue - rightValue) * direction || left.eventIndex - right.eventIndex;
    });
  }, [markers, candles, strategyEventSort]);

  useEffect(() => {
    setRange(defaultRange);
    setViewMode("latest");
    setActiveHint(null);
    setIsFocusMode(false);
    setIsPlaying(false);
    setPlayCursor(null);
  }, [sourceKey, defaultRange.start, defaultRange.end]);

  useEffect(() => {
    if (!isPlaying || playCursor === null || reducedMotion) return;
    if (playCursor >= sample.length - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setPlayCursor(cursor => Math.min(sample.length - 1, (cursor ?? 0) + 1)), playbackDelays[playbackSpeed]);
    return () => window.clearTimeout(timer);
  }, [isPlaying, playCursor, reducedMotion, playbackSpeed, sample.length]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    setDraftStart(candles[range.start]?.date ?? "");
    setDraftEnd(candles[Math.max(range.start, range.end - 1)]?.date ?? "");
  }, [candles, range]);

  useEffect(() => {
    if (typeof window.localStorage === "undefined") return;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(bookmarkStorageKey) ?? "[]");
      setBookmarks(Array.isArray(parsed) ? parsed.filter((item): item is ChartBookmark => item?.scope === resolvedBookmarkScope && typeof item?.name === "string" && typeof item?.startDate === "string" && typeof item?.endDate === "string" && Number.isInteger(item?.visibleCount) && item.visibleCount >= 2) : []);
    } catch {
      setBookmarks([]);
    }
  }, [bookmarkStorageKey, resolvedBookmarkScope]);

  if (candles.length < 2) return <div className="kline-unavailable">此資料來源未回傳完整 OHLC，系統不會以收盤價猜補 K 棒。</div>;

  const hiddenEventIndexes = markers.map(marker => candles.findIndex(point => point.date === marker.date)).filter(index => index >= 0 && (index < range.start || index >= range.end));
  const interactiveMarkers = useMemo(() => markers.filter(marker => sample.some(point => point.date === marker.date)).map((marker, index) => ({ ...marker, id: marker.id ?? `${marker.date}-${marker.kind}-${index}` })), [markers, sample]);
  const markerByDate = useMemo(() => interactiveMarkers.reduce<Record<string, CandleMarker[]>>((grouped, marker) => ({ ...grouped, [marker.date]: [...(grouped[marker.date] ?? []), marker] }), {}), [interactiveMarkers]);
  const inferredReferenceLines = useMemo(() => interactiveMarkers.flatMap(marker => {
    if (marker.kind !== "exit" || !marker.price) return [];
    const kind = marker.label.includes("止損") ? "stop_loss" as const : marker.label.includes("止盈") ? "take_profit" as const : marker.label.includes("停利") ? "trailing_stop" as const : null;
    return kind ? [{ id: `exit-line-${marker.id}`, label: marker.label, price: marker.price, kind, detail: `此線標示歷史回測的實際出場成交價 ${formatNumber(marker.price)}；非保證可成交的盤中觸發價。` }] : [];
  }), [interactiveMarkers]);
  const allReferenceLines = useMemo(() => [...referenceLines, ...inferredReferenceLines], [referenceLines, inferredReferenceLines]);
  const referencePrices = allReferenceLines.filter(line => Number.isFinite(line.price) && line.price > 0).map(line => line.price);
  const minimum = Math.min(...sample.map(point => point.low!), ...referencePrices);
  const maximum = Math.max(...sample.map(point => point.high!), ...referencePrices);
  const volumePoints = sample.map((point, index) => ({ index, volume: point.volume })).filter((point): point is { index: number; volume: number } => typeof point.volume === "number" && Number.isFinite(point.volume) && point.volume >= 0);
  const hasVolume = volumePoints.length >= 2;
  const priceHeight = hasVolume ? 224 : 250;
  const volumeTop = priceHeight + 17;
  const volumeHeight = 56;
  const height = hasVolume ? volumeTop + volumeHeight + 16 : priceHeight;
  const width = 760;
  const xStep = width / sample.length;
  const y = (value: number) => 16 + ((maximum - value) / Math.max(0.000001, maximum - minimum)) * (priceHeight - 32);
  const maximumVolume = Math.max(1, ...volumePoints.map(point => point.volume));
  const movingAveragePoints = (key: "ma5" | "ma10") => sample.flatMap((_, index) => {
    const average = movingAverages[range.start + index]?.[key];
    const isVisible = playCursor === null || index <= playCursor;
    return average !== null && average !== undefined && isVisible ? [`${(index * xStep + xStep / 2).toFixed(2)},${y(average).toFixed(2)}`] : [];
  }).join(" ");

  const applyRange = (next: WindowRange, mode: "latest" | "events" | "custom" = "custom") => {
    setRange(visibleBounds(candles.length, next.start, next.end));
    setViewMode(mode);
    setRangeError("");
    setActiveHint(null);
  };
  const setPreset = (count: number | "all") => {
    const size = count === "all" ? candles.length : Math.min(candles.length, count);
    applyRange({ start: candles.length - size, end: candles.length }, "latest");
  };
  const changeZoom = (direction: "in" | "out") => {
    const currentSize = range.end - range.start;
    const nextSize = direction === "in" ? Math.max(20, Math.round(currentSize * .75)) : Math.min(candles.length, Math.ceil(currentSize * 1.35));
    const center = Math.floor((range.start + range.end) / 2);
    applyRange({ start: center - Math.floor(nextSize / 2), end: center + Math.ceil(nextSize / 2) }, "custom");
  };
  const pan = (direction: -1 | 1) => {
    const step = Math.max(1, Math.round((range.end - range.start) * .25));
    applyRange({ start: range.start + direction * step, end: range.end + direction * step }, "custom");
  };
  const applyDates = () => {
    const start = candles.findIndex(point => point.date >= draftStart);
    const endReversed = [...candles].reverse().findIndex(point => point.date <= draftEnd);
    const end = endReversed < 0 ? -1 : candles.length - endReversed;
    if (!draftStart || !draftEnd || start < 0 || end < 0 || start >= end - 1) {
      setRangeError("請選擇資料範圍內、至少包含兩個交易日的起訖日期。");
      return;
    }
    applyRange({ start, end }, "custom");
  };
  const persistBookmarks = (next: ChartBookmark[]) => {
    try {
      window.localStorage.setItem(bookmarkStorageKey, JSON.stringify(next));
      setBookmarks(next);
      return true;
    } catch {
      setRangeError("瀏覽器目前無法儲存圖表視角書籤。圖表仍可正常探索。");
      return false;
    }
  };
  const saveBookmark = () => {
    const name = bookmarkName.trim().slice(0, 32);
    if (!name) {
      setRangeError("請先輸入書籤名稱。");
      return;
    }
    const bookmark: ChartBookmark = { id: `${Date.now()}-${name}`, name, scope: resolvedBookmarkScope, startDate: candles[range.start]?.date ?? "", endDate: candles[Math.max(range.start, range.end - 1)]?.date ?? "", visibleCount: range.end - range.start, mode: viewMode, createdAt: new Date().toISOString() };
    const exists = bookmarks.some(item => item.name === name);
    const next = [bookmark, ...bookmarks.filter(item => item.name !== name)].slice(0, 12);
    if (persistBookmarks(next)) {
      setRangeError(exists ? `已覆寫「${name}」視角。` : `已儲存「${name}」視角。`);
      setBookmarkName("");
    }
  };
  const applyBookmark = (bookmark: ChartBookmark) => {
    const start = candles.findIndex(point => point.date >= bookmark.startDate);
    const end = start < 0 ? -1 : Math.min(candles.length, start + bookmark.visibleCount);
    if (start < 0 || end < 0 || start >= end - 1) {
      setRangeError(`無法將「${bookmark.name}」套用至目前資料集。`);
      return;
    }
    applyRange({ start, end }, bookmark.mode);
    setRangeError(`已套用「${bookmark.name}」視角。`);
  };
  const deleteBookmark = (bookmark: ChartBookmark) => {
    if (persistBookmarks(bookmarks.filter(item => item.id !== bookmark.id))) setRangeError(`已刪除「${bookmark.name}」視角。`);
  };
  const applyStrategyEventBookmark = (bookmark: StrategyEventBookmark) => {
    applyRange({ start: bookmark.start, end: bookmark.end }, "events");
    setActiveHint({ type: "marker", item: bookmark.marker, x: width * .5, y: 38 });
    setRangeError(`已跳至「${bookmark.name}」。`);
  };
  const saveStrategyEventBookmark = (eventBookmark: StrategyEventBookmark) => {
    const baseName = `${eventBookmark.name} 視角`.slice(0, 32);
    let name = baseName;
    let duplicateNumber = 2;
    while (bookmarks.some(item => item.name === name)) {
      const suffix = ` (${duplicateNumber})`;
      name = `${baseName.slice(0, Math.max(1, 32 - suffix.length))}${suffix}`;
      duplicateNumber += 1;
    }
    const bookmark: ChartBookmark = { id: `${Date.now()}-${name}`, name, scope: resolvedBookmarkScope, startDate: candles[eventBookmark.start]?.date ?? "", endDate: candles[Math.max(eventBookmark.start, eventBookmark.end - 1)]?.date ?? "", visibleCount: eventBookmark.visibleCount, mode: "events", createdAt: new Date().toISOString() };
    const next = [bookmark, ...bookmarks].slice(0, 12);
    if (persistBookmarks(next)) setRangeError(name === baseName ? `已將「${eventBookmark.name}」另存為個人視角。` : `同名書籤已保留；已另存為「${name}」。`);
  };
  const eventMetricSummary = (bookmark: StrategyEventBookmark) => {
    if (!bookmark.metrics) return "未完成持倉／無可計算指標";
    if (strategyEventSort === "pnl") return `交易結果 ${bookmark.metrics.pnl >= 0 ? "+" : ""}${formatNumber(bookmark.metrics.pnl)}`;
    if (strategyEventSort === "return") return `報酬率 ${bookmark.metrics.returnPct >= 0 ? "+" : ""}${formatNumber(bookmark.metrics.returnPct)}%`;
    if (strategyEventSort === "drawdown") return `最大回撤 ${formatNumber(bookmark.metrics.maxDrawdownPct)}%`;
    return `結果 ${bookmark.metrics.pnl >= 0 ? "+" : ""}${formatNumber(bookmark.metrics.pnl)} · 報酬 ${bookmark.metrics.returnPct >= 0 ? "+" : ""}${formatNumber(bookmark.metrics.returnPct)}% · 回撤 ${formatNumber(bookmark.metrics.maxDrawdownPct)}%`;
  };
  const focusEvents = () => {
    const candidateIndex = hiddenEventIndexes.at(-1) ?? markers.map(marker => candles.findIndex(point => point.date === marker.date)).filter(index => index >= 0).at(-1);
    if (candidateIndex === undefined) return;
    const size = Math.min(160, candles.length);
    const next = visibleBounds(candles.length, candidateIndex - Math.floor(size / 2), candidateIndex - Math.floor(size / 2) + size);
    const marker = markers.find(item => candles[candidateIndex]?.date === item.date);
    setRange(next);
    setViewMode("events");
    setRangeError("");
    if (marker) setActiveHint({ type: "marker", item: marker, x: width * .5, y: 38 });
  };
  const showMarker = (item: CandleMarker, x: number, markerY: number) => setActiveHint({ type: "marker", item, x, y: markerY });
  const showLine = (item: CandleReferenceLine) => setActiveHint({ type: "line", item, x: width - 24, y: y(item.price) });
  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.target instanceof SVGElement && event.target.closest("[role=button]")) return;
    if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
    setDragState({ pointerId: event.pointerId, x: event.clientX, range });
  };
  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const delta = Math.round((dragState.x - event.clientX) / Math.max(1, 560 / Math.max(1, dragState.range.end - dragState.range.start)));
    const next = visibleBounds(candles.length, dragState.range.start + delta, dragState.range.end + delta);
    setRange(next);
    setViewMode("custom");
    setActiveHint(null);
  };
  const releasePointer = (event: React.PointerEvent<SVGSVGElement>) => {
    if (dragState?.pointerId === event.pointerId && typeof event.currentTarget.hasPointerCapture === "function" && event.currentTarget.hasPointerCapture(event.pointerId) && typeof event.currentTarget.releasePointerCapture === "function") event.currentTarget.releasePointerCapture(event.pointerId);
    setDragState(null);
  };
  const handleWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    changeZoom(event.deltaY < 0 ? "in" : "out");
  };
  const handleDoubleClick = () => applyRange(defaultRange, "latest");
  const touchDistance = (first: React.Touch, second: React.Touch) => Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
  const handleTouchStart = (event: React.TouchEvent<SVGSVGElement>) => {
    if (event.target instanceof SVGElement && event.target.closest("[role=button]")) return;
    if (event.touches.length >= 2) {
      event.preventDefault();
      setTouchState({ kind: "pinch", distance: touchDistance(event.touches[0], event.touches[1]), range });
      return;
    }
    if (event.touches.length === 1) {
      setTouchState({ kind: "pan", x: event.touches[0].clientX, range });
    }
  };
  const handleTouchMove = (event: React.TouchEvent<SVGSVGElement>) => {
    if (!touchState) return;
    event.preventDefault();
    if (touchState.kind === "pinch" && event.touches.length >= 2) {
      const scale = touchDistance(event.touches[0], event.touches[1]) / Math.max(1, touchState.distance);
      const currentSize = touchState.range.end - touchState.range.start;
      const nextSize = Math.max(20, Math.min(candles.length, Math.round(currentSize / Math.max(.25, Math.min(4, scale)))));
      const center = Math.floor((touchState.range.start + touchState.range.end) / 2);
      setRange(visibleBounds(candles.length, center - Math.floor(nextSize / 2), center + Math.ceil(nextSize / 2)));
      setViewMode("custom");
      setActiveHint(null);
      return;
    }
    if (touchState.kind === "pan" && event.touches.length === 1) {
      const delta = Math.round((touchState.x - event.touches[0].clientX) / Math.max(1, 560 / Math.max(1, touchState.range.end - touchState.range.start)));
      setRange(visibleBounds(candles.length, touchState.range.start + delta, touchState.range.end + delta));
      setViewMode("custom");
      setActiveHint(null);
    }
  };
  const releaseTouch = () => setTouchState(null);
  const startPlayback = () => {
    if (reducedMotion) return;
    setPlayCursor(0);
    setIsPlaying(true);
  };
  const togglePlayback = () => {
    if (reducedMotion) return;
    if (playCursor === null || playCursor >= sample.length - 1) return startPlayback();
    setIsPlaying(value => !value);
  };
  const stepPlayback = (direction: -1 | 1) => {
    setIsPlaying(false);
    setPlayCursor(current => Math.max(0, Math.min(sample.length - 1, (current ?? (direction > 0 ? -1 : sample.length)) + direction)));
  };
  const handlePanelKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.key === " ") { event.preventDefault(); togglePlayback(); }
    else if (event.key === "ArrowRight") { event.preventDefault(); stepPlayback(1); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); stepPlayback(-1); }
    else if (event.key === "+" || event.key === "=") { event.preventDefault(); changeZoom("in"); }
    else if (event.key === "-") { event.preventDefault(); changeZoom("out"); }
    else if (event.key.toLowerCase() === "f" && fullscreen) { event.preventDefault(); setIsFullscreen(true); }
  };

  const panel = <section className={`kline-frame ${reducedMotion ? "reduced-motion" : ""} ${dragState || touchState ? "is-panning" : ""} ${isFocusMode ? "is-focus-mode" : ""} ${isPlaying ? "is-playing" : ""}`} aria-label="日線 K 棒、交易事件與風險價格線" tabIndex={0} onKeyDown={handlePanelKeyDown}>
    <div className="kline-toolbar"><div className="kline-instruction"><strong>K 棒閱讀區</strong><span>空白鍵播放／暫停，左右鍵逐根，＋／−縮放，F 開啟獨立分析視窗。</span></div><div className="kline-toolbar-actions"><button type="button" className="kline-replay" onClick={togglePlayback} disabled={reducedMotion} aria-label="播放或暫停 K 棒演繹">{isPlaying ? "暫停 K 棒" : "播放 K 棒"}</button><button type="button" className="kline-step" onClick={() => stepPlayback(-1)} aria-label="上一根 K 棒">← 逐根</button><button type="button" className="kline-step" onClick={() => stepPlayback(1)} aria-label="下一根 K 棒">逐根 →</button><label className="kline-speed">速度<select aria-label="K 棒播放速度" value={playbackSpeed} onChange={event => setPlaybackSpeed(event.target.value as PlaybackSpeed)}><option value="slow">慢</option><option value="normal">一般</option><option value="fast">快</option></select></label>{fullscreen && <button type="button" className="kline-focus-mode" onClick={() => setIsFullscreen(true)}>獨立開啟</button>}<button type="button" className="kline-focus-mode" onClick={() => setIsFocusMode(value => !value)} aria-pressed={isFocusMode}>{isFocusMode ? "結束專注閱讀" : "放大 K 棒"}</button>{markers.length > 0 && <button type="button" className="kline-event-focus" onClick={focusEvents}>交易事件焦點</button>}</div></div>
    <p className="kline-animation-note" aria-live="polite">{reducedMotion ? "已依裝置偏好停用動畫；仍可使用逐根、縮放、拖曳與事件提示。" : isPlaying ? `正以${playbackSpeed === "slow" ? "慢速" : playbackSpeed === "fast" ? "快速" : "一般速度"}依序演繹第 ${(playCursor ?? 0) + 1}／${sample.length} 根 K 棒。` : playCursor === null ? "按播放、逐根按鈕或先聚焦圖表後使用快捷鍵，即可觀察每根 K 棒變化。" : `停在第 ${playCursor + 1}／${sample.length} 根 K 棒；可逐根檢視或繼續播放。`}</p>
    <div className="kline-navigator" aria-label="K 棒時間導航">
      <div className="kline-presets" aria-label="快捷範圍"><button type="button" onClick={() => setPreset(22)}>1M</button><button type="button" onClick={() => setPreset(66)}>3M</button><button type="button" onClick={() => setPreset(252)}>1Y</button><button type="button" onClick={() => setPreset("all")}>全期間</button></div>
      <div className="kline-pan-zoom"><button type="button" onClick={() => pan(-1)} aria-label="向較早日期平移">←</button><button type="button" onClick={() => changeZoom("out")} aria-label="縮小 K 棒時間範圍">−</button><button type="button" onClick={() => changeZoom("in")} aria-label="放大 K 棒時間範圍">＋</button><button type="button" onClick={() => pan(1)} aria-label="向較晚日期平移">→</button></div>
      <div className="kline-date-range"><label>起<input aria-label="K 棒起始日期" type="date" min={candles[0].date} max={candles.at(-1)?.date} value={draftStart} onChange={event => setDraftStart(event.target.value)} /></label><span>至</span><label>迄<input aria-label="K 棒結束日期" type="date" min={candles[0].date} max={candles.at(-1)?.date} value={draftEnd} onChange={event => setDraftEnd(event.target.value)} /></label><button type="button" onClick={applyDates}>套用</button></div>
    </div>
    <div className="kline-bookmarks" aria-label="圖表視角書籤">
      <div className="kline-bookmark-create"><label>視角書籤<input aria-label="視角書籤名稱" value={bookmarkName} maxLength={32} placeholder="例如：財報後整理" onChange={event => setBookmarkName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); saveBookmark(); } }} /></label><button type="button" onClick={saveBookmark}>儲存視角</button></div>
      {bookmarks.length ? <div className="kline-bookmark-list">{bookmarks.map(bookmark => <div key={bookmark.id}><button type="button" className="kline-bookmark-apply" onClick={() => applyBookmark(bookmark)} aria-label={`套用視角 ${bookmark.name}`}><strong>{bookmark.name}</strong><small>{bookmark.startDate} 至 {bookmark.endDate} · {bookmark.visibleCount} 根</small></button><button type="button" className="kline-bookmark-delete" onClick={() => deleteBookmark(bookmark)} aria-label={`刪除視角 ${bookmark.name}`}>刪除</button></div>)}</div> : <p className="kline-bookmark-empty">尚未儲存視角；書籤只保留此資料集的畫面偏好。</p>}
    </div>
    <div className="kline-event-bookmarks" aria-label="策略事件自動書籤"><div><strong>策略事件書籤</strong><small>由目前回測交易產生，只在相同資料集顯示。</small></div>{strategyEventBookmarks.length ? <><label className="kline-event-sort">排序<select aria-label="策略事件書籤排序" value={strategyEventSort} onChange={event => setStrategyEventSort(event.target.value as StrategyEventSort)}><option value="time">時間順序</option><option value="pnl">交易結果</option><option value="return">報酬率</option><option value="drawdown">最大回撤</option></select></label><div className="kline-event-bookmark-list">{strategyEventBookmarks.map(bookmark => <div key={bookmark.id}><button type="button" className="kline-event-bookmark-apply" onClick={() => applyStrategyEventBookmark(bookmark)} aria-label={`跳轉至 ${bookmark.name}`}><strong>{bookmark.name}</strong><small>{eventMetricSummary(bookmark)} · 訊號 {bookmark.marker.signalDate ?? "—"} · 成交價 {bookmark.marker.price !== null && bookmark.marker.price !== undefined ? formatNumber(bookmark.marker.price) : "—"}</small></button><button type="button" className="kline-event-bookmark-save" onClick={() => saveStrategyEventBookmark(bookmark)} aria-label={`將 ${bookmark.name} 另存為個人視角`}>另存</button></div>)}</div></> : <p className="kline-bookmark-empty">此資料集尚無可建立的策略事件書籤。</p>}</div>
    <div className="kline-window-status" role="status">{sample[0].date} 至 {sample.at(-1)?.date} · {sample.length} 根日線{viewMode === "events" ? " · 交易事件焦點" : ""}</div>
    {rangeError && <p className="kline-range-error" role="alert">{rangeError}</p>}
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="日線 K 棒圖" style={{ touchAction: "none" }} onWheel={handleWheel} onDoubleClick={handleDoubleClick} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={releasePointer} onPointerCancel={releasePointer} onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={releaseTouch} onTouchCancel={releaseTouch} onMouseLeave={() => { setActiveHint(null); setDragState(null); }}>
      <path className="kline-grid" d={`M0,${priceHeight * .25}H${width} M0,${priceHeight * .5}H${width} M0,${priceHeight * .75}H${width}`} />
      {hasVolume && <g className="kline-volume-layer" aria-label="成交量柱狀圖">{volumePoints.map(point => { const candle = sample[point.index]; const volumeBarHeight = Math.max(1, point.volume / maximumVolume * volumeHeight); const x = point.index * xStep + xStep * .16; return <rect key={`volume-${candle?.date ?? point.index}`} x={x} y={volumeTop + volumeHeight - volumeBarHeight} width={Math.max(1.5, xStep * .68)} height={volumeBarHeight} className={candle && candle.close >= candle.open! ? "volume-up" : "volume-down"} />; })}<line x1={0} x2={width} y1={volumeTop + volumeHeight} y2={volumeTop + volumeHeight} className="kline-volume-baseline" /><text x={7} y={volumeTop + 10} className="kline-volume-label">成交量</text><text x={width - 7} y={volumeTop + 10} textAnchor="end" className="kline-volume-label">最大 {formatNumber(maximumVolume)}</text></g>}
      {movingAveragePoints("ma10") && <polyline points={movingAveragePoints("ma10")} className="kline-ma-line ma10" aria-label="10MA 移動平均線" />}
      {movingAveragePoints("ma5") && <polyline points={movingAveragePoints("ma5")} className="kline-ma-line ma5" aria-label="5MA 移動平均線" />}
      {allReferenceLines.filter(line => Number.isFinite(line.price) && line.price > 0).map(line => <g key={line.id} role="button" tabIndex={0} aria-label={`${line.label}，價格 ${formatNumber(line.price)}`} onMouseEnter={() => showLine(line)} onFocus={() => showLine(line)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showLine(line); } }}><line x1={0} x2={width} y1={y(line.price)} y2={y(line.price)} className={`kline-reference-line ${line.kind}`} style={{ stroke: referenceColor[line.kind] }} /><rect x={width - 106} y={y(line.price) - 11} width={100} height={19} rx={4} className="kline-reference-label-bg" /><text x={width - 11} y={y(line.price) + 2} textAnchor="end" className="kline-reference-label" fill={referenceColor[line.kind]}>{line.label} {formatNumber(line.price)}</text></g>)}
      {sample.map((point, index) => {
        const up = point.close >= point.open!;
        const x = index * xStep + xStep / 2;
        const bodyTop = y(Math.max(point.open!, point.close));
        const bodyBottom = y(Math.min(point.open!, point.close));
        const dayMarkers = markerByDate[point.date] ?? [];
        const isCandleVisible = playCursor === null || index <= playCursor;
        return <g key={point.date} className="kline-candle" style={isCandleVisible ? undefined : { opacity: 0, pointerEvents: "none" }} aria-hidden={!isCandleVisible}><line x1={x} x2={x} y1={y(point.high!)} y2={y(point.low!)} className={up ? "candle-up" : "candle-down"} /><rect x={x - Math.max(1.1, xStep * .3)} y={bodyTop} width={Math.max(2.2, xStep * .6)} height={Math.max(1.3, bodyBottom - bodyTop)} className={up ? "candle-up" : "candle-down"} />{dayMarkers.map((marker, markerIndex) => { const markerY = marker.kind === "exit" ? y(point.low!) + 8 + markerIndex * 9 : y(point.high!) - 8 - markerIndex * 9; const contributionKind = marker.kind === "contribution" ? marker.label === "首筆投入" ? "initial" : marker.label === "定期投入" ? "dca" : "event" : null; const markerFill = contributionKind === "initial" ? "#176d56" : contributionKind === "dca" ? "#6973aa" : contributionKind === "event" ? "#c27b2d" : markerColor[marker.kind]; const markerSymbol = contributionKind === "initial" ? "$" : contributionKind === "dca" ? "=" : contributionKind === "event" ? "!" : markerIcon[marker.kind]; return <g key={marker.id} role="button" tabIndex={isCandleVisible ? 0 : -1} aria-label={`${marker.date}，${marker.label}`} onMouseEnter={() => showMarker(marker, x, markerY)} onFocus={() => showMarker(marker, x, markerY)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showMarker(marker, x, markerY); } }} className={`kline-event-marker ${marker.kind} ${contributionKind ?? ""}`}><circle cx={x} cy={markerY} r={Math.max(4.4, xStep * .34)} fill={markerFill} stroke="#fffdfa" strokeWidth="1.7" /><text x={x} y={markerY + 2.6} textAnchor="middle" className="kline-event-icon">{markerSymbol}</text></g>; })}</g>;
      })}
    </svg>
    {activeHint && <div role="tooltip" className="kline-tooltip" style={{ left: `${Math.min(88, Math.max(8, activeHint.x / width * 100))}%`, top: `${Math.min(77, Math.max(8, activeHint.y / height * 100))}%` }}>{activeHint.type === "marker" ? <><p className="kline-tooltip-title"><i style={{ background: markerColor[activeHint.item.kind] }} />{activeHint.item.label}</p><dl><div><dt>成交日</dt><dd>{activeHint.item.executionDate ?? activeHint.item.date}</dd></div>{activeHint.item.signalDate && <div><dt>訊號日</dt><dd>{activeHint.item.signalDate}</dd></div>}{activeHint.item.price !== null && activeHint.item.price !== undefined && <div><dt>成交價</dt><dd>{formatNumber(activeHint.item.price)}</dd></div>}{activeHint.item.quantity !== null && activeHint.item.quantity !== undefined && <div><dt>股數</dt><dd>{formatNumber(activeHint.item.quantity)}</dd></div>}{activeHint.item.amount !== null && activeHint.item.amount !== undefined && <div><dt>金額</dt><dd>{formatNumber(activeHint.item.amount)}</dd></div>}</dl>{activeHint.item.detail && <p className="kline-tooltip-detail">{activeHint.item.detail}</p>}</> : <><p className="kline-tooltip-title"><i style={{ background: referenceColor[activeHint.item.kind] }} />{activeHint.item.label}</p><dl><div><dt>參考價格</dt><dd>{formatNumber(activeHint.item.price)}</dd></div></dl><p className="kline-tooltip-detail">{activeHint.item.detail}</p></>}</div>}
    <div className="kline-caption"><span>{sample[0].date}</span><strong>日線 OHLC · 5MA／10MA · {viewMode === "events" ? "交易事件焦點" : "可探索範圍"}</strong><span>{sample.at(-1)?.date}</span></div>
    <div className="kline-indicator-legend" aria-label="K 棒圖表指標"><span><i className="ma5" />5MA</span><span><i className="ma10" />10MA</span><span><i className="volume" />成交量</span>{!hasVolume && <small>此資料來源未提供可用成交量，圖表不以估算值補繪。</small>}</div>
    {(interactiveMarkers.length > 0 || allReferenceLines.length > 0) && <div className="kline-marker-legend">{allReferenceLines.map(line => <button type="button" key={line.id} onMouseEnter={() => showLine(line)} onFocus={() => showLine(line)} aria-label={`顯示${line.label}提示`}><i style={{ background: referenceColor[line.kind] }} />{line.label} {formatNumber(line.price)}</button>)}{interactiveMarkers.slice(-5).map(marker => <span key={marker.id}><i style={{ background: markerColor[marker.kind] }} />{marker.date} · {marker.label}</span>)}</div>}
  </section>;
  if (!fullscreen) return panel;
  return <Dialog open={isFullscreen} onOpenChange={setIsFullscreen}>{panel}<DialogContent className="kline-analysis-dialog"><DialogHeader><DialogTitle>{analysisTitle}</DialogTitle><DialogDescription>獨立視窗保留同一份日線 OHLC、成交量、5MA／10MA 與事件資料；僅改變閱讀空間與互動方式。</DialogDescription></DialogHeader><CandlestickPanel points={points} markers={markers} referenceLines={referenceLines} bookmarkScope={bookmarkScope ? `${bookmarkScope}:fullscreen` : undefined} fullscreen={false} analysisTitle={analysisTitle} /></DialogContent></Dialog>;
}
