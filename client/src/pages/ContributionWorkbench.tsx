import React, { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, ArrowLeft, CalendarClock, Landmark, RefreshCcw, ShieldAlert } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { CandlestickPanel } from "@/components/CandlestickPanel";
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

function money(value: number, currency: string) { return new Intl.NumberFormat("zh-TW", { style: "currency", currency, maximumFractionDigits: 0 }).format(value); }
function pct(value: number | null) { return value === null || !Number.isFinite(value) ? "N/A" : new Intl.NumberFormat("zh-TW", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value); }
function compact(value: number) { return new Intl.NumberFormat("zh-TW", { notation: "compact", maximumFractionDigits: 1 }).format(value); }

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
  const currency = data?.asset.quoteCurrency ?? form.investmentCurrency;
  const candleMarkers = useMemo(() => data?.plan.batches.map(batch => ({ id: `contribution-${batch.executionDate}-${batch.source}`, date: batch.executionDate, executionDate: batch.executionDate, signalDate: batch.signalDate, label: batch.source === "initial" ? "首筆投入" : batch.source === "dca" ? "定期投入" : "事件投入", kind: "contribution" as const, amount: batch.plannedAmount, detail: `${batch.triggerLabel}；此為新增本金，不等同投資報酬。` })) ?? [], [data]);
  const submit = (event: React.FormEvent) => { event.preventDefault(); setSubmitted({ ...form, ticker: form.ticker.trim().toUpperCase() }); };

  return <main className="app-shell strategy-shell">
    <header className="strategy-topbar"><div><p className="eyebrow"><CalendarClock size={15} /> Contribution Plan Lab</p><h1>把投入紀律，<br />放進同一條歷史路徑。</h1></div><div className="strategy-topbar-actions"><Link className="back-link" href="/"><ArrowLeft size={15} />單一情境模擬</Link><p><ShieldAlert size={17} />所有數字均為<strong>歷史投入計畫模擬</strong>；新增本金與股利再投入效果會分開披露。</p></div></header>
    <section className="strategy-layout">
      <aside className="strategy-panel"><p className="section-kicker">01 / 資金計畫</p><h2>先寫下投入規則。</h2><p className="strategy-intro">系統會將排程或事件對齊至下一個有效交易日；事件訊號一律晚一天成交，避免偷看同日收盤。</p>
        <form className="scenario-form strategy-form" onSubmit={submit}>
          <label><span>標的代號</span><input value={form.ticker} onChange={event => setForm({ ...form, ticker: event.target.value })} placeholder="AAPL、2330.TW、BTC-USD" required /></label>
          <div className="form-grid"><label><span>開始日期</span><input type="date" value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} required /></label><label><span>首筆金額</span><input type="number" min="1" value={form.initialAmount} onChange={event => setForm({ ...form, initialAmount: Number(event.target.value) })} required /></label></div>
          <label><span>投入模式</span><select value={form.contributionMode} onChange={event => setForm({ ...form, contributionMode: event.target.value as ContributionMode })}><option value="lump_sum">一次性投入</option><option value="dca">定期定額</option><option value="event">特定事件投入</option></select></label>
          {form.contributionMode !== "lump_sum" && <><div className="form-grid"><label><span>每次投入金額</span><input type="number" min="1" value={form.contributionAmount} onChange={event => setForm({ ...form, contributionAmount: Number(event.target.value) })} /></label>{form.contributionMode === "dca" ? <label><span>投入期數</span><input type="number" min="1" max="600" value={form.dcaPeriods} onChange={event => setForm({ ...form, dcaPeriods: Number(event.target.value) })} /></label> : <label><span>最大觸發次數</span><input type="number" min="1" max="100" value={form.maxEventContributions} onChange={event => setForm({ ...form, maxEventContributions: Number(event.target.value) })} /></label>}</div>
            {form.contributionMode === "dca" ? <label><span>定期頻率</span><select value={form.dcaFrequency} onChange={event => setForm({ ...form, dcaFrequency: event.target.value as "monthly" | "quarterly" })}><option value="monthly">每月</option><option value="quarterly">每季</option></select></label> : <><label><span>事件規則</span><select value={form.eventRule} onChange={event => setForm({ ...form, eventRule: event.target.value as EventRule })}><option value="drawdown">相對近期高點回檔</option><option value="sma_cross">收盤價上穿均線</option><option value="specified_dates">指定日期</option></select></label><div className="form-grid"><label><span>{form.eventRule === "drawdown" ? "回檔門檻（%）" : "回看日數"}</span><input type="number" min="1" value={form.eventRule === "drawdown" ? Math.round(form.eventThresholdPct * 100) : form.eventWindow} onChange={event => form.eventRule === "drawdown" ? setForm({ ...form, eventThresholdPct: Number(event.target.value) / 100 }) : setForm({ ...form, eventWindow: Number(event.target.value) })} /></label><label><span>冷卻交易日</span><input type="number" min="0" value={form.cooldownTradingDays} onChange={event => setForm({ ...form, cooldownTradingDays: Number(event.target.value) })} /></label></div>{form.eventRule === "specified_dates" && <label><span>指定日期（逗號分隔）</span><input placeholder="2020-03-23, 2022-10-13" onChange={event => setForm({ ...form, eventDates: event.target.value.split(",").map(value => value.trim()).filter(Boolean) })} /></label>}</>}</>}
          <details className="advanced-options"><summary>報酬與執行假設</summary><label><span>投入幣別</span><select value={form.investmentCurrency} onChange={event => setForm({ ...form, investmentCurrency: event.target.value })}><option>USD</option><option>TWD</option><option>JPY</option><option>EUR</option></select></label><label><span>每筆成本（bps）</span><input type="number" min="0" value={form.transactionCostBps} onChange={event => setForm({ ...form, transactionCostBps: Number(event.target.value) })} /></label><label className="check-line"><input type="checkbox" checked={form.returnBasis === "total_return"} onChange={event => setForm({ ...form, returnBasis: event.target.checked ? "total_return" : "price" })} />使用 adjusted close 總報酬代理</label><label className="check-line"><input type="checkbox" checked={form.allowFractionalShares} onChange={event => setForm({ ...form, allowFractionalShares: event.target.checked })} />允許零股假設</label></details>
          <Button className="primary-action" type="submit" disabled={preview.isFetching}>{preview.isFetching ? <RefreshCcw className="spin" size={16} /> : "重播投入計畫"}</Button>
        </form>
      </aside>
      <section className="strategy-results" aria-live="polite">
        {!data && !preview.isFetching && !preview.error && <div className="strategy-empty"><Landmark size={46} /><p className="section-kicker">02 / 對照</p><h2>投資結果，先拆回現金流。</h2><p>這裡不會把持續投入的新增本金直接叫作複利。每一批投入、期末估值、賺賠比例與不再投入對照都可逐筆檢視。</p><div className="rule-pills"><span>一次性</span><span>定期定額</span><span>事件投入</span><span>資金加權報酬</span></div></div>}
        {preview.isFetching && <div className="loading-state"><RefreshCcw className="spin" size={23} /><p>正在對齊投入規則與可驗證日線資料…</p></div>}
        {preview.error && <div className="error-state"><AlertCircle size={23} /><div><strong>此投入計畫目前無法可信重現</strong><p>{preview.error.message}</p></div></div>}
        {data && <><div className="result-heading"><div><p className="section-kicker">02 / 對照</p><h2>{data.asset.name}</h2><p>{data.asset.ticker} · {data.returnBasisLabel} · {data.plan.resolvedStartDate} → {data.plan.dataAsOf}</p></div><span className="counterfactual-badge">歷史投入計畫模擬</span></div>
          <div className="kpi-grid"><div className="primary-kpi"><span>期末價值</span><strong>{money(data.plan.metrics.endingValue, currency)}</strong><em className={data.plan.metrics.profitLoss >= 0 ? "positive" : "negative"}>{pct(data.plan.metrics.profitLossPct)} 損益率</em></div><div><span>累積投入本金</span><strong>{money(data.plan.metrics.totalContributions, currency)}</strong><small>{data.plan.metrics.executedContributionCount} 筆已執行</small></div><div><span>賺／賠批次</span><strong>{data.plan.metrics.profitableBatchCount}／{data.plan.metrics.losingBatchCount}</strong><small>賺錢批次 {pct(data.plan.metrics.profitableBatchRatio)}</small></div><div><span>資金加權年化</span><strong>{pct(data.plan.metrics.moneyWeightedAnnualReturn)}</strong><small>最大回撤 {pct(data.plan.metrics.maxDrawdown)}</small></div></div>
          <div className="chart-card"><div className="chart-header"><div><span>{chartMode === "value" ? "資產價值與累積投入" : "日線 K 棒與投入標記"}</span><small>{chartMode === "value" ? "兩條線必須一起看，避免把後續本金誤讀為報酬。" : "圓點標示首筆、定期或事件投入的實際成交日。"}</small></div><div className="chart-mode-toggle"><button type="button" className={chartMode === "value" ? "active" : ""} onClick={() => setChartMode("value")}>淨值</button><button type="button" className={chartMode === "candles" ? "active" : ""} onClick={() => setChartMode("candles")}>K 棒</button></div></div><div className="chart-frame">{chartMode === "candles" ? <CandlestickPanel points={series.map(point => ({ date: point.date, open: point.open, high: point.high, low: point.low, close: point.price }))} markers={candleMarkers} bookmarkScope={`contribution:${data.asset.ticker}:${data.returnBasisLabel}:${data.plan.resolvedStartDate}:${data.plan.dataAsOf}`} /> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={series} margin={{ top: 18, right: 12, left: 2, bottom: 0 }}><defs><linearGradient id="contribution-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#247A5A" stopOpacity={.34} /><stop offset="100%" stopColor="#247A5A" stopOpacity={.02} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#E4DDD3" strokeDasharray="4 5" /><XAxis dataKey="date" tickFormatter={value => String(value).slice(0, 4)} minTickGap={52} axisLine={false} tickLine={false} /><YAxis tickFormatter={compact} width={48} axisLine={false} tickLine={false} /><Tooltip formatter={(value: number, name: string) => [money(value, currency), name === "value" ? "資產價值" : "累積本金"]} labelFormatter={value => String(value)} /><Area type="monotone" dataKey="contributedCapital" stroke="#a9957f" strokeWidth={1.5} fill="none" isAnimationActive={false} /><Area type="monotone" dataKey="value" stroke="#177A5E" strokeWidth={2.5} fill="url(#contribution-area)" isAnimationActive={false} /></AreaChart></ResponsiveContainer>}</div></div>
          <div className="strategy-detail-grid"><section><p className="section-kicker">有無持續投入</p><div className="strategy-current"><strong>{money(data.comparison.continuousContributionEndingValue, currency)}</strong><span>持續投入期末價值</span><small>只首筆投入：{money(data.comparison.noAdditionalContributionEndingValue, currency)}；額外本金 {money(data.comparison.additionalCapital, currency)}</small></div></section><section><p className="section-kicker">已執行批次</p><div className="strategy-table">{data.plan.batches.slice(-6).reverse().map(batch => <div key={`${batch.executionDate}-${batch.source}`}><strong>{batch.executionDate} · {batch.source === "initial" ? "首筆" : batch.source === "dca" ? "定期" : "事件"}</strong><span className={batch.profitLoss >= 0 ? "positive" : "negative"}>{pct(batch.profitLossPct)}</span><small>{batch.triggerLabel} · {money(batch.plannedAmount, currency)} · 訊號 {batch.signalDate ?? "—"}</small></div>)}</div></section><section><p className="section-kicker">未執行排程</p>{data.plan.skippedSchedules.length ? <div className="strategy-table">{data.plan.skippedSchedules.slice(0, 5).map(item => <div key={item.requestedDate}><strong>{item.requestedDate}</strong><small>{item.reason}</small></div>)}</div> : <p className="muted-copy">沒有未執行排程。</p>}</section></div>
          <details className="transparency-panel" open><summary><span>資料品質與限制</span><span>公開假設</span></summary><div className="transparency-body"><div className="quality-grid"><div><span>資料來源</span><strong>{data.dataQuality.sourceName}</strong></div><div><span>對齊規則</span><strong>{data.dataQuality.alignmentRule}</strong></div><div><span>計算版本</span><strong>{data.dataQuality.calculatorVersion}</strong></div></div><div className="disclosure-list">{Object.entries(data.disclosures).map(([key, value]) => <div key={key}><span>{key}</span><p>{key === "historicalContributionPlan" ? "所有數字均為歷史投入計畫模擬。" : String(value)}</p></div>)}</div></div></details>
          <p className="muted-copy"><Link className="strategy-link" href="/advisor">下一步：把資金條件、止損、止盈與出場規則交給策略師工作台</Link></p>
        </>}
      </section>
    </section>
  </main>;
}
