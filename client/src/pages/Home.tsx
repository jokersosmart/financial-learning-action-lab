import React, { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, ArrowDownRight, ArrowUpRight, BarChart3, BookOpenCheck, CalendarClock, ClipboardCheck, Download, Pause, Play, RefreshCcw, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CandlestickPanel } from "@/components/CandlestickPanel";
import { InputGuardrail, ResearchFieldGuide } from "@/components/ResearchFieldGuide";
import { FieldLabel, ResearchNotebook, WorkspaceOnboardingTour } from "@/components/ResearchLearningTools";
import { trpc } from "@/lib/trpc";
import { Link } from "wouter";

type ReturnBasis = "price" | "total_return";

type FormState = {
  ticker: string;
  purchaseDate: string;
  initialAmount: number;
  investmentCurrency: string;
  returnBasis: ReturnBasis;
  benchmarkTicker: string;
  transactionCostBps: number;
  allowFractionalShares: boolean;
};

const initialForm: FormState = {
  ticker: "AAPL",
  purchaseDate: "2010-01-04",
  initialAmount: 10_000,
  investmentCurrency: "USD",
  returnBasis: "price",
  benchmarkTicker: "^GSPC",
  transactionCostBps: 0,
  allowFractionalShares: true,
};

const klinePreviewPoints = Array.from({ length: 44 }, (_, index) => {
  const close = 104 + Math.sin(index / 3.6) * 7 + index * .32 + (index % 7 === 0 ? -4 : 0);
  const open = close + Math.sin(index * 1.8) * 2.8;
  return { date: new Date(Date.UTC(2024, 0, index + 2)).toISOString().slice(0, 10), open, high: Math.max(open, close) + 2.4, low: Math.min(open, close) - 2.1, close, volume: 640_000 + Math.round(Math.abs(Math.sin(index / 2.7)) * 980_000) + index * 8_000 };
});

const klinePreviewMarkers = [
  { id: "preview-entry", date: klinePreviewPoints[10]?.date ?? "", label: "示意買進", kind: "entry" as const, detail: "此標記僅示範 K 棒事件提示，不是市場交易或投資建議。" },
  { id: "preview-add-on", date: klinePreviewPoints[22]?.date ?? "", label: "示意加碼", kind: "add_on" as const, detail: "此標記僅示範 K 棒事件提示，不是市場交易或投資建議。" },
  { id: "preview-exit", date: klinePreviewPoints[35]?.date ?? "", label: "示意出場", kind: "exit" as const, detail: "此標記僅示範 K 棒事件提示，不是市場交易或投資建議。" },
];

const scenarioTour = [
  { title: "先載入可閱讀的假設", description: "範例以 AAPL、2010-01-04 與 10,000 USD 示範如何把反事實問題寫成可重現條件。", hint: "教學範例不是推薦標的或適合投入的金額。" },
  { title: "確認起點與金額", description: "代號決定資料路徑，日期決定觀察起點；本金只改變金額尺度，不會讓比例報酬變好。", hint: "系統會揭露非交易日的資料對齊方式，不會猜補價格。" },
  { title: "選擇報酬口徑", description: "價格報酬與 adjusted close 代理的總報酬回答不同問題，請先選擇要檢查的口徑。", hint: "載入範例或筆記後，仍需要你明確點擊開始重播。" },
] as const;

const scenarioNoteFields = [
  { key: "ticker", label: "股票代號" },
  { key: "purchaseDate", label: "買入日期" },
  { key: "initialAmount", label: "一次投入", format: (value: unknown) => typeof value === "number" ? value.toLocaleString("zh-TW") : "—" },
  { key: "investmentCurrency", label: "投入幣別" },
  { key: "returnBasis", label: "報酬基準", format: (value: unknown) => value === "total_return" ? "總報酬代理" : "價格報酬" },
  { key: "transactionCostBps", label: "交易成本", format: (value: unknown) => typeof value === "number" ? `${value} bps` : "—" },
] as const;

function readScenarioSettings(settings: Record<string, unknown>): FormState {
  const allowedCurrencies = ["USD", "HKD", "TWD", "EUR", "JPY"];
  return {
    ticker: typeof settings.ticker === "string" && settings.ticker.trim() ? settings.ticker.trim().toUpperCase() : initialForm.ticker,
    purchaseDate: typeof settings.purchaseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(settings.purchaseDate) ? settings.purchaseDate : initialForm.purchaseDate,
    initialAmount: typeof settings.initialAmount === "number" && Number.isFinite(settings.initialAmount) && settings.initialAmount >= 1 ? settings.initialAmount : initialForm.initialAmount,
    investmentCurrency: typeof settings.investmentCurrency === "string" && allowedCurrencies.includes(settings.investmentCurrency) ? settings.investmentCurrency : initialForm.investmentCurrency,
    returnBasis: settings.returnBasis === "total_return" ? "total_return" : "price",
    benchmarkTicker: typeof settings.benchmarkTicker === "string" ? settings.benchmarkTicker : initialForm.benchmarkTicker,
    transactionCostBps: typeof settings.transactionCostBps === "number" && Number.isFinite(settings.transactionCostBps) && settings.transactionCostBps >= 0 && settings.transactionCostBps <= 10_000 ? settings.transactionCostBps : initialForm.transactionCostBps,
    allowFractionalShares: typeof settings.allowFractionalShares === "boolean" ? settings.allowFractionalShares : initialForm.allowFractionalShares,
  };
}

function formatCurrency(value: number, currency: string) {
  return new Intl.NumberFormat("zh-TW", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

function formatPercent(value: number | null, digits = 1) {
  if (value === null || !Number.isFinite(value)) return "N/A";
  return new Intl.NumberFormat("zh-TW", { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

function dateLabel(date: string) {
  return new Intl.DateTimeFormat("zh-TW", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("zh-TW", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function escapeXml(value: string) {
  return value.replace(/[<>&'\"]/g, character => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[character] ?? character);
}

type ShareCardData = {
  asset: { ticker: string };
  returnBasisLabel: string;
  simulation: {
    resolvedPurchaseDate: string;
    points: Array<{ value: number }>;
    metrics: { endingValue: number; cumulativeReturn: number };
  };
  dataQuality: { dataAsOf: string; sourceName: string; calculatorVersion: string };
};

function buildShareCardSvg(data: ShareCardData, form: FormState) {
  const points = data.simulation.points;
  const samples = Array.from({ length: Math.min(80, points.length) }, (_, index) => points[Math.floor(index * (points.length - 1) / Math.max(1, Math.min(80, points.length) - 1))]);
  const values = samples.map(point => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const scaled = samples.map((point, index) => {
    const x = 80 + index * (920 / Math.max(1, samples.length - 1));
    const y = 1000 - ((point.value - min) / Math.max(1, max - min)) * 370;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPath = `M80,1040 L${scaled.join(" L")} L1000,1040 Z`;
  const title = `如果在 ${data.simulation.resolvedPurchaseDate} 買入 ${data.asset.ticker}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
    <rect width="1080" height="1920" fill="#F6F0E7"/>
    <rect x="54" y="54" width="972" height="1812" rx="48" fill="#FFFCF8" stroke="#D9D0C4" stroke-width="2"/>
    <text x="100" y="150" font-family="Arial, sans-serif" font-size="28" fill="#6C6258" letter-spacing="3">HISTORICAL COUNTERFACTUAL</text>
    <text x="100" y="226" font-family="Arial, sans-serif" font-size="58" font-weight="700" fill="#18201D">${escapeXml(title)}</text>
    <text x="100" y="278" font-family="Arial, sans-serif" font-size="30" fill="#6C6258">${escapeXml(data.returnBasisLabel)}</text>
    <text x="100" y="430" font-family="Arial, sans-serif" font-size="36" fill="#6C6258">期末價值</text>
    <text x="100" y="520" font-family="Arial, sans-serif" font-size="80" font-weight="700" fill="#194B3C">${escapeXml(formatCurrency(data.simulation.metrics.endingValue, form.investmentCurrency))}</text>
    <text x="100" y="590" font-family="Arial, sans-serif" font-size="38" fill="#194B3C">${escapeXml(formatPercent(data.simulation.metrics.cumulativeReturn))} 累積報酬</text>
    <line x1="80" y1="1040" x2="1000" y2="1040" stroke="#D9D0C4" stroke-width="2"/>
    <path d="${areaPath}" fill="#A8D5C0" opacity="0.72"/>
    <polyline points="${scaled.join(" ")}" fill="none" stroke="#177A5E" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="100" y="1170" font-family="Arial, sans-serif" font-size="34" fill="#18201D">假設條件</text>
    <text x="100" y="1230" font-family="Arial, sans-serif" font-size="29" fill="#6C6258">一次投入 ${escapeXml(formatCurrency(form.initialAmount, form.investmentCurrency))}・${escapeXml(form.allowFractionalShares ? "允許零股" : "整股向下取整")}</text>
    <text x="100" y="1340" font-family="Arial, sans-serif" font-size="34" fill="#18201D">資料與方法</text>
    <text x="100" y="1400" font-family="Arial, sans-serif" font-size="27" fill="#6C6258">資料截至 ${escapeXml(data.dataQuality.dataAsOf)} ・ ${escapeXml(data.dataQuality.sourceName)}</text>
    <text x="100" y="1450" font-family="Arial, sans-serif" font-size="27" fill="#6C6258">計算版本 ${escapeXml(data.dataQuality.calculatorVersion)}</text>
    <line x1="100" y1="1640" x2="980" y2="1640" stroke="#D9D0C4" stroke-width="2"/>
    <text x="100" y="1725" font-family="Arial, sans-serif" font-size="31" font-weight="700" fill="#9B3A36">歷史反事實模擬</text>
    <text x="100" y="1784" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#9B3A36">過去績效不代表未來</text>
  </svg>`;
}

function DemoTimeline() {
  return <div className="demo-timeline" aria-label="動畫效果示意">
    <div className="demo-label"><span>ANIMATION PREVIEW</span><strong>互動效果示意</strong><small>非市場資料／非績效</small></div>
    <svg viewBox="0 0 540 230" role="img" aria-label="資產路徑逐步揭露動畫示意">
      <defs><linearGradient id="demo-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7FBFA4" stopOpacity=".62" /><stop offset="100%" stopColor="#7FBFA4" stopOpacity=".03" /></linearGradient></defs>
      <path className="demo-grid" d="M22 42H518M22 102H518M22 162H518" />
      <path className="demo-area" d="M24 188 L24 164 C55 156 72 171 99 147 S140 122 165 133 S205 111 235 94 S274 113 304 80 S346 102 380 65 S426 87 458 41 S495 68 518 29 L518 188 Z" />
      <path className="demo-line" pathLength="1" d="M24 164 C55 156 72 171 99 147 S140 122 165 133 S205 111 235 94 S274 113 304 80 S346 102 380 65 S426 87 458 41 S495 68 518 29" />
      <circle className="demo-dot" cx="518" cy="29" r="5" />
    </svg>
    <div className="demo-caption"><span>點擊重播後</span><strong>路徑、KPI 與事件會同步展開</strong></div>
  </div>;
}

function CandlestickChart({ points }: { points: Array<{ date: string; open?: number; high?: number; low?: number; close: number }> }) {
  const candles = points.filter(point => [point.open, point.high, point.low, point.close].every(value => typeof value === "number" && Number.isFinite(value)));
  if (candles.length < 2) return <div className="kline-unavailable">此資料來源未回傳完整 OHLC，系統不會以收盤價猜補 K 棒。</div>;
  const sample = candles.slice(Math.max(0, candles.length - 160));
  const minimum = Math.min(...sample.map(point => point.low!));
  const maximum = Math.max(...sample.map(point => point.high!));
  const width = 760;
  const height = 250;
  const xStep = width / sample.length;
  const y = (value: number) => 16 + ((maximum - value) / Math.max(0.000001, maximum - minimum)) * (height - 32);
  return <div className="kline-frame" role="img" aria-label="日線 K 棒圖，綠色為上漲、紅色為下跌"><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"><path className="kline-grid" d={`M0,${height * .25}H${width} M0,${height * .5}H${width} M0,${height * .75}H${width}`} />{sample.map((point, index) => { const up = point.close >= point.open!; const x = index * xStep + xStep / 2; const bodyTop = y(Math.max(point.open!, point.close)); const bodyBottom = y(Math.min(point.open!, point.close)); return <g key={point.date}><line x1={x} x2={x} y1={y(point.high!)} y2={y(point.low!)} className={up ? "candle-up" : "candle-down"} /><rect x={x - Math.max(1.1, xStep * .3)} y={bodyTop} width={Math.max(2.2, xStep * .6)} height={Math.max(1.3, bodyBottom - bodyTop)} className={up ? "candle-up" : "candle-down"} /></g>; })}</svg><div className="kline-caption"><span>{sample[0].date}</span><strong>日線 OHLC · 最近 {sample.length} 根</strong><span>{sample.at(-1)?.date}</span></div></div>;
}

export default function Home() {
  const [form, setForm] = useState<FormState>(() => {
    const params = new URLSearchParams(window.location.search);
    return { ...initialForm, ticker: params.get("ticker")?.toUpperCase() || initialForm.ticker, investmentCurrency: params.get("currency")?.toUpperCase() || initialForm.investmentCurrency };
  });
  const [submittedForm, setSubmittedForm] = useState<FormState | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [chartMode, setChartMode] = useState<"value" | "candles">("value");
  const preview = trpc.simulation.preview.useQuery(submittedForm ?? initialForm, { enabled: submittedForm !== null, retry: false, staleTime: 0 });
  const data = preview.data;

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener("change", updatePreference);
    return () => mediaQuery.removeEventListener("change", updatePreference);
  }, []);

  const maxPlayhead = Math.max(0, (data?.simulation.points.length ?? 1) - 1);
  useEffect(() => {
    if (!data) return;
    setPlayhead(reducedMotion ? maxPlayhead : 0);
    setIsPlaying(!reducedMotion);
  }, [data, maxPlayhead, reducedMotion]);

  useEffect(() => {
    if (!isPlaying || reducedMotion || maxPlayhead === 0) return;
    const timer = window.setInterval(() => {
      setPlayhead(current => {
        if (current >= maxPlayhead) {
          setIsPlaying(false);
          return maxPlayhead;
        }
        return Math.min(maxPlayhead, current + Math.max(1, Math.ceil(maxPlayhead / 180)));
      });
    }, 70);
    return () => window.clearInterval(timer);
  }, [isPlaying, reducedMotion, maxPlayhead]);

  const visiblePoints = useMemo(() => data?.simulation.points.slice(0, playhead + 1) ?? [], [data, playhead]);
  const activePoint = visiblePoints.at(-1) ?? data?.simulation.points[0];
  const currency = data?.asset.quoteCurrency ?? form.investmentCurrency;
  const formIssue = useMemo(() => {
    if (!form.ticker.trim()) return "請輸入明確交易所代號；公司名稱不足以建立可重現研究。";
    if (!form.purchaseDate || form.purchaseDate > new Date().toISOString().slice(0, 10)) return "買入日期必須是今天以前的日期，系統才能檢查歷史路徑。";
    if (!Number.isFinite(form.initialAmount) || form.initialAmount < 1) return "一次投入金額必須至少為 1，且不能留白或輸入非數字。";
    if (!Number.isFinite(form.transactionCostBps) || form.transactionCostBps < 0 || form.transactionCostBps > 10_000) return "交易成本須介於 0 到 10,000 bps；100 bps 等於 1%。";
    return null;
  }, [form]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (formIssue) return;
    setSubmittedForm({ ...form, ticker: form.ticker.trim().toUpperCase(), benchmarkTicker: form.benchmarkTicker.trim().toUpperCase() });
  };

  const loadScenarioExample = () => {
    setForm(initialForm);
    setSubmittedForm(null);
  };

  const applyScenarioNote = (settings: Record<string, unknown>) => {
    setForm(readScenarioSettings(settings));
    setSubmittedForm(null);
  };

  const downloadShareCard = () => {
    if (!data) return;
    const blob = new Blob([buildShareCardSvg(data, submittedForm ?? form)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${data.asset.ticker}-${data.simulation.resolvedPurchaseDate}-historical-counterfactual.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="app-shell">
      <section className="hero-strip">
        <div>
          <p className="eyebrow"><Sparkles size={15} /> Historical Investment Visualizer</p>
          <h1>把「如果當年買入」<br />變成可檢查的歷史路徑。</h1>
        </div>
        <div className="hero-note"><ShieldCheck size={20} /><span>每個結果都是<strong>歷史反事實模擬</strong>；不是投資建議或預測。</span></div>
      </section>

      <section className="workspace">
        <aside className="scenario-panel" aria-label="模擬情境設定">
          <div className="panel-heading">
            <p className="section-kicker">01 / 情境</p>
            <h2>設定一個可重現的假設</h2>
            <p>我們不會補造資料。遇到停牌、缺口、幣別不一致或無效日期，會直接說明原因。</p>
          </div>
          <WorkspaceOnboardingTour workspace="scenario" workspaceTitle="單一情境" steps={[...scenarioTour]} onLoadExample={loadScenarioExample} />
          <ResearchFieldGuide title="第一次操作，先理解這四個數字" summary="先用下方預設範例走一遍。改動任一欄位，都是在改寫問題本身，而不是在替你預測未來。" items={[
            { label: "股票代號", example: "AAPL（美股）", why: "用來鎖定可驗證的單一歷史資料來源。", impact: "換代號會換掉整條價格、公司行動與幣別路徑。", guardrail: "請輸入交易所代號，不用公司名稱猜測。" },
            { label: "買入日期", example: "2010-01-04", why: "定義「如果當天買入」的起點。", impact: "日期不同，買入價、持有天數與後續最大回撤都會不同。", guardrail: "系統會以可取得的下一個交易日對齊。" },
            { label: "一次投入金額", example: "10,000 USD", why: "決定反事實情境的本金與可買股數。", impact: "它改變金額損益，不會讓報酬率本身變高。", guardrail: "這是研究本金，不代表適合投入的金額。" },
            { label: "報酬基準", example: "價格報酬", why: "決定是否以 adjusted close 代理股利再投資。", impact: "切換後常會改變期末價值與報酬，兩種口徑不可混看。" },
          ]} />
          <form onSubmit={submit} className="scenario-form">
            <Button type="button" variant="outline" className="load-example" onClick={loadScenarioExample}>載入教學範例：AAPL／2010-01-04／10,000 USD</Button>
            <label>
              <FieldLabel title="股票代號" lesson={{ title: "股票代號", example: "AAPL、2330.TW、BTC-USD", why: "它鎖定唯一可追溯的公開日線資料。", impact: "改代號會替換資料路徑、幣別與公司行動。", limit: "公司名稱不足以建立可重現研究；期貨需另備合約規格。" }} />
              <input aria-label="股票代號" value={form.ticker} onChange={event => setForm({ ...form, ticker: event.target.value })} placeholder="例如 AAPL、2330.TW、BTC-USD" required />
              <small>美股／ETF：AAPL；臺股上市／上櫃：2330.TW／6488.TWO；加密：BTC-USD。期貨需先具備合約乘數、保證金與展期規格。</small>
            </label>
            <div className="form-grid">
              <label>
                <FieldLabel title="買入日期" lesson={{ title: "買入日期", example: "2010-01-04", why: "它定義反事實問題的觀察起點。", impact: "改日期會改變買入價、持有期與最大回撤。", limit: "非交易日只會依揭露規則對齊，不會猜補價格。" }} />
                <input aria-label="買入日期" type="date" value={form.purchaseDate} onChange={event => setForm({ ...form, purchaseDate: event.target.value })} required />
              </label>
              <label>
                <FieldLabel title="投入幣別" lesson={{ title: "投入幣別", example: "USD", why: "用於表達研究本金和結果金額。", impact: "與報價幣別不同時需有可驗證匯率。", limit: "選擇幣別不會改變標的的原始報價幣別。" }} />
                <select aria-label="投入幣別" value={form.investmentCurrency} onChange={event => setForm({ ...form, investmentCurrency: event.target.value })}>
                  <option value="USD">USD</option>
                  <option value="HKD">HKD</option>
                  <option value="TWD">TWD</option>
                  <option value="EUR">EUR</option>
                  <option value="JPY">JPY</option>
                </select>
              </label>
            </div>
            <label>
              <FieldLabel title="一次投入金額" lesson={{ title: "一次投入金額", example: "10,000 USD", why: "決定情境中的可買股數與金額規模。", impact: "只會改變金額尺度，不會讓比例報酬變好。", limit: "這不是適合投入的金額建議。" }} />
              <input aria-label="初始投入金額" type="number" min="1" step="1" value={form.initialAmount} onChange={event => setForm({ ...form, initialAmount: Number(event.target.value) })} required />
            </label>
            <label>
              <span>持有規則</span>
              <select disabled value="until_data_end"><option value="until_data_end">買入後持有至資料截止日</option></select>
              <small>第一版不假設中途賣出、加碼或停損；這些規則會改變反事實命題，必須另行明確定義。</small>
            </label>
            <fieldset className="basis-fieldset">
              <legend>報酬基準</legend>
              <label className="radio-line"><input type="radio" checked={form.returnBasis === "price"} onChange={() => setForm({ ...form, returnBasis: "price" })} /> <span><strong>價格報酬</strong><small>不將股利再投資。</small></span></label>
              <label className="radio-line"><input type="radio" checked={form.returnBasis === "total_return"} onChange={() => setForm({ ...form, returnBasis: "total_return" })} /> <span><strong>股利再投資總報酬</strong><small>以 adjusted close 作為代理。</small></span></label>
            </fieldset>
            <details className="advanced-options">
              <summary>進階假設：成本、基準與零股會如何改變解讀？</summary>
              <label><FieldLabel title="指定大盤基準" lesson={{ title: "指定大盤基準", example: "^GSPC", why: "在相同歷史期間提供對照。", impact: "只改變比較欄位，不改變標的的模擬路徑。", limit: "同期對照不證明策略優於市場或適合使用者。" }} /><input value={form.benchmarkTicker} onChange={event => setForm({ ...form, benchmarkTicker: event.target.value })} placeholder="例如 ^GSPC" /><small>範例：^GSPC。它只供同期歷史比較，並不證明你的策略優於市場。</small></label>
              <label><FieldLabel title="一次性交易成本（bps）" lesson={{ title: "一次性交易成本", example: "10 bps = 0.10%", why: "把交易摩擦寫入反事實假設。", impact: "成本會先減少可買本金，可能降低期末價值。", limit: "不是實際券商費率或未來成本預測。" }} /><input type="number" min="0" max="10000" value={form.transactionCostBps} onChange={event => setForm({ ...form, transactionCostBps: Number(event.target.value) })} /><small>範例：10 bps = 0.10%。成本會先扣掉可買本金，因此可能降低期末價值。</small></label>
              <label className="check-line"><input type="checkbox" checked={form.allowFractionalShares} onChange={event => setForm({ ...form, allowFractionalShares: event.target.checked })} /> 允許零股反事實假設 <small>開啟時本金可按比例買入；關閉時剩餘現金不會自動再投入。</small></label>
            </details>
            <InputGuardrail message={formIssue} />
            <Button type="submit" className="primary-action" disabled={preview.isFetching || !!formIssue}>{preview.isFetching ? <RefreshCcw className="spin" size={17} /> : "開始重播歷史路徑"}</Button>
          </form>
          <ResearchNotebook workspace="scenario" settings={form} onApplySettings={applyScenarioNote} fields={[...scenarioNoteFields]} />
        </aside>

        <section className="results-panel" aria-live="polite">
          {!data && !preview.isFetching && !preview.error && (
            <div className="empty-state"><div className="empty-orbit" /><p className="section-kicker">02 / 路徑</p><h2>設定條件後，<br />讓時間自己展開。</h2><p>下方先以不含市場數據的動畫示意說明互動效果；提交情境後，才會用可驗證的歷史日線重播路徑。</p><DemoTimeline /><section className="demo-kline-card" aria-label="合成 K 棒操作預覽"><div><p className="section-kicker">K 棒操作預覽</p><strong>先直接看清楚 K 棒與事件動畫</strong><small>此區為合成資料／非市場資料／非績效。按「播放 K 棒演繹」可觀看依序出現的 K 棒，按「放大 K 棒」可展開更大的閱讀區。</small></div><div className="chart-frame chart-frame-kline"><CandlestickPanel points={klinePreviewPoints} markers={klinePreviewMarkers} bookmarkScope="home:synthetic-kline-preview" /></div></section><div className="research-links"><Link href="/knowledge" className="strategy-link"><BookOpenCheck size={16} />先讀中性理財知識錦囊</Link><Link href="/selection" className="strategy-link"><Sparkles size={16} />從市場、商品與篩選開始選股</Link><Link href="/strategy" className="strategy-link"><BarChart3 size={16} />選股、趨勢與策略回測</Link><Link href="/contributions" className="strategy-link"><CalendarClock size={16} />一次性、定期與事件投入</Link><Link href="/advisor" className="strategy-link"><ClipboardCheck size={16} />資金條件、止損與出場規則</Link></div></div>
          )}
          {preview.isFetching && <div className="loading-state"><RefreshCcw className="spin" size={24} /><p>正在取得可驗證的歷史資料與公司行動…</p></div>}
          {preview.error && <div className="error-state"><AlertCircle size={23} /><div><strong>這個情境目前無法可信重現</strong><p>{preview.error.message}</p></div></div>}
          {data && activePoint && (
            <>
              <div className="result-heading">
                <div><p className="section-kicker">02 / 路徑</p><h2>{data.asset.name}</h2><p>{data.asset.ticker} · {data.asset.exchangeName} · {data.asset.marketType ?? "unknown"} · {data.returnBasisLabel}</p></div>
                <span className="counterfactual-badge">歷史反事實模擬</span>
              </div>
              <div className="kpi-grid">
                <div className="primary-kpi"><span>當前重播價值</span><strong>{formatCurrency(activePoint.value, currency)}</strong><em className={activePoint.returnPct >= 0 ? "positive" : "negative"}>{activePoint.returnPct >= 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}{formatPercent(activePoint.returnPct)} · {dateLabel(activePoint.date)}</em></div>
                <div><span>最終價值</span><strong>{formatCurrency(data.simulation.metrics.endingValue, currency)}</strong><small>截至 {data.dataQuality.dataAsOf}</small></div>
                <div><span>最大回撤</span><strong className="negative">{formatPercent(data.simulation.metrics.maxDrawdown)}</strong><small>{dateLabel(data.simulation.metrics.maxDrawdownDate)}</small></div>
                <div><span>年化報酬</span><strong>{formatPercent(data.simulation.metrics.annualizedReturn)}</strong><small>{data.simulation.metrics.durationDays.toLocaleString()} 日持有期</small></div>
              </div>
              <div className="chart-card">
                <div className="chart-header"><div><span>{chartMode === "value" ? "資產價值時間軸" : "日線 K 棒與歷史價格"}</span><small>{data.simulation.resolvedPurchaseDate} → {data.dataQuality.dataAsOf}</small></div><div className="chart-mode-toggle"><button type="button" className={chartMode === "value" ? "active" : ""} onClick={() => setChartMode("value")}>淨值</button><button type="button" className={chartMode === "candles" ? "active" : ""} onClick={() => setChartMode("candles")}>K 棒</button></div></div>
                <div className={`chart-frame ${chartMode === "candles" ? "chart-frame-kline" : ""}`}>
                  {chartMode === "candles" ? <CandlestickPanel points={visiblePoints} markers={data.corporateActions.map(action => ({ date: action.date, label: action.label, kind: "corporate_action" as const }))} bookmarkScope={`simulation:${data.asset.ticker}:${data.simulation.resolvedPurchaseDate}:${data.dataQuality.dataAsOf}`} /> : <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={visiblePoints} margin={{ top: 18, right: 12, left: 2, bottom: 0 }}>
                      <defs><linearGradient id="asset-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#247A5A" stopOpacity={0.38} /><stop offset="100%" stopColor="#247A5A" stopOpacity={0.02} /></linearGradient></defs>
                      <CartesianGrid vertical={false} stroke="#E4DDD3" strokeDasharray="4 5" />
                      <XAxis dataKey="date" tickFormatter={value => String(value).slice(0, 4)} minTickGap={52} axisLine={false} tickLine={false} tick={{ fill: "#7F7469", fontSize: 11 }} />
                      <YAxis tickFormatter={compactNumber} width={44} axisLine={false} tickLine={false} tick={{ fill: "#7F7469", fontSize: 11 }} />
                      <Tooltip formatter={(value: number) => [formatCurrency(value, currency), "資產價值"]} labelFormatter={value => dateLabel(String(value))} contentStyle={{ borderRadius: 12, border: "1px solid #DDD4C8", boxShadow: "0 12px 28px rgba(42, 35, 26, 0.12)" }} />
                      <Area type="monotone" dataKey="value" stroke="#177A5E" strokeWidth={2.6} fill="url(#asset-area)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>}
                </div>
                <div className="playback-controls">
                  <button type="button" className="play-button" onClick={() => setIsPlaying(current => !current)} disabled={reducedMotion}>{isPlaying ? <Pause size={15} /> : <Play size={15} />}<span>{isPlaying ? "暫停" : "播放"}</span></button>
                  <input aria-label="重播進度" type="range" min="0" max={maxPlayhead} value={playhead} onChange={event => { setIsPlaying(false); setPlayhead(Number(event.target.value)); }} />
                  <label className="motion-toggle"><input type="checkbox" checked={reducedMotion} onChange={event => setReducedMotion(event.target.checked)} />降低動態效果</label>
                </div>
              </div>
              <div className="event-grid">
                <section><p className="section-kicker">關鍵時點</p><div className="event-list"><div><span>最高水位</span><strong>{dateLabel(data.simulation.metrics.highWaterDate)}</strong></div><div><span>最大回撤谷底</span><strong>{dateLabel(data.simulation.metrics.maxDrawdownDate)}</strong></div><div><span>假設股數（拆股正規化單位）</span><strong>{data.simulation.metrics.sharesPurchased.toLocaleString("zh-TW", { maximumFractionDigits: 4 })}</strong></div></div></section>
                <section><p className="section-kicker">公司行動</p>{data.corporateActions.length ? <div className="action-pills">{data.corporateActions.slice(0, 8).map(action => <span key={`${action.type}-${action.date}`}>{action.date} · {action.label}</span>)}</div> : <p className="muted-copy">所選持有期未收到可用的股利或拆股事件。</p>}</section>
                <section><p className="section-kicker">相對基準</p>{data.benchmark ? <div className="benchmark-result"><strong>{data.benchmark.ticker}</strong><span>{formatPercent(data.benchmark.cumulativeReturn)} 累積報酬</span><small>與資產採用相同日期範圍與回報基準。</small></div> : <p className="muted-copy">{data.benchmarkWarning ?? "沒有指定基準；單一資產結果不代表市場表現。"}</p>}</section>
              </div>
              <details className="transparency-panel" open>
                <summary><span><ShieldCheck size={18} />資料品質與重現資訊</span><span>公開假設與限制</span></summary>
                <div className="transparency-body">
                  <div className="quality-grid"><div><span>資料來源</span><strong>{data.dataQuality.sourceName}</strong></div><div><span>拉取時間</span><strong>{new Date(data.dataQuality.dataPulledAt).toLocaleString("zh-TW")}</strong></div><div><span>交易日對齊</span><strong>{data.dataQuality.alignmentRule}</strong></div><div><span>計算版本</span><strong>{data.dataQuality.calculatorVersion}</strong></div><div><span>資料覆蓋</span><strong>{data.dataQuality.coverageStart} → {data.dataQuality.coverageEnd}</strong></div><div><span>缺失／最大日期差距</span><strong>{data.dataQuality.missingObservationCount} 筆／{data.dataQuality.longestGapDays} 日</strong></div></div>
                  <div className="disclosure-list">{Object.entries(data.disclosures).map(([key, value]) => <div key={key}><span>{key === "historicalCounterfactual" ? "結果性質" : key}</span><p>{key === "historicalCounterfactual" ? "所有數字均為歷史反事實模擬。" : value}</p></div>)}</div>
                </div>
              </details>
              <section className="share-card">
                <div className="share-copy"><p className="section-kicker">03 / 分享故事卡</p><h3>一張保留前提的社群快照。</h3><p>直式故事卡會帶入當前資料時間、來源、計算版本與固定免責聲明，避免終值脫離原始條件流傳。</p><Button type="button" onClick={downloadShareCard} className="download-card"><Download size={16} />下載 SVG 故事卡</Button></div>
                <div className="story-card-preview"><p>HISTORICAL COUNTERFACTUAL</p><h4>如果在 {data.simulation.resolvedPurchaseDate}<br />買入 {data.asset.ticker}</h4><strong>{formatCurrency(data.simulation.metrics.endingValue, currency)}</strong><span>{formatPercent(data.simulation.metrics.cumulativeReturn)} 累積報酬</span><div className="story-sparkline"><svg viewBox="0 0 260 80" preserveAspectRatio="none"><polyline points={data.simulation.points.filter((_, index) => index % Math.max(1, Math.floor(data.simulation.points.length / 35)) === 0).map((point, index, array) => { const values = array.map(item => item.value); const min = Math.min(...values); const max = Math.max(...values); return `${index * (260 / Math.max(1, array.length - 1))},${70 - ((point.value - min) / Math.max(1, max - min)) * 55}`; }).join(" ")} fill="none" stroke="#C4F0D8" strokeWidth="2.5" /></svg></div><small>資料截至 {data.dataQuality.dataAsOf} · {data.dataQuality.calculatorVersion}</small><b>歷史反事實模擬<br />過去績效不代表未來</b></div>
              </section>
            </>
          )}
        </section>
      </section>
      <footer>Historical Investment Visualizer · 本工具僅供研究與分析，不構成個人化財務建議。</footer>
    </main>
  );
}
