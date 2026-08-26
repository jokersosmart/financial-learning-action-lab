import React, { useEffect, useMemo, useState } from "react";

type CandlePoint = { date: string; open?: number; high?: number; low?: number; close: number };
export type CandleMarkerKind = "contribution" | "entry" | "add_on" | "exit" | "signal" | "corporate_action";
export type CandleMarker = { id?: string; date: string; label: string; kind: CandleMarkerKind; signalDate?: string | null; executionDate?: string | null; price?: number | null; quantity?: number | null; amount?: number | null; detail?: string };
export type CandleReferenceLine = { id: string; label: string; price: number; kind: "stop_loss" | "take_profit" | "trailing_stop"; detail: string };

const markerColor: Record<CandleMarkerKind, string> = { contribution: "#8f704b", entry: "#177a5e", add_on: "#b1781a", exit: "#a1433e", signal: "#7456a6", corporate_action: "#516ca7" };
const markerIcon: Record<CandleMarkerKind, string> = { contribution: "＋", entry: "B", add_on: "＋", exit: "S", signal: "◇", corporate_action: "◆" };
const referenceColor: Record<CandleReferenceLine["kind"], string> = { stop_loss: "#b84a47", take_profit: "#188267", trailing_stop: "#9d6e18" };
const formatNumber = (value: number) => new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 }).format(value);

type ActiveHint = { type: "marker"; item: CandleMarker; x: number; y: number } | { type: "line"; item: CandleReferenceLine; x: number; y: number };

export function CandlestickPanel({ points, markers = [], referenceLines = [] }: { points: CandlePoint[]; markers?: CandleMarker[]; referenceLines?: CandleReferenceLine[] }) {
  const [activeHint, setActiveHint] = useState<ActiveHint | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [viewMode, setViewMode] = useState<"latest" | "events">("latest");
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update(); query.addEventListener("change", update); return () => query.removeEventListener("change", update);
  }, []);

  const candles = points.filter(point => [point.open, point.high, point.low, point.close].every(value => typeof value === "number" && Number.isFinite(value)));
  if (candles.length < 2) return <div className="kline-unavailable">此資料來源未回傳完整 OHLC，系統不會以收盤價猜補 K 棒。</div>;
  const latestStart = Math.max(0, candles.length - 160);
  const hiddenEventIndexes = markers.map(marker => candles.findIndex(point => point.date === marker.date)).filter(index => index >= 0 && index < latestStart);
  const focusedEventIndex = hiddenEventIndexes.at(-1) ?? candles.findIndex(point => point.date === markers.at(-1)?.date);
  const eventStart = focusedEventIndex >= 0 ? Math.max(0, Math.min(candles.length - 160, focusedEventIndex - 80)) : latestStart;
  const sample = candles.slice(viewMode === "events" ? eventStart : latestStart, (viewMode === "events" ? eventStart : latestStart) + 160);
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
  const width = 760; const height = 250; const xStep = width / sample.length;
  const y = (value: number) => 16 + ((maximum - value) / Math.max(0.000001, maximum - minimum)) * (height - 32);
  const showMarker = (item: CandleMarker, x: number, markerY: number) => setActiveHint({ type: "marker", item, x, y: markerY });
  const showLine = (item: CandleReferenceLine) => setActiveHint({ type: "line", item, x: width - 24, y: y(item.price) });
  const focusEvents = () => {
    setViewMode("events");
    const focusDate = candles[focusedEventIndex]?.date;
    const marker = focusDate ? markers.find(item => item.date === focusDate) : undefined;
    if (marker) setActiveHint({ type: "marker", item: marker, x: width * .5, y: 38 });
  };

  return <section className={`kline-frame ${reducedMotion ? "reduced-motion" : ""}`} aria-label="日線 K 棒、交易事件與風險價格線">
    <div className="kline-toolbar"><div className="kline-instruction">懸停或以 Tab 聚焦事件，即可檢視訊號、成交與資金細節。</div>{hiddenEventIndexes.length > 0 && <div className="kline-window-toggle" aria-label="K 棒時間範圍"><button type="button" className={viewMode === "latest" ? "active" : ""} onClick={() => { setViewMode("latest"); setActiveHint(null); }}>最近日線</button><button type="button" className={viewMode === "events" ? "active" : ""} onClick={focusEvents}>交易事件</button></div>}</div>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="日線 K 棒圖" onMouseLeave={() => setActiveHint(null)}>
      <path className="kline-grid" d={`M0,${height * .25}H${width} M0,${height * .5}H${width} M0,${height * .75}H${width}`} />
      {allReferenceLines.filter(line => Number.isFinite(line.price) && line.price > 0).map(line => <g key={line.id} role="button" tabIndex={0} aria-label={`${line.label}，價格 ${formatNumber(line.price)}`} onMouseEnter={() => showLine(line)} onFocus={() => showLine(line)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showLine(line); } }}><line x1={0} x2={width} y1={y(line.price)} y2={y(line.price)} className={`kline-reference-line ${line.kind}`} style={{ stroke: referenceColor[line.kind] }} /><rect x={width - 106} y={y(line.price) - 11} width={100} height={19} rx={4} className="kline-reference-label-bg" /><text x={width - 11} y={y(line.price) + 2} textAnchor="end" className="kline-reference-label" fill={referenceColor[line.kind]}>{line.label} {formatNumber(line.price)}</text></g>)}
      {sample.map((point, index) => {
        const up = point.close >= point.open!; const x = index * xStep + xStep / 2;
        const bodyTop = y(Math.max(point.open!, point.close)); const bodyBottom = y(Math.min(point.open!, point.close)); const dayMarkers = markerByDate[point.date] ?? [];
        return <g key={point.date}><line x1={x} x2={x} y1={y(point.high!)} y2={y(point.low!)} className={up ? "candle-up" : "candle-down"} /><rect x={x - Math.max(1.1, xStep * .3)} y={bodyTop} width={Math.max(2.2, xStep * .6)} height={Math.max(1.3, bodyBottom - bodyTop)} className={up ? "candle-up" : "candle-down"} />
          {dayMarkers.map((marker, markerIndex) => { const markerY = marker.kind === "exit" ? y(point.low!) + 8 + markerIndex * 9 : y(point.high!) - 8 - markerIndex * 9; return <g key={marker.id} role="button" tabIndex={0} aria-label={`${marker.date}，${marker.label}`} onMouseEnter={() => showMarker(marker, x, markerY)} onFocus={() => showMarker(marker, x, markerY)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); showMarker(marker, x, markerY); } }} className={`kline-event-marker ${marker.kind}`}><circle cx={x} cy={markerY} r={Math.max(4.4, xStep * .34)} fill={markerColor[marker.kind]} stroke="#fffdfa" strokeWidth="1.7" /><text x={x} y={markerY + 2.6} textAnchor="middle" className="kline-event-icon">{markerIcon[marker.kind]}</text></g>; })}</g>;
      })}
    </svg>
    {activeHint && <div role="tooltip" className="kline-tooltip" style={{ left: `${Math.min(88, Math.max(8, activeHint.x / width * 100))}%`, top: `${Math.min(77, Math.max(8, activeHint.y / height * 100))}%` }}>
      {activeHint.type === "marker" ? <><p className="kline-tooltip-title"><i style={{ background: markerColor[activeHint.item.kind] }} />{activeHint.item.label}</p><dl><div><dt>成交日</dt><dd>{activeHint.item.executionDate ?? activeHint.item.date}</dd></div>{activeHint.item.signalDate && <div><dt>訊號日</dt><dd>{activeHint.item.signalDate}</dd></div>}{activeHint.item.price !== null && activeHint.item.price !== undefined && <div><dt>成交價</dt><dd>{formatNumber(activeHint.item.price)}</dd></div>}{activeHint.item.quantity !== null && activeHint.item.quantity !== undefined && <div><dt>股數</dt><dd>{formatNumber(activeHint.item.quantity)}</dd></div>}{activeHint.item.amount !== null && activeHint.item.amount !== undefined && <div><dt>金額</dt><dd>{formatNumber(activeHint.item.amount)}</dd></div>}</dl>{activeHint.item.detail && <p className="kline-tooltip-detail">{activeHint.item.detail}</p>}</> : <><p className="kline-tooltip-title"><i style={{ background: referenceColor[activeHint.item.kind] }} />{activeHint.item.label}</p><dl><div><dt>參考價格</dt><dd>{formatNumber(activeHint.item.price)}</dd></div></dl><p className="kline-tooltip-detail">{activeHint.item.detail}</p></>}
    </div>}
    <div className="kline-caption"><span>{sample[0].date}</span><strong>{viewMode === "events" ? "日線 OHLC · 交易事件焦點" : `日線 OHLC · 最近 ${sample.length} 根`}</strong><span>{sample.at(-1)?.date}</span></div>
    {(interactiveMarkers.length > 0 || allReferenceLines.length > 0) && <div className="kline-marker-legend">{allReferenceLines.map(line => <button type="button" key={line.id} onMouseEnter={() => showLine(line)} onFocus={() => showLine(line)} aria-label={`顯示${line.label}提示`}><i style={{ background: referenceColor[line.kind] }} />{line.label} {formatNumber(line.price)}</button>)}{interactiveMarkers.slice(-5).map(marker => <span key={marker.id}><i style={{ background: markerColor[marker.kind] }} />{marker.date} · {marker.label}</span>)}</div>}
  </section>;
}
