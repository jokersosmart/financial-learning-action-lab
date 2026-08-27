export const knowledgeCategories = ["money-basics", "risk-and-protection", "investment-research", "macro-observation"] as const;
export type KnowledgeCategory = (typeof knowledgeCategories)[number];
export type KnowledgeLevel = "入門" | "基礎" | "延伸";
export type KnowledgeEvidenceStatus = "概念整理" | "待另行查證";

export type KnowledgeAction = {
  label: string;
  href: "/" | "/selection" | "/strategy" | "/contributions" | "/advisor";
  description: string;
};

export type KnowledgeCapsule = {
  id: string;
  category: KnowledgeCategory;
  title: string;
  eyebrow: string;
  level: KnowledgeLevel;
  minutes: number;
  summary: string;
  whyItMatters: string;
  keyIdeas: Array<{ title: string; body: string }>;
  reflection: string;
  commonMistake: string;
  action?: KnowledgeAction;
  tags: string[];
  evidenceStatus: KnowledgeEvidenceStatus;
  updatedAt: string;
  boundary: string;
};
