import React from "react";
import { CircleHelp, ShieldCheck } from "lucide-react";

export type ResearchGuideItem = {
  label: string;
  example: string;
  why: string;
  impact: string;
  guardrail?: string;
};

export function ResearchFieldGuide({ title, summary, items }: { title: string; summary: string; items: ResearchGuideItem[] }) {
  return <aside className="research-field-guide" aria-label={`${title}的新手操作指引`}>
    <div className="research-field-guide-heading">
      <CircleHelp size={16} aria-hidden="true" />
      <div><p className="section-kicker">Beginner guide / 新手指示</p><h3>{title}</h3></div>
    </div>
    <p className="research-field-guide-summary">{summary}</p>
    <ol>
      {items.map(item => <li key={item.label}>
        <strong>{item.label}</strong>
        <span><b>範例</b>{item.example}</span>
        <p><b>為什麼要填：</b>{item.why}</p>
        <p><b>改動後會怎樣：</b>{item.impact}</p>
        {item.guardrail && <small><ShieldCheck size={12} aria-hidden="true" />{item.guardrail}</small>}
      </li>)}
    </ol>
    <p className="research-field-guide-footnote"><strong>請記得：</strong>這些欄位是在描述可重現的歷史研究假設，不是在預測未來，也不是投資建議。</p>
  </aside>;
}

export function InputGuardrail({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="input-guardrail" role="alert"><ShieldCheck size={14} aria-hidden="true" /><span><strong>送出前請先修正：</strong>{message}</span></p>;
}
