import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookMarked, CheckCircle2, ChevronDown, Clock3, FileSearch, LoaderCircle, MapPinned, Search, ShieldCheck } from "lucide-react";
import { Link } from "wouter";
import { formatTextbookCharacters, loadTextbook, textbookLibrary, type TextbookId, type TextbookMetadata } from "@/content/textbookLibrary";

type TextbookSection = { id: string; title: string; sourceRange: string; body: string };

function parseTextbookSections(text: string) {
  const chunks = text.split(/(?=<!-- source:)/g).filter(Boolean);
  const sections: TextbookSection[] = [];
  let serial = 0;

  for (const chunk of chunks) {
    const locator = chunk.match(/<!-- source:[^;]+; lines:([^;]+); chunk:(\d+)\/\d+ -->/);
    const sourceRange = locator?.[1] ?? "教材導讀";
    const cleanChunk = chunk
      .replace(/<!--[^>]+-->\s*/g, "")
      .replace(/^來源文件：.+\n來源行號：.+\n工作分段：.+\n?/m, "")
      .trim();
    const parts = cleanChunk.split(/(?=^###\s+)/m).filter(Boolean);
    for (const part of parts) {
      const heading = part.match(/^###\s+(.+)$/m);
      const title = heading?.[1].trim() ?? `校訂段落 ${String(serial + 1).padStart(2, "0")}`;
      const body = heading ? part.replace(/^###\s+.+\n?/, "").trim() : part;
      if (!body) continue;
      serial += 1;
      sections.push({ id: `textbook-section-${serial}`, title, sourceRange, body });
    }
  }
  return sections;
}

function findHighlight(text: string, query: string) {
  if (!query.trim()) return text;
  const index = text.toLocaleLowerCase("zh-TW").indexOf(query.trim().toLocaleLowerCase("zh-TW"));
  if (index < 0) return text;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + query.trim().length)}</mark>{text.slice(index + query.trim().length)}</>;
}

function TextbookPlan({ textbook }: { textbook: TextbookMetadata }) {
  return <section className="textbook-plan" aria-labelledby={`plan-${textbook.id}`}>
    <div className="textbook-section-heading"><div><p className="section-kicker">READING MAP / {textbook.number}</p><h3 id={`plan-${textbook.id}`}>建議分段閱讀規劃</h3></div><span><Clock3 size={16} />{textbook.estimatedHours}</span></div>
    <p className="textbook-plan-intro">這是依全文長度與主題密度安排的閱讀節奏，不代表需要在期限內完成；每次讀完後先停下來檢查原文的前提與未知，而不是急著將任何數字套用到自己身上。</p>
    <ol className="textbook-plan-list">{textbook.readingPlan.map((stage, index) => <li key={stage.label}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{stage.label} · 約 {stage.minutes} 分鐘</strong><p>{stage.goal}</p><small>聚焦：{stage.focus}</small></div></li>)}</ol>
    <div className="textbook-checks"><strong><CheckCircle2 size={16} />閱讀後可自我檢查</strong>{textbook.selfChecks.map(check => <p key={check}>□ {check}</p>)}</div>
  </section>;
}

export function FullTextbookLibrary() {
  const [selectedId, setSelectedId] = useState<TextbookId>("source-1");
  const [textbookText, setTextbookText] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllSections, setShowAllSections] = useState(false);
  const selected = textbookLibrary.find(item => item.id === selectedId) ?? textbookLibrary[0];

  useEffect(() => {
    let active = true;
    setTextbookText(null);
    setLoadError(null);
    setSearchQuery("");
    setShowAllSections(false);
    loadTextbook(selectedId).then(text => {
      if (active) setTextbookText(text);
    }).catch(() => {
      if (active) setLoadError("完整教材暫時無法載入；請重新整理後再試。內容不會改為摘要或以其他資料替代。");
    });
    return () => { active = false; };
  }, [selectedId]);

  const sections = useMemo(() => textbookText ? parseTextbookSections(textbookText) : [], [textbookText]);
  const visibleSections = useMemo(() => {
    const normalized = searchQuery.trim().toLocaleLowerCase("zh-TW");
    if (!normalized) return sections;
    return sections.filter(section => `${section.title}\n${section.body}`.toLocaleLowerCase("zh-TW").includes(normalized));
  }, [searchQuery, sections]);

  return <section className="textbook-library" aria-labelledby="textbook-library-title">
    <header className="textbook-library-hero"><div><p className="section-kicker">COMPLETE TEXTBOOKS / 校訂全文</p><h2 id="textbook-library-title">三份教材，<em>逐段完整閱讀。</em></h2><p>這一層保留使用者提供教材中所有可辨識文字的校訂版，不以摘要取代原文。明確的語音辨識錯字、斷句與同音誤寫已校正；無法可靠判定的地方會保留並標示 <mark>待核對</mark>。</p></div><div className="textbook-library-boundary"><ShieldCheck size={22} /><div><strong>完整保留 ≠ 網站背書</strong><p>原文中出現的名稱、案例、數字與主張只作教材脈絡保存；請以其來源行號及正式資料重新核對，不將其視為現在的事實、推薦或獲利承諾。</p></div></div></header>

    <div className="textbook-selector" role="tablist" aria-label="選擇完整教材">{textbookLibrary.map(textbook => <button type="button" role="tab" aria-selected={selectedId === textbook.id} key={textbook.id} className={selectedId === textbook.id ? "is-selected" : ""} onClick={() => setSelectedId(textbook.id)}><span>{textbook.number}</span><strong>{textbook.title}</strong><small>{textbook.estimatedHours} · {formatTextbookCharacters(textbook.characterCount)} 字</small></button>)}</div>

    <div className="textbook-overview"><div><p className="section-kicker">{selected.number} / 完整教材總覽</p><h3>{selected.title}</h3><p>{selected.subtitle}</p><p className="textbook-summary">{selected.summary}</p><div className="textbook-topic-tags">{selected.topics.map(topic => <span key={topic}>{topic}</span>)}</div></div><dl><div><dt>校訂本文</dt><dd>{formatTextbookCharacters(selected.characterCount)} 字</dd></div><div><dt>原文行數</dt><dd>{formatTextbookCharacters(selected.sourceLines)} 行</dd></div><div><dt>可追溯分段</dt><dd>{selected.correctionChunks} 段</dd></div><div><dt>原始檔案</dt><dd>{selected.sourceFile}</dd></div></dl></div>

    <section className="textbook-highlights" aria-labelledby={`highlights-${selected.id}`}><div className="textbook-section-heading"><div><p className="section-kicker">CONTENT HIGHLIGHTS / 中性導讀</p><h3 id={`highlights-${selected.id}`}>這本教材主要在談什麼？</h3></div></div><div>{selected.highlights.map((highlight, index) => <article key={highlight.title}><span>{String(index + 1).padStart(2, "0")}</span><h4>{highlight.title}</h4><p>{highlight.body}</p></article>)}</div></section>

    <TextbookPlan textbook={selected} />

    <section className="textbook-reader" aria-labelledby={`reader-${selected.id}`}>
      <div className="textbook-reader-heading"><div><p className="section-kicker">FULL TEXT / 校訂全文</p><h3 id={`reader-${selected.id}`}>{selected.title}</h3><p>章節標題與段落保留原始校訂順序。每段開頭會標出對應的來源行號，便於回到原稿核對。</p></div><div className="textbook-reader-actions"><label><Search size={16} /><span className="sr-only">搜尋目前教材全文</span><input value={searchQuery} onChange={event => setSearchQuery(event.target.value)} placeholder="搜尋本教材全文" /></label>{sections.length > 0 && <button type="button" onClick={() => setShowAllSections(value => !value)}>{showAllSections ? "收合全文" : `展開全部 ${sections.length} 段`}<ChevronDown size={16} className={showAllSections ? "is-up" : ""} /></button>}</div></div>
      {textbookText === null && !loadError && <div className="textbook-loading"><LoaderCircle size={22} />正在讀取完整校訂教材…</div>}
      {loadError && <div className="textbook-load-error" role="alert"><AlertTriangle size={20} />{loadError}</div>}
      {textbookText !== null && <><aside className="textbook-reader-notice"><FileSearch size={18} /><p>找到 {visibleSections.length}/{sections.length} 段。搜尋只協助定位，不會刪除或改寫教材全文。</p></aside><div className="textbook-sections">{visibleSections.map((section, index) => <details key={section.id} className="textbook-section" open={showAllSections || Boolean(searchQuery.trim())}><summary><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{section.title}</strong><small>來源行號：{section.sourceRange}</small></div><ChevronDown size={18} /></summary><div className="textbook-section-copy">{findHighlight(section.body, searchQuery)}</div></details>)}</div>{visibleSections.length === 0 && <div className="textbook-no-match"><Search size={22} /><strong>本教材沒有相符段落</strong><p>請換一個概念詞，或清除搜尋以回到完整校訂本文。</p><button type="button" onClick={() => setSearchQuery("")}>清除搜尋</button></div>}</>}
    </section>

    <footer className="textbook-library-closing"><MapPinned size={22} /><div><strong>讀完一段後，回到你正在研究的問題。</strong><p>完整教材提供概念與脈絡；工作台則協助你清楚寫下假設、日期、成本、風險和未知。兩者都不是行動指令。</p></div><Link href="/selection">回到研究入口</Link></footer>
  </section>;
}
