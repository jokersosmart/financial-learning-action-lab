import React from "react";

type CandlePoint = { date: string; open?: number; high?: number; low?: number; close: number };
type CandleMarker = { date: string; label: string; kind: "contribution" | "entry" | "add_on" | "exit" | "signal" | "corporate_action" };

const markerColor: Record<CandleMarker["kind"], string> = {
  contribution: "#8f704b",
  entry: "#177a5e",
  add_on: "#b1781a",
  exit: "#a1433e",
  signal: "#7456a6",
  corporate_action: "#516ca7",
};

export function CandlestickPanel({ points, markers = [] }: { points: CandlePoint[]; markers?: CandleMarker[] }) {
  const candles = points.filter(point => [point.open, point.high, point.low, point.close].every(value => typeof value === "number" && Number.isFinite(value)));
  if (candles.length < 2) return <div className="kline-unavailable">此資料來源未回傳完整 OHLC，系統不會以收盤價猜補 K 棒。</div>;
  const sample = candles.slice(Math.max(0, candles.length - 160));
  const markerByDate = new Map(markers.filter(marker => sample.some(point => point.date === marker.date)).map(marker => [marker.date, marker]));
  const minimum = Math.min(...sample.map(point => point.low!));
  const maximum = Math.max(...sample.map(point => point.high!));
  const width = 760;
  const height = 250;
  const xStep = width / sample.length;
  const y = (value: number) => 16 + ((maximum - value) / Math.max(0.000001, maximum - minimum)) * (height - 32);
  return <div className="kline-frame" role="img" aria-label="日線 K 棒圖，含投入或策略交易標記；綠色為上漲、紅色為下跌"><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"><path className="kline-grid" d={`M0,${height * .25}H${width} M0,${height * .5}H${width} M0,${height * .75}H${width}`} />{sample.map((point, index) => { const up = point.close >= point.open!; const x = index * xStep + xStep / 2; const bodyTop = y(Math.max(point.open!, point.close)); const bodyBottom = y(Math.min(point.open!, point.close)); const marker = markerByDate.get(point.date); return <g key={point.date}><line x1={x} x2={x} y1={y(point.high!)} y2={y(point.low!)} className={up ? "candle-up" : "candle-down"} /><rect x={x - Math.max(1.1, xStep * .3)} y={bodyTop} width={Math.max(2.2, xStep * .6)} height={Math.max(1.3, bodyBottom - bodyTop)} className={up ? "candle-up" : "candle-down"} />{marker && <g><title>{`${marker.date} · ${marker.label}`}</title><circle cx={x} cy={y(point.high!) - 8} r={Math.max(2.4, xStep * .22)} fill={markerColor[marker.kind]} stroke="#fffdfa" strokeWidth="1.5" /></g>}</g>; })}</svg><div className="kline-caption"><span>{sample[0].date}</span><strong>日線 OHLC · 最近 {sample.length} 根</strong><span>{sample.at(-1)?.date}</span></div>{markerByDate.size > 0 && <div className="kline-marker-legend">{Array.from(markerByDate.values()).slice(-5).map(marker => <span key={`${marker.date}-${marker.label}`}><i style={{ background: markerColor[marker.kind] }} />{marker.date} · {marker.label}</span>)}</div>}</div>;
}
