import React, { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, ArrowUpRight, BarChart3, Pause, Play, ShieldAlert, Sparkles, TimerReset } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { CandlestickPanel } from "@/components/CandlestickPanel";
import { trpc } from "@/lib/trpc";

type ReturnBasis = "price" | "total_return";

type StrategyForm = {
  universeText: string;
  startDate: string;
  initialAmount: number;
  investmentCurrency: string;
  returnBasis: ReturnBasis;
  benchmarkTicker: string;
  momentumLookback: number;
  shortMaWindow: number;
  longMaWindow: number;
  rebalanceFrequency: "monthly" | "quarterly";
  exitRule: "short_ma" | "rebalance_only";
  transactionCostBps: number;
};

const initialForm: StrategyForm = {
  universeText: "AAPL, MSFT, NVDA, AMZN, META",
  startDate: "2018-01-02",
  initialAmount: 10_000,
  investmentCurrency: "USD",
  returnBasis: "price",
  benchmarkTicker: "^GSPC",
  momentumLookback: 60,
  shortMaWindow: 20,
  longMaWindow: 60,
  rebalanceFrequency: "monthly",
  exitRule: "short_ma",
  transactionCostBps: 10,
};

function asInput(form: StrategyForm) {
  return {
    universeTickers: Array.from(new Set(form.universeText.split(",").map(value => value.trim().toUpperCase()).filter(Boolean))).slice(0, 5),
    startDate: form.startDate,
    initialAmount: form.initialAmount,
    investmentCurrency: form.investmentCurrency,
    returnBasis: form.returnBasis,
    benchmarkTicker: form.benchmarkTicker.trim().toUpperCase(),
    momentumLookback: form.momentumLookback,
    shortMaWindow: form.shortMaWindow,
    longMaWindow: form.longMaWindow,
    rebalanceFrequency: form.rebalanceFrequency,
    exitRule: form.exitRule,
    transactionCostBps: form.transactionCostBps,
  };
}

function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat("zh-TW", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

function formatPercent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "N/A";
  return new Intl.NumberFormat("zh-TW", { style: "percent", maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value);
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("zh-TW", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export default function StrategyWorkbench() {
  const [form, setForm] = useState<StrategyForm>(() => {
    const params = new URLSearchParams(window.location.search);
    return { ...initialForm, universeText: params.get("tickers")?.toUpperCase() || initialForm.universeText, investmentCurrency: params.get("currency")?.toUpperCase() || initialForm.investmentCurrency };
  });
  const [submitted, setSubmitted] = useState<StrategyForm | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [chartMode, setChartMode] = useState<"value" | "candles">("value");
  const [klineTicker, setKlineTicker] = useState("");
  const activeInput = asInput(submitted ?? initialForm);
  const preview = trpc.strategy.preview.useQuery(activeInput, { enabled: submitted !== null, retry: false, staleTime: 0 });
  const data = preview.data;
  const maxPlayhead = Math.max(0, (data?.strategy.points.length ?? 1) - 1);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mediaQuery.matches);
    update();
    mediaQuery.addEventListener("change", update);
    return () => mediaQuery.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!data) return;
    setPlayhead(reducedMotion ? maxPlayhead : 0);
    setIsPlaying(!reducedMotion);
    setKlineTicker(data.strategy.points.find(point => point.holdingTicker)?.holdingTicker ?? data.universe[0]?.ticker ?? "");
  }, [data, maxPlayhead, reducedMotion]);

  useEffect(() => {
    if (!isPlaying || reducedMotion || maxPlayhead === 0) return;
    const timer = window.setInterval(() => {
      setPlayhead(current => {
        if (current >= maxPlayhead) {
          setIsPlaying(false);
          return maxPlayhead;
        }
        return Math.min(maxPlayhead, current + Math.max(1, Math.ceil(maxPlayhead / 170)));
      });
    }, 65);
    return () => window.clearInterval(timer);
  }, [isPlaying, reducedMotion, maxPlayhead]);

  const visiblePoints = useMemo(() => data?.strategy.points.slice(0, playhead + 1) ?? [], [data, playhead]);
  const activePoint = visiblePoints.at(-1) ?? data?.strategy.points[0];
  const klineMarkers = useMemo(() => {
    if (!data || !klineTicker) return [];
    const signalMarkers = data.strategy.signals.filter(signal => signal.ticker === klineTicker).map(signal => ({ date: signal.date, label: `選股訊號 #${signal.rank ?? "—"}`, kind: "signal" as const }));
    const tradeMarkers = data.strategy.trades.filter(trade => trade.ticker === klineTicker).map(trade => ({ date: trade.executionDate, label: trade.side === "BUY" ? "策略買進" : "策略賣出", kind: trade.side === "BUY" ? "entry" as const : "exit" as const }));
    return [...signalMarkers, ...tradeMarkers];
  }, [data, klineTicker]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const tickers = asInput(form).universeTickers;
    if (tickers.length === 0 || tickers.length > 5 || form.shortMaWindow >= form.longMaWindow) return;
    setSubmitted({ ...form, universeText: tickers.join(", "), benchmarkTicker: form.benchmarkTicker.trim().toUpperCase() });
  };

  return (
    <main className="app-shell strategy-shell">
      <header className="strategy-topbar">
        <div>
          <p className="eyebrow"><Sparkles size={15} /> Historical Investment Visualizer</p>
          <h1>把選股邏輯，<br />放進時間裡檢查。</h1>
        </div>
        <div className="strategy-topbar-actions">
          <p><ShieldAlert size={17} />所有結果都是<strong>歷史策略回測</strong>；不是預測或買賣建議。</p>
          <Link href="/" className="back-link"><ArrowLeft size={15} />單一情境模擬</Link>
        </div>
      </header>

      <section className="strategy-layout">
        <aside className="strategy-panel" aria-label="策略設定">
          <p className="section-kicker">01 / 規則</p>
          <h2>先寫下規則，<br />再看它走過什麼。</h2>
          <p className="strategy-intro">預設以「趨、避、吉、凶」轉成月度輪動：60 日動能排序、股價站上 20／60 日均線才持有；你可調整再平衡與出場紀律。</p>
          <form onSubmit={submit} className="scenario-form strategy-form">
            <label><span>股票池（最多 5 檔）</span><input value={form.universeText} onChange={event => setForm({ ...form, universeText: event.target.value })} placeholder="例如 AAPL, MSFT, NVDA" required /><small>目前以自訂現存代號回測，可能有存活者偏誤。</small></label>
            <div className="form-grid"><label><span>回測開始日</span><input type="date" value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} required /></label><label><span>初始本金</span><input type="number" min="1" value={form.initialAmount} onChange={event => setForm({ ...form, initialAmount: Number(event.target.value) })} required /></label></div>
            <fieldset className="basis-fieldset"><legend>回測基準</legend><label className="radio-line"><input type="radio" checked={form.returnBasis === "price"} onChange={() => setForm({ ...form, returnBasis: "price" })} /><span><strong>價格報酬</strong><small>不將股利再投資。</small></span></label><label className="radio-line"><input type="radio" checked={form.returnBasis === "total_return"} onChange={() => setForm({ ...form, returnBasis: "total_return" })} /><span><strong>總報酬代理</strong><small>adjusted close 作為股利再投資代理。</small></span></label></fieldset>
            <details className="advanced-options" open><summary>策略參數與成本</summary><div className="form-grid"><label><span>動能天數</span><input type="number" min="20" max="252" value={form.momentumLookback} onChange={event => setForm({ ...form, momentumLookback: Number(event.target.value) })} /></label><label><span>短均線</span><input type="number" min="5" max="120" value={form.shortMaWindow} onChange={event => setForm({ ...form, shortMaWindow: Number(event.target.value) })} /></label></div><div className="form-grid"><label><span>長均線</span><input type="number" min="20" max="252" value={form.longMaWindow} onChange={event => setForm({ ...form, longMaWindow: Number(event.target.value) })} /></label><label><span>單次成本（bps）</span><input type="number" min="0" max="500" value={form.transactionCostBps} onChange={event => setForm({ ...form, transactionCostBps: Number(event.target.value) })} /></label></div><div className="form-grid"><label><span>再平衡頻率</span><select value={form.rebalanceFrequency} onChange={event => setForm({ ...form, rebalanceFrequency: event.target.value as StrategyForm["rebalanceFrequency"] })}><option value="monthly">每月</option><option value="quarterly">每季</option></select></label><label><span>出場規則</span><select value={form.exitRule} onChange={event => setForm({ ...form, exitRule: event.target.value as StrategyForm["exitRule"] })}><option value="short_ma">跌破短均線轉現金</option><option value="rebalance_only">持有至下次再平衡</option></select></label></div><label><span>比較基準</span><input value={form.benchmarkTicker} onChange={event => setForm({ ...form, benchmarkTicker: event.target.value })} /></label></details>
            <Button type="submit" className="primary-action" disabled={preview.isFetching || form.shortMaWindow >= form.longMaWindow}>{preview.isFetching ? <TimerReset className="spin" size={17} /> : "重播這組策略"}</Button>
          </form>
        </aside>

        <section className="strategy-results" aria-live="polite">
          {!data && !preview.isFetching && !preview.error && <div className="strategy-empty"><div className="rule-pills"><span>趨：高於均線</span><span>避：動能排序</span><span>吉：月度進場</span><span>凶：跌破短均線</span></div><BarChart3 size={40} /><p className="section-kicker">02 / 回測</p><h2>規則先於績效。</h2><p>設定股票池與參數後，系統會以訊號日的下一個交易日成交，逐日重播資產淨值、持倉、交易成本與風險。</p></div>}
          {preview.isFetching && <div className="loading-state"><TimerReset className="spin" size={24} /><p>正在取得股票池、暖機期間與基準的可驗證日線資料…</p></div>}
          {preview.error && <div className="error-state"><ShieldAlert size={23} /><div><strong>這組策略目前無法可信重現</strong><p>{preview.error.message}</p></div></div>}
          {data && activePoint && <>
            <div className="result-heading"><div><p className="section-kicker">02 / 回測</p><h2>趨吉避凶趨勢輪動</h2><p>{data.input.universeTickers.join(" · ")} · {data.input.rebalanceFrequency === "monthly" ? "月度" : "季度"}再平衡 · {data.input.exitRule === "short_ma" ? `跌破 ${data.input.shortMaWindow} 日均線轉現金` : "持有至下次再平衡"} · {data.input.returnBasis === "price" ? "價格報酬" : "總報酬代理"}</p></div><span className="counterfactual-badge">歷史策略回測</span></div>
            <div className="kpi-grid strategy-kpis"><div className="primary-kpi"><span>當前回測淨值</span><strong>{formatMoney(activePoint.value, data.input.investmentCurrency)}</strong><em className={activePoint.returnPct >= 0 ? "positive" : "negative"}><ArrowUpRight size={16} />{formatPercent(activePoint.returnPct)} · {dateLabel(activePoint.date)}</em></div><div><span>期末價值</span><strong>{formatMoney(data.strategy.metrics.endingValue, data.input.investmentCurrency)}</strong><small>截至 {data.strategy.dataAsOf}</small></div><div><span>最大回撤</span><strong className="negative">{formatPercent(data.strategy.metrics.maxDrawdown)}</strong><small>{dateLabel(data.strategy.metrics.maxDrawdownDate)}</small></div><div><span>年化報酬</span><strong>{formatPercent(data.strategy.metrics.annualizedReturn)}</strong><small>{data.strategy.metrics.durationDays.toLocaleString()} 日區間</small></div></div>
            <div className="chart-card"><div className="chart-header"><div><span>{chartMode === "value" ? "策略淨值歷史走勢" : `${klineTicker || "選定標的"} 日線 K 棒與策略標記`}</span><small>{chartMode === "value" ? `${data.strategy.resolvedStartDate} → ${data.strategy.dataAsOf} · 當前持倉：${activePoint.holdingTicker ?? "現金"}` : "紫色為訊號日；綠／紅點為遵循 t-1 訊號、t 日成交的策略買賣。"}</small></div><div className="chart-mode-toggle"><button type="button" className={chartMode === "value" ? "active" : ""} onClick={() => setChartMode("value")}>淨值</button><button type="button" className={chartMode === "candles" ? "active" : ""} onClick={() => setChartMode("candles")}>K 棒</button></div></div>{chartMode === "candles" && <label className="kline-ticker-select"><span>檢視標的</span><select value={klineTicker} onChange={event => setKlineTicker(event.target.value)}>{data.universe.map(asset => <option key={asset.ticker} value={asset.ticker}>{asset.ticker} · {asset.name}</option>)}</select></label>}<div className="chart-frame">{chartMode === "candles" ? <CandlestickPanel points={data.chartSeries?.[klineTicker] ?? []} markers={klineMarkers} bookmarkScope={`strategy:${klineTicker}:${data.input.returnBasis}:${data.strategy.resolvedStartDate}:${data.strategy.dataAsOf}`} /> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={visiblePoints} margin={{ top: 18, right: 12, left: 2, bottom: 0 }}><defs><linearGradient id="strategy-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#177A5E" stopOpacity={0.42} /><stop offset="100%" stopColor="#177A5E" stopOpacity={0.02} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#E4DDD3" strokeDasharray="4 5" /><XAxis dataKey="date" tickFormatter={value => String(value).slice(0, 4)} minTickGap={52} axisLine={false} tickLine={false} tick={{ fill: "#7F7469", fontSize: 11 }} /><YAxis tickFormatter={compactNumber} width={44} axisLine={false} tickLine={false} tick={{ fill: "#7F7469", fontSize: 11 }} /><Tooltip formatter={(value: number) => [formatMoney(value, data.input.investmentCurrency), "策略淨值"]} labelFormatter={value => dateLabel(String(value))} /><Area type="monotone" dataKey="value" stroke="#177A5E" strokeWidth={2.6} fill="url(#strategy-area)" isAnimationActive={false} /></AreaChart></ResponsiveContainer>}</div>{chartMode === "value" && <div className="playback-controls"><button type="button" className="play-button" onClick={() => setIsPlaying(value => !value)} disabled={reducedMotion}>{isPlaying ? <Pause size={15} /> : <Play size={15} />}<span>{isPlaying ? "暫停" : "播放"}</span></button><input aria-label="策略重播進度" type="range" min="0" max={maxPlayhead} value={playhead} onChange={event => { setIsPlaying(false); setPlayhead(Number(event.target.value)); }} /><label className="motion-toggle"><input type="checkbox" checked={reducedMotion} onChange={event => setReducedMotion(event.target.checked)} />降低動態效果</label></div>}</div>
            <div className="strategy-detail-grid"><section><p className="section-kicker">目前持倉</p><div className="strategy-current"><strong>{activePoint.holdingTicker ?? "現金"}</strong><span>現金權重 {formatPercent(activePoint.cashWeight)}</span><small>訊號在前一交易日產生；成交落後至少一個交易日。</small></div></section><section><p className="section-kicker">最近選股訊號</p><div className="strategy-table">{data.strategy.signals.slice(-4).reverse().map(signal => <div key={`${signal.date}-${signal.ticker}`}><strong>#{signal.rank} {signal.ticker}</strong><span>{formatPercent(signal.momentum)} · {signal.trendEligible ? "趨勢符合" : "未符合"}</span><small>{signal.date}</small></div>)}</div></section><section><p className="section-kicker">交易／基準</p><div className="strategy-current"><strong>{data.strategy.metrics.tradeCount} 筆</strong><span>已執行交易</span><small>{data.benchmark ? `${data.benchmark.ticker}：${formatPercent(data.benchmark.cumulativeReturn)} 累積報酬` : data.benchmarkWarning}</small></div></section></div>
            <details className="transparency-panel" open><summary><span><ShieldAlert size={18} />回測品質與限制</span><span>資料與偏誤護欄</span></summary><div className="transparency-body"><div className="quality-grid"><div><span>資料來源</span><strong>{data.dataQuality.sourceName}</strong></div><div><span>資料區間</span><strong>{data.dataQuality.coverageStart} → {data.dataQuality.coverageEnd}</strong></div><div><span>計算版本</span><strong>{data.dataQuality.calculatorVersion}</strong></div><div><span>訊號／成交規則</span><strong>{data.dataQuality.signalExecutionRule}</strong></div><div><span>股票池警告</span><strong>{data.dataQuality.universeWarning}</strong></div><div><span>資料快照</span><strong>{data.dataQuality.rawSnapshotStatus}</strong></div></div><div className="disclosure-list">{Object.entries(data.disclosures).map(([key, value]) => <div key={key}><span>{key === "historicalBacktest" ? "結果性質" : key}</span><p>{key === "historicalBacktest" ? "所有數字均為歷史策略回測。過去績效不代表未來。" : value}</p></div>)}</div></div></details>
          </>}
        </section>
      </section>
      <footer>Historical Investment Visualizer · 策略研究僅供分析，不構成個人化財務建議。</footer>
    </main>
  );
}
