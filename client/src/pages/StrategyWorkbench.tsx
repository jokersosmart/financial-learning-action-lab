import React, { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowLeft, ArrowUpRight, BarChart3, Pause, Play, ShieldAlert, Sparkles, TimerReset } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { CandlestickPanel } from "@/components/CandlestickPanel";
import { InputGuardrail, ResearchFieldGuide } from "@/components/ResearchFieldGuide";
import { FieldLabel, ResearchNotebook, WorkspaceOnboardingTour } from "@/components/ResearchLearningTools";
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

const strategyTour = [
  { title: "用範例看懂規則先於結果", description: "本頁範例把固定股票池、動能、均線與月度再平衡寫成一組可重播的歷史規則。", hint: "範例股票池只用於教學，仍有存活者偏誤，不是推薦清單。" },
  { title: "先界定股票池與時間", description: "股票池決定可比較的候選，開始日決定暖機與資料範圍；本金只改變金額尺度。", hint: "先確認資料邊界，再閱讀終值或年化數字。" },
  { title: "讓快慢規則保持可解釋", description: "動能、短均線、長均線、再平衡與成本共同決定交易路徑；短均線必須小於長均線。", hint: "載入範例或筆記只更新設定，仍要手動開始重播。" },
] as const;

const strategyNoteFields = [
  { key: "universeText", label: "股票池" }, { key: "startDate", label: "回測開始日" },
  { key: "initialAmount", label: "初始本金", format: (value: unknown) => typeof value === "number" ? value.toLocaleString("zh-TW") : "—" },
  { key: "momentumLookback", label: "動能天數", format: (value: unknown) => typeof value === "number" ? `${value} 日` : "—" },
  { key: "shortMaWindow", label: "短均線", format: (value: unknown) => typeof value === "number" ? `${value} 日` : "—" },
  { key: "longMaWindow", label: "長均線", format: (value: unknown) => typeof value === "number" ? `${value} 日` : "—" },
  { key: "rebalanceFrequency", label: "再平衡", format: (value: unknown) => value === "quarterly" ? "每季" : "每月" },
] as const;

function readStrategySettings(settings: Record<string, unknown>): StrategyForm {
  const numberInRange = (value: unknown, fallback: number, min: number, max: number) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  const currencies = ["USD", "HKD", "TWD", "EUR", "JPY"];
  const shortMaWindow = numberInRange(settings.shortMaWindow, initialForm.shortMaWindow, 5, 120);
  const longMaWindow = Math.max(shortMaWindow + 1, numberInRange(settings.longMaWindow, initialForm.longMaWindow, 20, 252));
  return {
    universeText: typeof settings.universeText === "string" && settings.universeText.trim() ? settings.universeText.slice(0, 120) : initialForm.universeText,
    startDate: typeof settings.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(settings.startDate) ? settings.startDate : initialForm.startDate,
    initialAmount: numberInRange(settings.initialAmount, initialForm.initialAmount, 1, 1_000_000_000),
    investmentCurrency: typeof settings.investmentCurrency === "string" && currencies.includes(settings.investmentCurrency) ? settings.investmentCurrency : initialForm.investmentCurrency,
    returnBasis: settings.returnBasis === "total_return" ? "total_return" : "price",
    benchmarkTicker: typeof settings.benchmarkTicker === "string" ? settings.benchmarkTicker.slice(0, 16) : initialForm.benchmarkTicker,
    momentumLookback: numberInRange(settings.momentumLookback, initialForm.momentumLookback, 20, 252),
    shortMaWindow,
    longMaWindow,
    rebalanceFrequency: settings.rebalanceFrequency === "quarterly" ? "quarterly" : "monthly",
    exitRule: settings.exitRule === "rebalance_only" ? "rebalance_only" : "short_ma",
    transactionCostBps: numberInRange(settings.transactionCostBps, initialForm.transactionCostBps, 0, 500),
  };
}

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
  const formIssue = useMemo(() => {
    const input = asInput(form);
    if (input.universeTickers.length === 0 || input.universeTickers.length > 5) return "股票池需為 1–5 檔以逗號分隔的明確代號；本工具不會由名稱猜測標的。";
    if (!form.startDate || form.startDate > new Date().toISOString().slice(0, 10)) return "回測開始日必須是今天以前的日期。";
    if (!Number.isFinite(form.initialAmount) || form.initialAmount < 1) return "初始本金必須至少為 1。金額會改變資產規模，不會讓策略報酬率變高。";
    if (!Number.isFinite(form.momentumLookback) || form.momentumLookback < 20 || form.momentumLookback > 252) return "動能天數須在 20–252 個交易日之間。";
    if (!Number.isFinite(form.shortMaWindow) || !Number.isFinite(form.longMaWindow) || form.shortMaWindow < 5 || form.longMaWindow < 20 || form.shortMaWindow >= form.longMaWindow) return "短均線必須小於長均線（例如 20 < 60），否則趨勢規則沒有清楚的快慢差異。";
    if (!Number.isFinite(form.transactionCostBps) || form.transactionCostBps < 0 || form.transactionCostBps > 500) return "單次成本須介於 0–500 bps；100 bps 等於 1%。";
    return null;
  }, [form]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const tickers = asInput(form).universeTickers;
    if (formIssue || tickers.length === 0 || tickers.length > 5 || form.shortMaWindow >= form.longMaWindow) return;
    setSubmitted({ ...form, universeText: tickers.join(", "), benchmarkTicker: form.benchmarkTicker.trim().toUpperCase() });
  };

  const loadStrategyExample = () => {
    setForm(initialForm);
    setSubmitted(null);
  };

  const applyStrategyNote = (settings: Record<string, unknown>) => {
    setForm(readStrategySettings(settings));
    setSubmitted(null);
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
          <WorkspaceOnboardingTour workspace="strategy" workspaceTitle="策略回測" steps={[...strategyTour]} onLoadExample={loadStrategyExample} />
          <ResearchFieldGuide title="先用範例學會讀策略" summary="預設範例不是推薦清單，而是一組用來理解「規則先於績效」的歷史研究假設。" items={[
            { label: "股票池", example: "AAPL, MSFT, NVDA, AMZN, META", why: "界定策略每次可比較的候選集合。", impact: "換股票池可能改變入選、換手與結果；現存池仍有存活者偏誤。", guardrail: "最多 5 檔，請以明確代號輸入。" },
            { label: "回測開始日與本金", example: "2018-01-02／10,000 USD", why: "定義資料觀察起點與資產規模。", impact: "日期改變可用資料與暖機期；本金只影響金額，不改變同一策略的比例報酬。" },
            { label: "動能與均線", example: "60 日動能、20／60 日均線", why: "用來定義趨勢符合與候選排序。", impact: "回看越短通常換手更頻繁；短均線必須小於長均線才有快慢訊號。", guardrail: "這些是可檢查規則，不是預測參數。" },
            { label: "再平衡與出場", example: "每月／跌破短均線", why: "決定何時重新選股與何時轉為現金。", impact: "頻率與出場會影響交易次數、成本與回撤，不可只挑終值較高的組合。" },
            { label: "單次成本", example: "10 bps = 0.10%", why: "保留交易摩擦，避免把理想成交當成可實現績效。", impact: "提高成本會在每次交易扣減資產，因此常降低淨值。" },
          ]} />
          <form onSubmit={submit} className="scenario-form strategy-form">
            <Button type="button" variant="outline" className="load-example" onClick={loadStrategyExample}>載入教學範例：5 檔股票池／60 日動能／20-60 日均線</Button>
            <label><FieldLabel title="股票池（最多 5 檔）" lesson={{ title: "股票池", example: "AAPL, MSFT, NVDA", why: "它界定每次規則可比較的候選集合。", impact: "換股票池會改變入選、換手與結果。", limit: "現存研究池可能有存活者偏誤，不是推薦清單。" }} /><input value={form.universeText} onChange={event => setForm({ ...form, universeText: event.target.value })} placeholder="例如 AAPL, MSFT, NVDA" required /><small>範例：AAPL, MSFT, NVDA。只接受你自行定義的現存代號，因此可能有存活者偏誤。</small></label>
            <div className="form-grid"><label><FieldLabel title="回測開始日" lesson={{ title: "回測開始日", example: "2018-01-02", why: "決定資料範圍與規則暖機期。", impact: "日期不同會改變可用訊號與持有路徑。", limit: "未來日期沒有可驗證歷史資料。" }} /><input aria-label="回測開始日" type="date" value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} required /><small>範例：2018-01-02；日期改變也會改變暖機期與可檢查資料。</small></label><label><FieldLabel title="初始本金" lesson={{ title: "初始本金", example: "10,000 USD", why: "設定回測中的資產規模。", impact: "只改變金額尺度，不會使同一規則的比例報酬較高。", limit: "不是部位大小或投資建議。" }} /><input aria-label="初始本金" type="number" min="1" value={form.initialAmount} onChange={event => setForm({ ...form, initialAmount: Number(event.target.value) })} required /><small>範例：10,000 USD；僅改變金額尺度。</small></label></div>
            <fieldset className="basis-fieldset"><legend>回測基準</legend><label className="radio-line"><input type="radio" checked={form.returnBasis === "price"} onChange={() => setForm({ ...form, returnBasis: "price" })} /><span><strong>價格報酬</strong><small>不將股利再投資。</small></span></label><label className="radio-line"><input type="radio" checked={form.returnBasis === "total_return"} onChange={() => setForm({ ...form, returnBasis: "total_return" })} /><span><strong>總報酬代理</strong><small>adjusted close 作為股利再投資代理。</small></span></label></fieldset>
            <details className="advanced-options"><summary>進階假設：這些數字會改變交易頻率與成本</summary><div className="form-grid"><label><span>動能天數</span><input aria-label="動能天數" type="number" min="20" max="252" value={form.momentumLookback} onChange={event => setForm({ ...form, momentumLookback: Number(event.target.value) })} /><small>範例：60。較短會更快反應，也可能增加訊號變動。</small></label><label><span>短均線</span><input aria-label="短均線" type="number" min="5" max="120" value={form.shortMaWindow} onChange={event => setForm({ ...form, shortMaWindow: Number(event.target.value) })} /><small>範例：20。快線用來判斷近期趨勢。</small></label></div><div className="form-grid"><label><span>長均線</span><input aria-label="長均線" type="number" min="20" max="252" value={form.longMaWindow} onChange={event => setForm({ ...form, longMaWindow: Number(event.target.value) })} /><small>範例：60。必須大於短均線，才可提供較慢的趨勢背景。</small></label><label><span>單次成本（bps）</span><input aria-label="單次成本" type="number" min="0" max="500" value={form.transactionCostBps} onChange={event => setForm({ ...form, transactionCostBps: Number(event.target.value) })} /><small>範例：10 bps = 0.10%。每次交易會扣減淨值。</small></label></div><div className="form-grid"><label><span>再平衡頻率</span><select aria-label="再平衡頻率" value={form.rebalanceFrequency} onChange={event => setForm({ ...form, rebalanceFrequency: event.target.value as StrategyForm["rebalanceFrequency"] })}><option value="monthly">每月</option><option value="quarterly">每季</option></select><small>每月檢查更頻繁；每季可能降低換手，但不代表較佳。</small></label><label><span>出場規則</span><select aria-label="出場規則" value={form.exitRule} onChange={event => setForm({ ...form, exitRule: event.target.value as StrategyForm["exitRule"] })}><option value="short_ma">跌破短均線轉現金</option><option value="rebalance_only">持有至下次再平衡</option></select><small>選擇會直接改變何時賣出與持有期間。</small></label></div><label><span>比較基準</span><input aria-label="比較基準" value={form.benchmarkTicker} onChange={event => setForm({ ...form, benchmarkTicker: event.target.value })} /><small>範例：^GSPC。它只供同期對照，並非適用性評估。</small></label></details>
            <InputGuardrail message={formIssue} />
            <Button type="submit" className="primary-action" disabled={preview.isFetching || !!formIssue}>{preview.isFetching ? <TimerReset className="spin" size={17} /> : "重播這組策略"}</Button>
          </form>
          <ResearchNotebook workspace="strategy" settings={form} onApplySettings={applyStrategyNote} fields={[...strategyNoteFields]} />
        </aside>

        <section className="strategy-results" aria-live="polite">
          {!data && !preview.isFetching && !preview.error && <div className="strategy-empty"><div className="rule-pills"><span>趨：高於均線</span><span>避：動能排序</span><span>吉：月度進場</span><span>凶：跌破短均線</span></div><BarChart3 size={40} /><p className="section-kicker">02 / 回測</p><h2>規則先於績效。</h2><p>設定股票池與參數後，系統會以訊號日的下一個交易日成交，逐日重播資產淨值、持倉、交易成本與風險。</p></div>}
          {preview.isFetching && <div className="loading-state"><TimerReset className="spin" size={24} /><p>正在取得股票池、暖機期間與基準的可驗證日線資料…</p></div>}
          {preview.error && <div className="error-state"><ShieldAlert size={23} /><div><strong>這組策略目前無法可信重現</strong><p>{preview.error.message}</p></div></div>}
          {data && activePoint && <>
            <div className="result-heading"><div><p className="section-kicker">02 / 回測</p><h2>趨吉避凶趨勢輪動</h2><p>{data.input.universeTickers.join(" · ")} · {data.input.rebalanceFrequency === "monthly" ? "月度" : "季度"}再平衡 · {data.input.exitRule === "short_ma" ? `跌破 ${data.input.shortMaWindow} 日均線轉現金` : "持有至下次再平衡"} · {data.input.returnBasis === "price" ? "價格報酬" : "總報酬代理"}</p></div><span className="counterfactual-badge">歷史策略回測</span></div>
            <div className="kpi-grid strategy-kpis"><div className="primary-kpi"><span>當前回測淨值</span><strong>{formatMoney(activePoint.value, data.input.investmentCurrency)}</strong><em className={activePoint.returnPct >= 0 ? "positive" : "negative"}><ArrowUpRight size={16} />{formatPercent(activePoint.returnPct)} · {dateLabel(activePoint.date)}</em></div><div><span>期末價值</span><strong>{formatMoney(data.strategy.metrics.endingValue, data.input.investmentCurrency)}</strong><small>截至 {data.strategy.dataAsOf}</small></div><div><span>最大回撤</span><strong className="negative">{formatPercent(data.strategy.metrics.maxDrawdown)}</strong><small>{dateLabel(data.strategy.metrics.maxDrawdownDate)}</small></div><div><span>年化報酬</span><strong>{formatPercent(data.strategy.metrics.annualizedReturn)}</strong><small>{data.strategy.metrics.durationDays.toLocaleString()} 日區間</small></div></div>
            <div className="chart-card"><div className="chart-header"><div><span>{chartMode === "value" ? "策略淨值歷史走勢" : `${klineTicker || "選定標的"} 日線 K 棒與策略標記`}</span><small>{chartMode === "value" ? `${data.strategy.resolvedStartDate} → ${data.strategy.dataAsOf} · 當前持倉：${activePoint.holdingTicker ?? "現金"}` : "紫色為訊號日；綠／紅點為遵循 t-1 訊號、t 日成交的策略買賣。"}</small></div><div className="chart-mode-toggle"><button type="button" className={chartMode === "value" ? "active" : ""} onClick={() => setChartMode("value")}>淨值</button><button type="button" className={chartMode === "candles" ? "active" : ""} onClick={() => setChartMode("candles")}>K 棒</button></div></div>{chartMode === "candles" && <label className="kline-ticker-select"><span>檢視標的</span><select value={klineTicker} onChange={event => setKlineTicker(event.target.value)}>{data.universe.map(asset => <option key={asset.ticker} value={asset.ticker}>{asset.ticker} · {asset.name}</option>)}</select></label>}<div className={`chart-frame ${chartMode === "candles" ? "chart-frame-kline" : ""}`}>{chartMode === "candles" ? <CandlestickPanel points={data.chartSeries?.[klineTicker] ?? []} markers={klineMarkers} bookmarkScope={`strategy:${klineTicker}:${data.input.returnBasis}:${data.strategy.resolvedStartDate}:${data.strategy.dataAsOf}`} /> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={visiblePoints} margin={{ top: 18, right: 12, left: 2, bottom: 0 }}><defs><linearGradient id="strategy-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#177A5E" stopOpacity={0.42} /><stop offset="100%" stopColor="#177A5E" stopOpacity={0.02} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#E4DDD3" strokeDasharray="4 5" /><XAxis dataKey="date" tickFormatter={value => String(value).slice(0, 4)} minTickGap={52} axisLine={false} tickLine={false} tick={{ fill: "#7F7469", fontSize: 11 }} /><YAxis tickFormatter={compactNumber} width={44} axisLine={false} tickLine={false} tick={{ fill: "#7F7469", fontSize: 11 }} /><Tooltip formatter={(value: number) => [formatMoney(value, data.input.investmentCurrency), "策略淨值"]} labelFormatter={value => dateLabel(String(value))} /><Area type="monotone" dataKey="value" stroke="#177A5E" strokeWidth={2.6} fill="url(#strategy-area)" isAnimationActive={false} /></AreaChart></ResponsiveContainer>}</div>{chartMode === "value" && <div className="playback-controls"><button type="button" className="play-button" onClick={() => setIsPlaying(value => !value)} disabled={reducedMotion}>{isPlaying ? <Pause size={15} /> : <Play size={15} />}<span>{isPlaying ? "暫停" : "播放"}</span></button><input aria-label="策略重播進度" type="range" min="0" max={maxPlayhead} value={playhead} onChange={event => { setIsPlaying(false); setPlayhead(Number(event.target.value)); }} /><label className="motion-toggle"><input type="checkbox" checked={reducedMotion} onChange={event => setReducedMotion(event.target.checked)} />降低動態效果</label></div>}</div>
            <div className="strategy-detail-grid"><section><p className="section-kicker">目前持倉</p><div className="strategy-current"><strong>{activePoint.holdingTicker ?? "現金"}</strong><span>現金權重 {formatPercent(activePoint.cashWeight)}</span><small>訊號在前一交易日產生；成交落後至少一個交易日。</small></div></section><section><p className="section-kicker">最近選股訊號</p><div className="strategy-table">{data.strategy.signals.slice(-4).reverse().map(signal => <div key={`${signal.date}-${signal.ticker}`}><strong>#{signal.rank} {signal.ticker}</strong><span>{formatPercent(signal.momentum)} · {signal.trendEligible ? "趨勢符合" : "未符合"}</span><small>{signal.date}</small></div>)}</div></section><section><p className="section-kicker">交易／基準</p><div className="strategy-current"><strong>{data.strategy.metrics.tradeCount} 筆</strong><span>已執行交易</span><small>{data.benchmark ? `${data.benchmark.ticker}：${formatPercent(data.benchmark.cumulativeReturn)} 累積報酬` : data.benchmarkWarning}</small></div></section></div>
            <details className="transparency-panel" open><summary><span><ShieldAlert size={18} />回測品質與限制</span><span>資料與偏誤護欄</span></summary><div className="transparency-body"><div className="quality-grid"><div><span>資料來源</span><strong>{data.dataQuality.sourceName}</strong></div><div><span>資料區間</span><strong>{data.dataQuality.coverageStart} → {data.dataQuality.coverageEnd}</strong></div><div><span>計算版本</span><strong>{data.dataQuality.calculatorVersion}</strong></div><div><span>訊號／成交規則</span><strong>{data.dataQuality.signalExecutionRule}</strong></div><div><span>股票池警告</span><strong>{data.dataQuality.universeWarning}</strong></div><div><span>資料快照</span><strong>{data.dataQuality.rawSnapshotStatus}</strong></div></div><div className="disclosure-list">{Object.entries(data.disclosures).map(([key, value]) => <div key={key}><span>{key === "historicalBacktest" ? "結果性質" : key}</span><p>{key === "historicalBacktest" ? "所有數字均為歷史策略回測。過去績效不代表未來。" : value}</p></div>)}</div></div></details>
          </>}
        </section>
      </section>
      <footer>Historical Investment Visualizer · 策略研究僅供分析，不構成個人化財務建議。</footer>
    </main>
  );
}
