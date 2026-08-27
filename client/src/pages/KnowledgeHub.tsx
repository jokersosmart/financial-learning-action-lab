import React, { useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, BookOpenCheck, ChevronDown, CircleHelp, Compass, Lightbulb, Search, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Link } from "wouter";
import type { KnowledgeCategory } from "@shared/knowledge";
import { knowledgeCapsules, knowledgeCategoryMeta } from "@/content/knowledgeCapsules";
import { FullTextbookLibrary } from "@/components/FullTextbookLibrary";

const categoryOrder: KnowledgeCategory[] = ["money-basics", "risk-and-protection", "investment-research", "macro-observation"];

export default function KnowledgeHub() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<KnowledgeCategory | "all">("all");
  const [openId, setOpenId] = useState<string | null>(knowledgeCapsules[0]?.id ?? null);
  const visibleCapsules = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("zh-TW");
    return knowledgeCapsules.filter(capsule => {
      const searchable = [capsule.title, capsule.eyebrow, capsule.summary, capsule.whyItMatters, capsule.tags.join(" "), ...capsule.keyIdeas.flatMap(idea => [idea.title, idea.body])].join(" ").toLocaleLowerCase("zh-TW");
      return (category === "all" || capsule.category === category) && (!normalized || searchable.includes(normalized));
    });
  }, [category, query]);

  return <main className="knowledge-shell"><header className="knowledge-hero"><div className="knowledge-hero-topline"><Link href="/" className="back-link"><ArrowLeft size={15} />回到研究工作台</Link><span><ShieldCheck size={15} />公開教育・不提供個人化建議</span></div><div className="knowledge-hero-copy"><p className="eyebrow"><BookOpenCheck size={15} /> Knowledge Field Notes</p><h1>把理財問題，<br /><em>拆成能理解的選擇。</em></h1><p>這裡不販售答案，也不承諾結果。每一則錦囊從概念、影響、常見誤解與反思問題開始，幫你知道自己正在問什麼。</p></div></header>
    <section className="knowledge-toolbelt" aria-label="知識錦囊搜尋與分類"><label className="knowledge-search"><Search size={18} /><span className="sr-only">搜尋知識錦囊</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜尋：現金流、回撤、利率、費用…" /></label><div className="knowledge-category-tabs" aria-label="知識分類">{([{ id: "all" as const, label: `全部 ${knowledgeCapsules.length}` }, ...categoryOrder.map(id => ({ id, label: `${knowledgeCategoryMeta[id].label} ${knowledgeCapsules.filter(item => item.category === id).length}` }))]).map(item => <button key={item.id} type="button" className={category === item.id ? "active" : ""} onClick={() => setCategory(item.id)}>{item.label}</button>)}</div></section>
    <section className="knowledge-start" aria-labelledby="knowledge-start-title"><div><p className="section-kicker">FIRST / 不知道從哪裡開始？</p><h2 id="knowledge-start-title">先選一個你想弄清楚的問題。</h2></div><div className="knowledge-question-grid"><button type="button" onClick={() => { setCategory("money-basics"); setQuery("現金流"); }}><Compass size={18} /><span>我的錢目前要去哪裡？</span></button><button type="button" onClick={() => { setCategory("risk-and-protection"); setQuery("風險"); }}><CircleHelp size={18} /><span>哪些承諾讓我壓力最大？</span></button><button type="button" onClick={() => { setCategory("investment-research"); setQuery("假設"); }}><SlidersHorizontal size={18} /><span>我正在研究什麼工具？</span></button></div></section>
    <section className="knowledge-library" aria-live="polite"><div className="knowledge-library-heading"><div><p className="section-kicker">LIBRARY / {category === "all" ? "全部主題" : knowledgeCategoryMeta[category].label}</p><h2>{visibleCapsules.length ? `找到 ${visibleCapsules.length} 則中性知識錦囊` : "沒有相符的錦囊"}</h2></div><p>每則閱讀約 4–6 分鐘；遇到與個人保單、貸款、稅務或重大決策有關的問題，請以正式文件及適格專業意見為準。</p></div>
      {visibleCapsules.length ? <div className="knowledge-capsule-list">{visibleCapsules.map(capsule => { const isOpen = openId === capsule.id; const meta = knowledgeCategoryMeta[capsule.category]; return <article className={`knowledge-capsule ${isOpen ? "is-open" : ""}`} key={capsule.id}><button className="knowledge-capsule-trigger" type="button" onClick={() => setOpenId(isOpen ? null : capsule.id)} aria-expanded={isOpen} aria-controls={`capsule-${capsule.id}`}><span className="knowledge-capsule-number">{meta.order}</span><span className="knowledge-capsule-title"><small>{capsule.eyebrow} · {capsule.level} · {capsule.minutes} 分鐘</small><strong>{capsule.title}</strong><em>{capsule.summary}</em></span><span className="knowledge-capsule-tags">{capsule.tags.map(tag => <i key={tag}>{tag}</i>)}</span><ChevronDown className="knowledge-chevron" size={20} /></button>{isOpen && <div id={`capsule-${capsule.id}`} className="knowledge-capsule-body"><div className="knowledge-why"><Lightbulb size={18} /><div><span>為什麼值得理解</span><p>{capsule.whyItMatters}</p></div></div><div className="knowledge-idea-grid">{capsule.keyIdeas.map((idea, index) => <section key={idea.title}><span>{String(index + 1).padStart(2, "0")}</span><h3>{idea.title}</h3><p>{idea.body}</p></section>)}</div><div className="knowledge-guardrails"><div><span>開始前可以問自己</span><p>{capsule.reflection}</p></div><div><span>常見誤解</span><p>{capsule.commonMistake}</p></div></div>{capsule.action && <Link href={capsule.action.href} className="knowledge-action"><div><small>用研究工具繼續整理假設</small><strong>{capsule.action.label}</strong><p>{capsule.action.description}</p></div><ArrowUpRight size={21} /></Link>}<footer><span>內容狀態：{capsule.evidenceStatus}</span><span>更新：{capsule.updatedAt}</span><p>{capsule.boundary}</p></footer></div>}</article>; })}</div> : <div className="knowledge-empty"><Search size={28} /><h3>換一個詞試試看</h3><p>你可以搜尋「現金流」、「保障」、「假設」、「回撤」或「利率」。</p><button type="button" onClick={() => { setQuery(""); setCategory("all"); }}>清除搜尋與分類</button></div>}</section>
    <FullTextbookLibrary />
    <section className="knowledge-closing"><div><p className="section-kicker">A SMALL NOTE</p><h2>看懂一個概念，<br />不等於必須立刻做決定。</h2></div><div><p>當你準備好時，回到研究工作台，把你自己的時間、規則與限制寫下來，再檢查它在歷史資料中代表什麼。</p><Link href="/selection">從研究範圍開始 <ArrowUpRight size={16} /></Link></div></section>
  </main>;
}
