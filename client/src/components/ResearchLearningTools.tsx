import React, { useMemo, useState } from "react";
import { BookMarked, Check, ChevronLeft, ChevronRight, CircleHelp, GitCompareArrows, Lightbulb, LogIn, PlayCircle, Save, ShieldCheck, Trash2 } from "lucide-react";
import { startLogin } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { trpc } from "@/lib/trpc";

export const researchWorkspaceKeys = ["scenario", "strategy", "contribution", "advisor", "selection"] as const;
export type ResearchWorkspaceKey = (typeof researchWorkspaceKeys)[number];

export type LearningStep = {
  title: string;
  description: string;
  hint: string;
};

export type FieldLesson = {
  title: string;
  example: string;
  why: string;
  impact: string;
  limit: string;
};

const TOUR_STORAGE_PREFIX = "historical-investment-tour:";

function readTourCompleted(workspace: ResearchWorkspaceKey) {
  try {
    return localStorage.getItem(`${TOUR_STORAGE_PREFIX}${workspace}`) === "complete";
  } catch {
    return false;
  }
}

function persistTourCompleted(workspace: ResearchWorkspaceKey) {
  try {
    localStorage.setItem(`${TOUR_STORAGE_PREFIX}${workspace}`, "complete");
  } catch {
    // The tour remains usable if browser privacy settings prevent persistence.
  }
}

export function FieldLabel({ title, lesson }: { title: string; lesson: FieldLesson }) {
  const [open, setOpen] = useState(false);
  return <>
    <span className="guided-field-label"><span>{title}</span><button type="button" className="field-lesson-trigger" aria-label={`了解${title}`} onClick={() => setOpen(true)}><CircleHelp size={15} aria-hidden="true" /></button></span>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="field-lesson-dialog">
        <DialogHeader><p className="section-kicker">FIELD LESSON / 欄位教學</p><DialogTitle>{lesson.title}</DialogTitle><DialogDescription>先理解數字在研究問題中的角色，再決定是否調整。</DialogDescription></DialogHeader>
        <div className="field-lesson-visual" role="img" aria-label={`${lesson.title}的概念示意，不含市場資料`}>
          <span>輸入</span><i /><span>假設</span><i /><span>歷史解讀</span>
        </div>
        <dl className="field-lesson-details">
          <div><dt>教學範例</dt><dd>{lesson.example}</dd></div>
          <div><dt>為什麼要填</dt><dd>{lesson.why}</dd></div>
          <div><dt>改動後會怎樣</dt><dd>{lesson.impact}</dd></div>
          <div className="field-lesson-limit"><dt><ShieldCheck size={14} aria-hidden="true" />限制</dt><dd>{lesson.limit}</dd></div>
        </dl>
        <DialogFooter><Button type="button" onClick={() => setOpen(false)}>知道了，回到設定</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

export function WorkspaceOnboardingTour({ workspace, workspaceTitle, steps, onLoadExample }: { workspace: ResearchWorkspaceKey; workspaceTitle: string; steps: LearningStep[]; onLoadExample?: () => void }) {
  const [open, setOpen] = useState(() => !readTourCompleted(workspace));
  const [step, setStep] = useState(0);
  const active = steps[step] ?? steps[0];
  const isFinal = step >= steps.length - 1;

  const finish = () => {
    persistTourCompleted(workspace);
    setOpen(false);
    setStep(0);
  };

  if (!active) return null;
  return <>
    <button type="button" className="onboarding-replay" onClick={() => { setStep(0); setOpen(true); }}><PlayCircle size={15} aria-hidden="true" />新手導覽</button>
    <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen) finish(); else setOpen(true); }}>
      <DialogContent className="onboarding-dialog" aria-describedby="onboarding-description">
        <DialogHeader><p className="section-kicker">FIRST RESEARCH / {String(step + 1).padStart(2, "0")} OF {String(steps.length).padStart(2, "0")}</p><DialogTitle>{workspaceTitle}：{active.title}</DialogTitle><DialogDescription id="onboarding-description">{active.description}</DialogDescription></DialogHeader>
        <div className="onboarding-progress" aria-label={`導覽進度 ${step + 1} / ${steps.length}`}><span style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
        <div className="onboarding-hint"><Lightbulb size={17} aria-hidden="true" /><p>{active.hint}</p></div>
        {step === 0 && onLoadExample && <Button type="button" variant="outline" className="onboarding-example" onClick={onLoadExample}>先載入本頁教學範例</Button>}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={finish}>略過導覽</Button>
          {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(current => Math.max(0, current - 1))}><ChevronLeft size={16} aria-hidden="true" />上一步</Button>}
          <Button type="button" onClick={() => isFinal ? finish() : setStep(current => current + 1)}>{isFinal ? <><Check size={16} aria-hidden="true" />完成導覽</> : <>下一步<ChevronRight size={16} aria-hidden="true" /></>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

type NoteValue = unknown;

export type ResearchNoteField = {
  key: string;
  label: string;
  format?: (value: NoteValue) => string;
};

function safeParseSettings(value: string): Record<string, NoteValue> | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, NoteValue> : null;
  } catch {
    return null;
  }
}

function renderNoteValue(value: NoteValue, format?: (value: NoteValue) => string) {
  if (format) return format(value);
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "object") return Array.isArray(value) ? value.join("、") : "已保存複合設定";
  return String(value);
}

export function ResearchNotebook({ workspace, settings, onApplySettings, fields }: { workspace: ResearchWorkspaceKey; settings: object; onApplySettings: (settings: Record<string, NoteValue>) => void; fields: ResearchNoteField[] }) {
  const { isAuthenticated, loading } = useAuth();
  const utils = trpc.useUtils();
  const notesQuery = trpc.researchNotes.list.useQuery({ workspace }, { enabled: isAuthenticated, retry: false, refetchOnWindowFocus: false });
  const createMutation = trpc.researchNotes.create.useMutation({ onSuccess: () => utils.researchNotes.list.invalidate({ workspace }) });
  const removeMutation = trpc.researchNotes.remove.useMutation({ onSuccess: () => utils.researchNotes.list.invalidate({ workspace }) });
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [pendingRemoveId, setPendingRemoveId] = useState<number | null>(null);
  const notes = notesQuery.data ?? [];
  const comparedNotes = useMemo(() => notes.filter(note => compareIds.includes(note.id)).slice(0, 2), [compareIds, notes]);

  const save = async () => {
    if (!title.trim()) { setMessage("請先輸入筆記名稱，再保存這組假設。"); return; }
    try {
      await createMutation.mutateAsync({ workspace, title: title.trim(), settingsJson: JSON.stringify(settings) });
      setTitle("");
      setMessage("已保存這組研究假設；載入筆記不會自動執行回測。 ");
    } catch {
      setMessage("暫時無法保存筆記，請確認登入狀態後再試。 ");
    }
  };

  const toggleCompare = (id: number) => {
    setCompareIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id].slice(-2));
  };

  const remove = async () => {
    if (pendingRemoveId === null) return;
    try {
      await removeMutation.mutateAsync({ id: pendingRemoveId });
      setCompareIds(current => current.filter(id => id !== pendingRemoveId));
      setMessage("研究筆記已刪除。 ");
    } catch {
      setMessage("目前無法刪除這筆筆記，請稍後再試。 ");
    } finally {
      setPendingRemoveId(null);
    }
  };

  return <section className="research-notebook" aria-label="研究筆記">
    <div className="research-notebook-heading"><div><p className="section-kicker">RESEARCH NOTES / 假設筆記</p><h3>保存這一組假設，<br />而不是保存一個結論。</h3><p>筆記只保存目前的設定，載入後仍需由你確認是否執行研究。</p></div><BookMarked size={30} aria-hidden="true" /></div>
    {!isAuthenticated && !loading ? <div className="notebook-signin"><p><ShieldCheck size={15} aria-hidden="true" />登入後可把不同工作台的假設保存到你的帳號；不保存市場資料、績效或交易建議。</p><Button type="button" variant="outline" onClick={startLogin}><LogIn size={16} aria-hidden="true" />登入以儲存筆記</Button></div> : <>
      <div className="notebook-save-row"><label><span>筆記名稱</span><input aria-label="研究筆記名稱" maxLength={100} value={title} onChange={event => setTitle(event.target.value)} placeholder="例如：長期持有／低成本假設" /><small>{title.length} / 100</small></label><Button type="button" disabled={createMutation.isPending || !title.trim()} onClick={save}>{createMutation.isPending ? "正在保存…" : <><Save size={16} aria-hidden="true" />儲存這組假設</>}</Button></div>
      {message && <p className="notebook-message" role="status">{message}</p>}
      {notesQuery.isLoading ? <p className="notebook-loading">正在讀取你的研究筆記…</p> : notesQuery.error ? <p className="input-guardrail" role="alert"><ShieldCheck size={14} aria-hidden="true" />暫時無法讀取筆記；不會影響目前的研究設定。</p> : notes.length === 0 ? <p className="notebook-empty">尚未保存筆記。先完成一組你願意重現的假設，再為它命名。</p> : <div className="notebook-list">{notes.map(note => {
        const parsed = safeParseSettings(note.settingsJson);
        return <article key={note.id} className="notebook-note"><div><strong>{note.title}</strong><small>更新於 {new Date(note.updatedAt).toLocaleString("zh-TW")}</small></div><div className="notebook-note-actions"><Button type="button" variant="outline" size="sm" disabled={!parsed} onClick={() => { if (parsed) { onApplySettings(parsed); setMessage(`已載入「${note.title}」；尚未自動執行研究。`); } }}>載入</Button><button type="button" className={compareIds.includes(note.id) ? "note-compare active" : "note-compare"} onClick={() => toggleCompare(note.id)} aria-pressed={compareIds.includes(note.id)}><GitCompareArrows size={15} aria-hidden="true" />比較</button><button type="button" className="note-remove" onClick={() => setPendingRemoveId(note.id)} aria-label={`刪除研究筆記 ${note.title}`}><Trash2 size={15} aria-hidden="true" /></button></div></article>;
      })}</div>}
      {comparedNotes.length === 2 && <NoteComparison notes={comparedNotes.map(note => ({ id: note.id, title: note.title, settings: safeParseSettings(note.settingsJson) }))} fields={fields} onClose={() => setCompareIds([])} />}
    </>}
    <AlertDialog open={pendingRemoveId !== null} onOpenChange={open => { if (!open) setPendingRemoveId(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>刪除這組研究筆記？</AlertDialogTitle><AlertDialogDescription>刪除後無法復原，但不會影響已執行的研究或其他筆記。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>保留筆記</AlertDialogCancel><AlertDialogAction onClick={remove}>刪除筆記</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}

function NoteComparison({ notes, fields, onClose }: { notes: Array<{ id: number; title: string; settings: Record<string, NoteValue> | null }>; fields: ResearchNoteField[]; onClose: () => void }) {
  const [first, second] = notes;
  if (!first || !second || !first.settings || !second.settings) return null;
  return <section className="note-comparison" aria-label="兩組研究假設比較"><div><p className="section-kicker">NOTE COMPARISON / 假設比較</p><h4>比較設定差異，<br />不是比較哪個答案比較好。</h4></div><button type="button" className="note-comparison-close" onClick={onClose}>結束比較</button><div className="note-comparison-grid"><div className="note-comparison-head"><span>欄位</span><strong>{first.title}</strong><strong>{second.title}</strong></div>{fields.map(field => { const left = renderNoteValue(first.settings?.[field.key], field.format); const right = renderNoteValue(second.settings?.[field.key], field.format); const differs = left !== right; return <div className={differs ? "note-comparison-row differs" : "note-comparison-row"} key={field.key}><span>{field.label}</span><strong>{left}</strong><strong>{right}</strong><small>{differs ? "設定不同" : "相同"}</small></div>; })}</div></section>;
}
