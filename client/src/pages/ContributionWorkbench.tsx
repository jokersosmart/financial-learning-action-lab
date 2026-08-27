import React, { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, ArrowLeft, CalendarClock, Landmark, RefreshCcw, ShieldAlert } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { CandlestickPanel } from "@/components/CandlestickPanel";
import { InputGuardrail, ResearchFieldGuide } from "@/components/ResearchFieldGuide";
import { FieldLabel, ResearchNotebook, WorkspaceOnboardingTour } from "@/components/ResearchLearningTools";
import { trpc } from "@/lib/trpc";

type ContributionMode = "lump_sum" | "dca" | "event";
type EventRule = "drawdown" | "sma_cross" | "specified_dates";

type PlanForm = {
  ticker: string; startDate: string; initialAmount: number; contributionMode: ContributionMode; contributionAmount: number;
  dcaFrequency: "monthly" | "quarterly"; dcaPeriods: number; eventRule: EventRule; eventThresholdPct: number; eventWindow: number;
  eventDates: string[]; maxEventContributions: number; cooldownTradingDays: number; investmentCurrency: string;
  returnBasis: "price" | "total_return"; transactionCostBps: number; allowFractionalShares: boolean;
};

const initialPlan: PlanForm = {
  ticker: "AAPL", startDate: "2016-01-04", initialAmount: 10_000, contributionMode: "dca" as ContributionMode,
  contributionAmount: 500, dcaFrequency: "monthly", dcaPeriods: 48, eventRule: "drawdown",
  eventThresholdPct: 0.1, eventWindow: 60, eventDates: [] as string[], maxEventContributions: 6, cooldownTradingDays: 20,
  investmentCurrency: "USD", returnBasis: "price", transactionCostBps: 10, allowFractionalShares: true,
};

const contributionTour = [
  { title: "先區分本金與報酬", description: "範例以首筆 10,000 USD 加每月 500 USD 示範現金流如何沿歷史路徑累積。", hint: "後續投入是新增本金，不會被直接稱為複利或績效。" },
  { title: "選擇投入規則", description: "一次性、定期定額與事件觸發會產生不同的成交日期與投入批次。", hint: "事件訊號一律到下一交易日成交，避免使用同日收盤偷看。" },
  { title: "把摩擦寫進假設", description: "成本、幣別、報酬口徑與零股決定結果如何被計算與閱讀。", hint: "載入範例或筆記只更新設定，仍需你手動重播。" },
] as const;

const contributionNoteFields = [
  { key: "ticker", label: "標的代號" }, { key: "startDate", label: "開始日期" }, { key: "contributionMode", label: "投入模式", format: (value: unknown) => value === "event" ? "特定事件" : value === "lump_sum" ? "一次性" : "定期定額" },
  { key: "initialAmount", label: "首筆金額", format: (value: unknown) => typeof value === "number" ? value.toLocaleString("zh-TW") : "—" },
  { key: "contributionAmount", label: "每次投入", format: (value: unknown) => typeof value === "number" ? value.toLocaleString("zh-TW") : "—" },
  { key: "dcaPeriods", label: "投入期數", format: (value: unknown) => typeof value === "number" ? `${value} 期` : "—" },
  { key: "transactionCostBps", label: "每筆成本", format: (value: unknown) => typeof value === "number" ? `${value} bps` : "—" },
] as const;

function readContributionSettings(settings: Record<string, unknown>): PlanForm {
  const numberInRange = (value: unknown, fallback: number, min: number, max: number) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  const isEventDates = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 50 && value.every(date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date));
  return {
    ticker: typeof settings.ticker === "string" && settings.ticker.trim() ? settings.ticker.trim().toUpperCase().slice(0, 16) : initialPlan.ticker,
    startDate: typeof settings.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(settings.startDate) ? settings.startDate : initialPlan.startDate,
    initialAmount: numberInRange(settings.initialAmount, initialPlan.initialAmount, 1, 1_000_000_000),
    contributionMode: settings.contributionMode === "lump_sum" || settings.contributionMode === "event" ? settings.contributionMode : "dca",
    contributionAmount: numberInRange(settings.contributionAmount, initialPlan.contributionAmount, 0, 1_000_000_000),
    dcaFrequency: settings.dcaFrequency === "quarterly" ? "quarterly" : "monthly",
    dcaPeriods: numberInRange(settings.dcaPeriods, initialPlan.dcaPeriods, 1, 600),
    eventRule: settings.eventRule === "sma_cross" || settings.eventRule === "specified_dates" ? settings.eventRule : "drawdown",
    eventThresholdPct: numberInRange(settings.eventThresholdPct, initialPlan.eventThresholdPct, 0.01, 0.95),
    eventWindow: numberInRange(settings.eventWindow, initialPlan.eventWindow, 5, 252),
    eventDates: isEventDates(settings.eventDates) ? settings.eventDates : initialPlan.eventDates,
    maxEventContributions: numberInRange(settings.maxEventContributions, initialPlan.maxEventContributions, 1, 100),
    cooldownTradingDays: numberInRange(settings.cooldownTradingDays, initialPlan.cooldownTradingDays, 0, 252),
    investmentCurrency: typeof settings.investmentCurrency === "string" && ["USD", "TWD", "JPY", "EUR"].includes(settings.investmentCurrency) ? settings.investmentCurrency : initialPlan.investmentCurrency,
    returnBasis: settings.returnBasis === "total_return" ? "total_return" : "price",
    transactionCostBps: numberInRange(settings.transactionCostBps, initialPlan.transactionCostBps, 0, 10_000),
    allowFractionalShares: typeof settings.allowFractionalShares === "boolean" ? settings.allowFractionalShares : initialPlan.allowFractionalShares,
  };
}

function money(value: number, currency: string) { return new Intl.NumberFormat("zh-TW", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
function pct(value: number | null) { return value === null || !Number.isFinite(value) ? "N/A" : new Intl.NumberFormat("zh-TW", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value); }
function compact(value: number) { return new Intl.NumberFormat("zh-TW", { notation: "compact", maximumFractionDigits: 1 }).format(value); }
const contributionModeCopy: Record<ContributionMode, { label: string; rhythm: string; explanation: string }> = {
  lump_sum: { label: "一次性投入", rhythm: "只有第一筆本金", explanation: "本金在起點投入一次；後續不會新增投入事件。" },
  dca: { label: "定期定額", rhythm: "依固定節奏新增本金", explanation: "依你設定的頻率與期數投入；每筆會在圖上標為「定期」。" },
  event: { label: "策略性投入", rhythm: "符合條件才新增本金", explanation: "事件訊號出現後，於下一個有效交易日投入；每筆會在圖上標為「策略事件」。" },
};

export default function ContributionWorkbench() {
  const [form, setForm] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return { ...initialPlan, ticker: params.get("ticker")?.toUpperCase() || initialPlan.ticker, investmentCurrency: params.get("currency")?.toUpperCase() || initialPlan.investmentCurrency };
  });
  const [submitted, setSubmitted] = useState<typeof initialPlan | null>(null);
  const [chartMode, setChartMode] = useState<"value" | "candles">("value");
  const preview = trpc.contribution.preview.useQuery(submitted ?? initialPlan, { enabled: submitted !== null, retry: false, staleTime: 0 });
  const data = preview.data;
  const series = useMemo(() => data?.plan.points ?? [], [data]);
  const activeMode = submitted?.contributionMode ?? form.contributionMode;
  const activeModeCopy = contributionModeCopy[activeMode];
  const currency = data?.asset.quoteCurrency ?? form.investmentCurrency;
  const candleMarkers = useMemo(() => data?.plan.batches.map(batch => ({ id: `contribution-${batch.executionDate}-${batch.source}`, date: batch.executionDate, executionDate: batch.executionDate, signalDate: batch.signalDate, price: batch.price, quantity: batch.shares, amount: batch.plannedAmount, label: batch.source === "initial" ? "首筆投入" : batch.source === "dca" ? "定期投入" : "事件投入", kind: "contribution" as const, detail: `${batch.triggerLabel}；此為新增本金，不等同投資報酬。` })) ?? [], [data]);
  const formIssue = useMemo(() => {
    if (!form.ticker.trim()) return "請輸入明確交易所代號，才能建立可重現的投入路徑。";
    if (!form.startDate || form.startDate > new Date().toISOString().slice(0, 10)) return "開始日期必須是今天以前的日期。";
    if (!Number.isFinite(form.initialAmount) || form.initialAmount < 1) return "首筆金額必須至少為 1。它會增加本金，不等同投資報酬。";
    if (form.contributionMode !== "lump_sum" && (!Number.isFinite(form.contributionAmount) || form.contributionAmount < 1)) return "每次投入金額必須至少為 1。";
    if (form.contributionMode === "dca" && (!Number.isFinite(form.dcaPeriods) || form.dcaPeriods < 1 || form.dcaPeriods > 600)) return "投入期數須介於 1–600。";
    if (form.contributionMode === "event" && (!Number.isFinite(form.maxEventContributions) || form.maxEventContributions < 1 || form.maxEventContributions > 100)) return "最大觸發次數須介於 1–100。";
    if (form.contributionMode === "event" && form.eventRule === "specified_dates" && form.eventDates.length === 0) return "指定日期模式需至少填入一個 YYYY-MM-DD 日期。";
    if (!Number.isFinite(form.transactionCostBps) || form.transactionCostBps < 0 || form.transactionCostBps > 10_000) return "每筆成本須介於 0–10,000 bps；100 bps 等於 1%。";
    return null;
  }, [form]);
  const submit = (event: React.FormEvent) => { event.preventDefault(); if (formIssue) return; setSubmitted({ ...form, ticker: form.ticker.trim().toUpperCase() }); };
  const loadContributionExample = () => { setForm(initialPlan); setSubmitted(null); };
  const applyContributionNote = (settings: Record<string, unknown>) => { setForm(readContributionSettings(settings)); setSubmitted(null); };

  return <main className="app-shell strategy-shell">
    <header className="strategy-topbar"><div><p className="eyebrow"><CalendarClock size={15} /> Contribution Plan Lab</p><h1>把投入紀律，<br />放進同一條歷史路徑。</h1></div><div className="strategy-topbar-actions"><Link className="back-link" href="/"><ArrowLeft size={15} />單一情境模擬</Link><p><ShieldAlert size={17} />所有數字均為<strong>歷史投入計畫模擬</strong>；新增本金與股利再投入效果會分開披露。</p></div></header>
    <section className="strategy-layout">
      <aside className="strategy-panel"><p className="section-kicker">01 / 資金計畫</p><h2>先寫下投入規則。</h2><p className="strategy-intro">系統會將排程或事件對齊至下一個有效交易日；事件訊號一律晚一天成交，避免偷看同日收盤。</p>
        <WorkspaceOnboardingTour workspace="contribution" workspaceTitle="投入計畫" steps={[...contributionTour]} onLoadExample={loadContributionExample} />
        <ResearchFieldGuide title="先分清本金、規則與報酬" summary="下方預設範例是一個月度投入的歷史研究情境。每一次投入都會另列為新增本金，不會直接被叫作複利。" items={[
          { label: "首筆與每次投入", example: "10,000 USD 首筆＋每月 500 USD", why: "定義現金流，不是預測投資能力。", impact: "提高投入會提高累積本金與期末金額；比較時需同時看損益率與本金。", guardrail: "金額至少為 1，避免空白被誤解為有效投入。" },
          { label: "投入模式", example: "定期定額／每月 48 期", why: "指定新增本金何時進場。", impact: "一次性、排程和事件觸發的成交日不同，結果不能直接互稱優劣。" },
          { label: "事件規則", example: "60 日高點回檔 10%", why: "把「什麼時候再投入」寫成可測試條件。", impact: "門檻較低可能更常觸發；冷卻日會限制連續觸發。", guardrail: "訊號一律以下一交易日成交，避免使用同日收盤偷看。" },
          { label: "成本與零股", example: "10 bps／允許零股", why: "避免將摩擦與整股限制省略。", impact: "成本會在每筆投入扣除；不允許零股時可能留下現金。" },
        ]} />
        <form className="scenario-form strategy-form" onSubmit={submit}>
          <Button type="button" variant="outline" className="load-example" onClick={loadContributionExample}>載入教學範例：AAPL／每月 500／48 期</Button>
          <label><FieldLabel title="標的代號" lesson={{ title: "標的代號", example: "AAPL、2330.TW、BTC-USD", why: "它界定要重播的歷史資料路徑。", impact: "代號不同會改變所有價格、投入批次與幣別。", limit: "代號不是推薦；期貨需要完整合約規格。" }} /><input value={form.ticker} onChange={event => setForm({ ...form, ticker: event.target.value })} placeholder="AAPL、2330.TW、BTC-USD" required /><small>範例：AAPL。它指定歷史資料範圍，不構成選擇建議。</small></label>
          <div className="form-grid"><label><FieldLabel title="開始日期" lesson={{ title: "開始日期", example: "2016-01-04", why: "它決定首筆與所有後續投入的歷史起點。", impact: "日期改變會改變可投入批次與期末比較範圍。", limit: "未來日期沒有可驗證的歷史投入路徑。" }} /><input aria-label="開始日期" type="date" value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} required /><small>範例：2016-01-04。所有後續投入自此對齊。</small></label><label><FieldLabel title="首筆金額" lesson={{ title: "首筆金額", example: "10,000 USD", why: "它是第一批本金的數量。", impact: "提高本金會提高金額尺度，不等同投資報酬變高。", limit: "不是適合投入金額建議。" }} /><input aria-label="首筆金額" type="number" min="1" value={form.initialAmount} onChange={event => setForm({ ...form, initialAmount: Number(event.target.value) })} required /><small>範例：10,000。這是第一筆本金。</small></label></div>
          <label><span>投入模式</span><select value={form.contributionMode} onChange={event => setForm({ ...form, contributionMode: event.target.value as ContributionMode })}><option value="lump_sum">一次性投入：只有第一筆本金</option><option value="dca">定期定額：照固定節奏投入</option><option value="event">策略性投入：符合條件才投入</option></select><small>{contributionModeCopy[form.contributionMode].explanation}</small></label>
          {form.contributionMode !== "lump_sum" && <><div className="form-grid"><label><span>每次投入金額</span><input type="number" min="1" value={form.contributionAmount} onChange={event => setForm({ ...form, contributionAmount: Number(event.target.value) })} /><small>範例：500。它增加本金，不直接增加報酬率。</small></label>{form.contributionMode === "dca" ? <label><span>投入期數</span><input type="number" min="1" max="600" value={form.dcaPeriods} onChange={event => setForm({ ...form, dcaPeriods: Number(event.target.value) })} /><small>範例：48。期數越多，現金流時間越長。</small></label> : <label><span>最大觸發次數</span><input type="number" min="1" max="100" value={form.maxEventContributions} onChange={event => setForm({ ...form, maxEventContributions: Number(event.target.value) })} /><small>限制事件重複投入的次數。</small></label>}</div>
            {form.contributionMode === "dca" ? <label><span>定期頻率</span><select value={form.dcaFrequency} onChange={event => setForm({ ...form, dcaFrequency: event.target.value as "monthly" | "quarterly" })}><option value="monthly">每月</option><option value="quarterly">每季</option></select><small>頻率只改變投入日期與批次數，不保證結果更好。</small></label> : <><label><span>事件規則</span><select value={form.eventRule} onChange={event => setForm({ ...form, eventRule: event.target.value as EventRule })}><option value="drawdown">相對近期高點回檔</option><option value="sma_cross">收盤價上穿均線</option><option value="specified_dates">指定日期</option></select><small>事件訊號和實際成交日至少相差一個交易日。</small></label><div className="form-grid"><label><span>{form.eventRule === "drawdown" ? "回檔門檻（%）" : "回看日數"}</span><input type="number" min="1" value={form.eventRule === "drawdown" ? Math.round(form.eventThresholdPct * 100) : form.eventWindow} onChange={event => form.eventRule === "drawdown" ? setForm({ ...form, eventThresholdPct: Number(event.target.value) / 100 }) : setForm({ ...form, eventWindow: Number(event.target.value) })} /><small>{form.eventRule === "drawdown" ? "範例：10%。越小越容易觸發。" : "範例：60。用來定義觀察窗。"}</small></label><label><span>冷卻交易日</span><input type="number" min="0" value={form.cooldownTradingDays} onChange={event => setForm({ ...form, cooldownTradingDays: Number(event.target.value) })} /><small>範例：20。避免訊號密集時重複投入。</small></label></div>{form.eventRule === "specified_dates" && <label><span>指定日期（逗號分隔）</span><input placeholder="2020-03-23, 2022-10-13" onChange={event => setForm({ ...form, eventDates: event.target.value.split(",").map(value => value.trim()).filter(Boolean) })} /><small>範例：2020-03-23, 2022-10-13。無效或無交易日會在結果中揭露。</small></label>}</>}</>}
          <details className="advanced-options"><summary>進階假設：成本、報酬口徑與零股會如何改變結果？</summary><label><span>投入幣別</span><select value={form.investmentCurrency} onChange={event => setForm({ ...form, investmentCurrency: event.target.value })}><option>USD</option><option>TWD</option><option>JPY</option><option>EUR</option></select><small>範例：USD。資料報價與投入幣別不同時會維持披露，不自動假設匯率。</small></label><label><span>每筆成本（bps）</span><input type="number" min="0" max="10000" value={form.transactionCostBps} onChange={event => setForm({ ...form, transactionCostBps: Number(event.target.value) })} /><small>範例：10 bps = 0.10%。每一批投入都會扣除成本。</small></label><label className="check-line"><input type="checkbox" checked={form.returnBasis === "total_return"} onChange={event => setForm({ ...form, returnBasis: event.target.checked ? "total_return" : "price" })} />使用 adjusted close 總報酬代理 <small>開啟後以股利再投資代理口徑計算，請勿與價格報酬混看。</small></label><label className="check-line"><input type="checkbox" checked={form.allowFractionalShares} onChange={event => setForm({ ...form, allowFractionalShares: event.target.checked })} />允許零股假設 <small>關閉後的剩餘現金不會自動買入。</small></label></details>
          <InputGuardrail message={formIssue} />
          <Button className="primary-action" type="submit" disabled={preview.isFetching || !!formIssue}>{preview.isFetching ? <RefreshCcw className="spin" size={16} /> : "重播投入計畫"}</Button>
        </form>
        <ResearchNotebook workspace="contribution" settings={form} onApplySettings={applyContributionNote} fields={[...contributionNoteFields]} />
      </aside>
      <section className="strategy-results" aria-live="polite">
        {!data && !preview.isFetching && !preview.error && <div className="strategy-empty"><Landmark size={46} /><p className="section-kicker">02 / 對照</p><h2>投資結果，先拆回現金流。</h2><p>這裡不會把持續投入的新增本金直接叫作複利。每一批投入、期末估值、賺賠比例與不再投入對照都可逐筆檢視。</p><div className="rule-pills"><span>一次性</span><span>定期定額</span><span>事件投入</span><span>資金加權報酬</span></div></div>}
        {preview.isFetching && <div className="loading-state"><RefreshCcw className="spin" size={23} /><p>正在對齊投入規則與可驗證日線資料…</p></div>}
        {preview.error && <div className="error-state"><AlertCircle size={23} /><div><strong>此投入計畫目前無法可信重現</strong><p>{preview.error.message}</p></div></div>}
        {data && <><div className="result-heading"><div><p className="section-kicker">02 / 對照</p><h2>{data.asset.name}</h2><p>{data.asset.ticker} · {data.returnBasisLabel} · {data.plan.resolvedStartDate} → {data.plan.dataAsOf}</p></div><div className="contribution-mode-summary" aria-label={`目前投入方式：${activeModeCopy.label}`}><strong>{activeModeCopy.label}</strong><span>{activeModeCopy.rhythm}</span><small>{activeModeCopy.explanation}</small></div><span className="counterfactual-badge">歷史投入計畫模擬</span></div>
          <div className="kpi-grid"><div className="primary-kpi"><span>期末價值</span><strong>{money(data.plan.metrics.endingValue, currency)}</strong><em className={data.plan.metrics.profitLoss >= 0 ? "positive" : "negative"}>{pct(data.plan.metrics.profitLossPct)} 損益率</em></div><div><span>累積投入本金</span><strong>{money(data.plan.metrics.totalContributions, currency)}</strong><small>{data.plan.metrics.executedContributionCount} 筆已執行</small></div><div><span>賺／賠批次</span><strong>{data.plan.metrics.profitableBatchCount}／{data.plan.metrics.losingBatchCount}</strong><small>賺錢批次 {pct(data.plan.metrics.profitableBatchRatio)}</small></div><div><span>資金加權年化</span><strong>{pct(data.plan.metrics.moneyWeightedAnnualReturn)}</strong><small>最大回撤 {pct(data.plan.metrics.maxDrawdown)}</small></div></div>
          <div className="chart-card"><div className="chart-header"><div><span>{chartMode === "value" ? "資產價值與累積投入" : "日線 K 棒與投入標記"}</span><small>{chartMode === "value" ? "兩條線必須一起看，避免把後續本金誤讀為報酬。" : "首筆以 $ 標示；定期投入以 ＝ 標示；策略事件投入以 ! 標示。"}</small></div><div className="chart-mode-toggle"><button type="button" className={chartMode === "value" ? "active" : ""} onClick={() => setChartMode("value")}>淨值</button><button type="button" className={chartMode === "candles" ? "active" : ""} onClick={() => setChartMode("candles")}>K 棒</button></div></div><div className="chart-frame">{chartMode === "candles" ? <CandlestickPanel points={series.map(point => ({ date: point.date, open: point.open, high: point.high, low: point.low, close: point.price, volume: point.volume }))} markers={candleMarkers} bookmarkScope={`contribution:${data.asset.ticker}:${data.returnBasisLabel}:${data.plan.resolvedStartDate}:${data.plan.dataAsOf}`} /> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={series} margin={{ top: 18, right: 12, left: 2, bottom: 0 }}><defs><linearGradient id="contribution-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#247A5A" stopOpacity={.34} /><stop offset="100%" stopColor="#247A5A" stopOpacity={.02} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#E4DDD3" strokeDasharray="4 5" /><XAxis dataKey="date" tickFormatter={value => String(value).slice(0, 4)} minTickGap={52} axisLine={false} tickLine={false} /><YAxis tickFormatter={compact} width={48} axisLine={false} tickLine={false} /><Tooltip formatter={(value: number, name: string) => [money(value, currency), name === "value" ? "資產價值" : "累積本金"]} labelFormatter={value => String(value)} /><Area type="monotone" dataKey="contributedCapital" stroke="#a9957f" strokeWidth={1.5} fill="none" isAnimationActive={false} /><Area type="monotone" dataKey="value" stroke="#177A5E" strokeWidth={2.5} fill="url(#contribution-area)" isAnimationActive={false} /></AreaChart></ResponsiveContainer>}</div></div>
          <div className="strategy-detail-grid"><section><p className="section-kicker">有無持續投入</p><div className="strategy-current"><strong>{money(data.comparison.continuousContributionEndingValue, currency)}</strong><span>持續投入期末價值</span><small>只首筆投入：{money(data.comparison.noAdditionalContributionEndingValue, currency)}；額外本金 {money(data.comparison.additionalCapital, currency)}</small></div></section><section><p className="section-kicker">已執行批次</p><div className="strategy-table">{data.plan.batches.slice(-6).reverse().map(batch => <div key={`${batch.executionDate}-${batch.source}`}><strong>{batch.executionDate} · {batch.source === "initial" ? "首筆" : batch.source === "dca" ? "定期" : "事件"}</strong><span className={batch.profitLoss >= 0 ? "positive" : "negative"}>{pct(batch.profitLossPct)}</span><small>{batch.triggerLabel} · {money(batch.plannedAmount, currency)} · 訊號 {batch.signalDate ?? "—"}</small></div>)}</div></section><section><p className="section-kicker">未執行排程</p>{data.plan.skippedSchedules.length ? <div className="strategy-table">{data.plan.skippedSchedules.slice(0, 5).map(item => <div key={item.requestedDate}><strong>{item.requestedDate}</strong><small>{item.reason}</small></div>)}</div> : <p className="muted-copy">沒有未執行排程。</p>}</section></div>
          <details className="transparency-panel" open><summary><span>資料品質與限制</span><span>公開假設</span></summary><div className="transparency-body"><div className="quality-grid"><div><span>資料來源</span><strong>{data.dataQuality.sourceName}</strong></div><div><span>對齊規則</span><strong>{data.dataQuality.alignmentRule}</strong></div><div><span>計算版本</span><strong>{data.dataQuality.calculatorVersion}</strong></div></div><div className="disclosure-list">{Object.entries(data.disclosures).map(([key, value]) => <div key={key}><span>{key}</span><p>{key === "historicalContributionPlan" ? "所有數字均為歷史投入計畫模擬。" : String(value)}</p></div>)}</div></div></details>
          <p className="muted-copy"><Link className="strategy-link" href="/advisor">下一步：把資金條件、止損、止盈與出場規則交給策略師工作台</Link></p>
        </>}
      </section>
    </section>
  </main>;
}
