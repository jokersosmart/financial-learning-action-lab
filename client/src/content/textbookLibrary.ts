export type TextbookId = "source-1" | "source-2" | "source-3";

export type TextbookPlanStage = {
  label: string;
  minutes: number;
  goal: string;
  focus: string;
};

export type TextbookHighlight = {
  title: string;
  body: string;
};

export type TextbookMetadata = {
  id: TextbookId;
  number: string;
  title: string;
  subtitle: string;
  sourceFile: string;
  sourceLines: number;
  characterCount: number;
  correctionChunks: number;
  estimatedHours: string;
  summary: string;
  topics: string[];
  highlights: TextbookHighlight[];
  readingPlan: TextbookPlanStage[];
  selfChecks: string[];
};

export const textbookLibrary: TextbookMetadata[] = [
  {
    id: "source-1",
    number: "教材 01",
    title: "日常理財與人生規劃",
    subtitle: "從現金流、信用與保障，到長期規劃的完整校訂教材",
    sourceFile: "pasted_content.txt",
    sourceLines: 1210,
    characterCount: 131491,
    correctionChunks: 21,
    estimatedHours: "約 9–11 小時",
    summary: "涵蓋日常金流、帳戶分流、債務、保障、退休、稅務、住居與時間管理。建議將每一章視為理解自身限制的問題，而非固定比例或立即行動清單。",
    topics: ["現金流", "信用與債務", "風險與保障", "退休", "稅務", "住居"],
    highlights: [
      { title: "現金流與帳戶分流", body: "從收入、支出與緊急準備切入，提醒讀者先界定用途與可承受限制。" },
      { title: "信用、消費與債務", body: "以信用卡與負債案例說明成本、還款順序與壓力管理；數字與方法均保留為原文脈絡。" },
      { title: "保障與家庭協作", body: "涵蓋風險轉嫁、家庭金錢溝通與教育準備，適合用來列出仍待釐清的責任與文件。" },
      { title: "長期規劃的假設", body: "退休、稅務與住居章節呈現多個試算與案例；閱讀時應先辨識其日期、制度與個人條件。" },
    ],
    readingPlan: [
      { label: "第 1 次閱讀", minutes: 55, goal: "辨識收支與帳戶分流的概念", focus: "行動清單、帳戶設置、緊急備用金" },
      { label: "第 2 次閱讀", minutes: 60, goal: "理解消費、信用與債務的限制", focus: "生活帳戶、記帳、信用卡、還款順序" },
      { label: "第 3 次閱讀", minutes: 75, goal: "區分風險準備與金融商品", focus: "人身風險、財產風險、制度保障" },
      { label: "第 4 次閱讀", minutes: 90, goal: "拆解投資、退休與稅務原理", focus: "複利示例、配置、退休、稅務原文主張" },
      { label: "第 5 次閱讀", minutes: 80, goal: "釐清家庭、住居與生涯假設", focus: "家庭協作、住居規劃、人生案例" },
      { label: "第 6 次閱讀", minutes: 70, goal: "回看原文案例與待核對處", focus: "時間管理、選擇方法、校訂標記與自我檢查" },
    ],
    selfChecks: ["我能否分別說明現金流、信用、保障與投資在問題上的角色？", "哪些比例或試算只是原文特定情境，而非我的通用答案？", "哪些待核對或原文主張需要回到正式文件確認？"],
  },
  {
    id: "source-2",
    number: "教材 02",
    title: "投資工具、資產配置與風險觀察",
    subtitle: "由估值、工具、保障到資產配置的完整校訂教材",
    sourceFile: "pasted_content_2.txt",
    sourceLines: 1563,
    characterCount: 267339,
    correctionChunks: 40,
    estimatedHours: "約 17–20 小時",
    summary: "討論投資工具、估值名詞、債券、總經指標、保障、住居與長期財務目標。個別代號、比率、案例與名稱屬原文內容，不代表網站的選擇、預測或推薦。",
    topics: ["估值名詞", "投資工具", "債券", "總經指標", "資產配置", "長期目標"],
    highlights: [
      { title: "工具結構與篩選語言", body: "前段整理多種金融工具、篩選指標與案例，適合先把名詞與原文判斷條件分開閱讀。" },
      { title: "估值、配發與債券", body: "全文討論收益、價格、權益、配發、利率與債券關係；每一指標都需要資料日期與計算定義。" },
      { title: "總經與資產影響", body: "以景氣、通膨、利率等主題連結資產市場；其關係是教材觀察框架，不是結果保證。" },
      { title: "保障、住居與配置", body: "後段延伸至風險、住居、配置與長期目標，提醒先檢查現金流、責任、成本與未知。" },
    ],
    readingPlan: [
      { label: "第 1–2 次閱讀", minutes: 110, goal: "先建立問題與名詞地圖", focus: "原文摘要、工具分類、學習框架" },
      { label: "第 3–5 次閱讀", minutes: 180, goal: "理解估值名詞的定義與限制", focus: "收益、價格、權益、配發等原文術語" },
      { label: "第 6–8 次閱讀", minutes: 170, goal: "區分不同工具的結構和風險", focus: "集合型工具、債券、費用與流動性" },
      { label: "第 9–11 次閱讀", minutes: 165, goal: "建立總經與利率的觀察順序", focus: "景氣、通膨、利率、資料時間點" },
      { label: "第 12–15 次閱讀", minutes: 200, goal: "回看保障、住居和配置的前提", focus: "風險轉嫁、負債、配置、現金流" },
      { label: "第 16–18 次閱讀", minutes: 155, goal: "整理原文案例與待核對語句", focus: "長期目標、原文實體、校訂紀錄" },
    ],
    selfChecks: ["我能否把名詞定義、原文案例和自己的問題分開？", "我是否知道資料日期、成本、稅務與流動性會影響什麼？", "哪些內容需要使用正式公開文件再次核對？"],
  },
  {
    id: "source-3",
    number: "教材 03",
    title: "總體經濟與資產市場觀察",
    subtitle: "由貨幣、利率、循環到跨市場觀察的完整校訂教材",
    sourceFile: "pasted_content_3.txt",
    sourceLines: 975,
    characterCount: 197133,
    correctionChunks: 29,
    estimatedHours: "約 13–16 小時",
    summary: "說明貨幣、央行、通膨、就業、債券、外匯、房地產與景氣循環。涉及機構、歷史人物、個別公司及特定年度的內容，均保留為原文教材並標示未經獨立驗證。",
    topics: ["貨幣", "利率", "通膨", "就業", "債券", "外匯", "景氣循環"],
    highlights: [
      { title: "貨幣體系與政策工具", body: "由總經背景、金融體系與政策工具開始，建立理解利率訊號前所需的基本脈絡。" },
      { title: "資料與經濟循環", body: "就業、通膨與景氣循環段落說明多種觀察角度；單一數據不等於唯一因果。" },
      { title: "債券、殖利率與評價", body: "以價格、殖利率曲線、折現與股債關係串連資產市場，適合搭配來源日期檢查。" },
      { title: "外匯、房市與展望", body: "最後延伸至匯率、房地產、泡沫與特定時間點展望；原文判斷須與最新正式資料分開看待。" },
    ],
    readingPlan: [
      { label: "第 1–2 次閱讀", minutes: 115, goal: "建立貨幣與央行的基本模型", focus: "總經起源、金融體系、政策工具" },
      { label: "第 3–5 次閱讀", minutes: 185, goal: "理解資料、通膨與循環的關係", focus: "就業、通膨、製造與服務循環" },
      { label: "第 6–9 次閱讀", minutes: 230, goal: "拆解利率如何進入資產價格", focus: "債券、殖利率曲線、折現、股債關係" },
      { label: "第 10–12 次閱讀", minutes: 175, goal: "比較外匯與住居的觀察角度", focus: "匯率、跨國案例、房地產指標" },
      { label: "第 13–16 次閱讀", minutes: 180, goal: "檢查預測與歷史案例的時間邊界", focus: "泡沫、政治、展望、待核對標記" },
    ],
    selfChecks: ["我能否說明資料變動與市場結果不是單一因果？", "哪些句子是原文的時間點判斷，而不是現在的結論？", "我是否能在研究工作台中明確寫下資料日期與未知條件？"],
  },
];

const textbookLoaders: Record<TextbookId, () => Promise<string>> = {
  "source-1": () => import("./full-textbooks/source-1.md?raw").then(module => module.default),
  "source-2": () => import("./full-textbooks/source-2.md?raw").then(module => module.default),
  "source-3": () => import("./full-textbooks/source-3.md?raw").then(module => module.default),
};

export function loadTextbook(id: TextbookId) {
  return textbookLoaders[id]();
}

export function formatTextbookCharacters(count: number) {
  return new Intl.NumberFormat("zh-TW").format(count);
}
