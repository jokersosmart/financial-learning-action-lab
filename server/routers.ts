import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { createSimulationPreview } from "./simulationEngine";
import { createStrategyPreview } from "./strategyEngine";
import { createContributionPreview } from "./contributionEngine";
import { createAdvisorPreview } from "./advisorEngine";
import { assistSelection, screenCandidates } from "./selectionEngine";
import { createResearchNote, listResearchNotes, removeResearchNote, researchWorkspaces, updateResearchNote } from "./db";

const simulationInputSchema = z.object({
  ticker: z.string().trim().min(1).max(16).transform(value => value.toUpperCase()),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  initialAmount: z.number().finite().positive().max(1_000_000_000),
  investmentCurrency: z.string().trim().length(3).transform(value => value.toUpperCase()),
  returnBasis: z.enum(["price", "total_return"]),
  benchmarkTicker: z.string().trim().max(16).optional(),
  transactionCostBps: z.number().finite().min(0).max(10_000),
  allowFractionalShares: z.boolean(),
});

const strategyInputSchema = z.object({
  universeTickers: z.array(z.string().trim().min(1).max(16).transform(value => value.toUpperCase())).min(1).max(5),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  initialAmount: z.number().finite().positive().max(1_000_000_000),
  investmentCurrency: z.string().trim().length(3).transform(value => value.toUpperCase()),
  returnBasis: z.enum(["price", "total_return"]),
  benchmarkTicker: z.string().trim().min(1).max(16).transform(value => value.toUpperCase()),
  momentumLookback: z.number().int().min(20).max(252),
  shortMaWindow: z.number().int().min(5).max(120),
  longMaWindow: z.number().int().min(20).max(252),
  rebalanceFrequency: z.enum(["monthly", "quarterly"]),
  exitRule: z.enum(["short_ma", "rebalance_only"]),
  transactionCostBps: z.number().finite().min(0).max(500),
}).refine(input => input.shortMaWindow < input.longMaWindow, { message: "短期均線必須小於長期均線。", path: ["shortMaWindow"] });

const contributionInputSchema = z.object({
  ticker: z.string().trim().min(1).max(16).transform(value => value.toUpperCase()),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  initialAmount: z.number().finite().positive().max(1_000_000_000),
  contributionMode: z.enum(["lump_sum", "dca", "event"]),
  contributionAmount: z.number().finite().min(0).max(1_000_000_000),
  dcaFrequency: z.enum(["monthly", "quarterly"]),
  dcaPeriods: z.number().int().min(1).max(600),
  eventRule: z.enum(["drawdown", "sma_cross", "specified_dates"]),
  eventThresholdPct: z.number().finite().min(0.01).max(0.95),
  eventWindow: z.number().int().min(5).max(252),
  eventDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(50),
  maxEventContributions: z.number().int().min(1).max(100),
  cooldownTradingDays: z.number().int().min(0).max(252),
  investmentCurrency: z.string().trim().length(3).transform(value => value.toUpperCase()),
  returnBasis: z.enum(["price", "total_return"]),
  transactionCostBps: z.number().finite().min(0).max(10_000),
  allowFractionalShares: z.boolean(),
});

const advisorInputSchema = z.object({
  ticker: z.string().trim().min(1).max(16).transform(value => value.toUpperCase()),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  initialAmount: z.number().finite().positive().max(1_000_000_000),
  investmentCurrency: z.string().trim().length(3).transform(value => value.toUpperCase()),
  returnBasis: z.enum(["price", "total_return"]),
  transactionCostBps: z.number().finite().min(0).max(10_000),
  allowFractionalShares: z.boolean(),
  profile: z.object({
    capitalPurpose: z.enum(["long_term", "education", "home", "emergency", "other"]),
    holdingHorizon: z.enum(["under_1y", "one_to_three", "three_to_seven", "over_7y"]),
    maxTolerableDrawdownPct: z.number().finite().min(0.05).max(0.8),
    riskPerTradePct: z.number().finite().min(0.001).max(0.2),
    capitalBudget: z.number().finite().positive().max(1_000_000_000),
  }),
  strategyName: z.string().trim().min(1).max(100),
  strategyVersion: z.string().trim().min(1).max(32),
  entryRule: z.enum(["immediate", "drawdown", "sma_cross"]),
  entryWindow: z.number().int().min(5).max(252),
  entryThresholdPct: z.number().finite().min(0.01).max(0.95),
  addOnThresholdPct: z.number().finite().min(0.01).max(0.95).nullable(),
  addOnMaxCount: z.number().int().min(0).max(20),
  addOnCooldownTradingDays: z.number().int().min(0).max(252),
  addOnAmount: z.number().finite().min(0).max(1_000_000_000),
  fixedStopLossPct: z.number().finite().min(0.01).max(0.95).nullable(),
  fixedTakeProfitPct: z.number().finite().min(0.01).max(10).nullable(),
  trailingStopPct: z.number().finite().min(0.01).max(0.95).nullable(),
  maxHoldingTradingDays: z.number().int().min(1).max(2520).nullable(),
  exitPriority: z.array(z.enum(["stop_loss", "trailing_stop", "take_profit", "time_stop"])).min(1).max(4),
}).refine(input => new Set(input.exitPriority).size === input.exitPriority.length, { message: "出場優先順序不得重複。", path: ["exitPriority"] }).refine(input => input.profile.capitalBudget >= input.initialAmount, { message: "資金總預算不得小於首筆投入。", path: ["profile", "capitalBudget"] });

const selectionMarketSchema = z.enum(["us", "tw", "hk"]);
const selectionInstrumentSchema = z.enum(["stock", "stock_futures", "futures"]);
const selectionFiltersSchema = z.object({
  minMomentumPct: z.number().finite().min(-0.99).max(10),
  requireAboveLongMa: z.boolean(),
  minAverageVolume: z.number().finite().min(0).max(10_000_000_000),
  maxCandidates: z.number().int().min(1).max(10),
});

const researchWorkspaceSchema = z.enum(researchWorkspaces);
const researchNoteDetailsSchema = z.object({
  title: z.string().trim().min(1, "請為這組研究假設命名。").max(100),
  settingsJson: z.string().min(2).max(12_000),
});

function validateResearchSettings(input: { settingsJson: string }, context: z.RefinementCtx) {
  try {
    const parsed = JSON.parse(input.settingsJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      context.addIssue({ code: "custom", message: "研究設定必須是可序列化的物件。", path: ["settingsJson"] });
    }
  } catch {
    context.addIssue({ code: "custom", message: "研究設定格式無法讀取，請重新載入後再儲存。", path: ["settingsJson"] });
  }
}

const researchNotePayloadSchema = researchNoteDetailsSchema.extend({ workspace: researchWorkspaceSchema }).superRefine(validateResearchSettings);
const researchNoteUpdateSchema = researchNoteDetailsSchema.extend({ id: z.number().int().positive() }).superRefine(validateResearchSettings);

function translateSimulationError(error: unknown) {
  const message = error instanceof Error ? error.message : "UNKNOWN";
  if (message === "OUT_OF_RANGE") return new Error("輸入日期晚於可取得的歷史資料範圍，無法建立可信模擬。");
  if (message === "NO_TRADING_DATA") return new Error("找不到可用的日線交易資料，請確認股票代號、市場或日期範圍。");
  if (message === "MISSING_ENTRY_PRICE") return new Error("買入日缺少可用收盤價，系統不會以估計值替代。");
  if (message === "INSUFFICIENT_CAPITAL") return new Error("以目前金額、交易成本與整股規則無法買入 1 股；可開啟零股假設或提高金額。");
  if (message === "CURRENCY_CONVERSION_REQUIRED") {
    const quoteCurrency = (error as Error & { quoteCurrency?: string }).quoteCurrency;
    return new Error(`投入幣別與報價幣別不一致（報價幣別：${quoteCurrency ?? "未知"}）。目前未接入可驗證的歷史匯率序列，系統不會自行換算。`);
  }
  if (message === "FUTURES_CONTRACT_SPEC_REQUIRED") return new Error("期貨金額型模擬需要可驗證的合約乘數、保證金、到期與展期方法；目前只允許在具備這些規格後計算，避免把連續價格誤當作現貨投資。" );
  return new Error("目前無法取得完整且可驗證的市場資料；請稍後重試或更換代號。");
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  simulation: router({
    preview: publicProcedure.input(simulationInputSchema).query(async ({ input }) => {
      try {
        return await createSimulationPreview(input);
      } catch (error) {
        console.error("[simulation.preview] request failed", { input, error });
        throw translateSimulationError(error);
      }
    }),
  }),
  strategy: router({
    preview: publicProcedure.input(strategyInputSchema).query(async ({ input }) => {
      try {
        return await createStrategyPreview(input);
      } catch (error) {
        console.error("[strategy.preview] request failed", { input, error });
        throw translateSimulationError(error);
      }
    }),
  }),
  contribution: router({
    preview: publicProcedure.input(contributionInputSchema).query(async ({ input }) => {
      try {
        return await createContributionPreview(input);
      } catch (error) {
        console.error("[contribution.preview] request failed", { input, error });
        throw translateSimulationError(error);
      }
    }),
  }),
  advisor: router({
    preview: publicProcedure.input(advisorInputSchema).query(async ({ input }) => {
      try {
        return await createAdvisorPreview(input);
      } catch (error) {
        console.error("[advisor.preview] request failed", { input, error });
        throw translateSimulationError(error);
      }
    }),
  }),
  selection: router({
    assist: publicProcedure.input(z.object({ intent: z.string().trim().min(1).max(800) })).mutation(async ({ input }) => assistSelection(input.intent)),
    screen: publicProcedure.input(z.object({ market: selectionMarketSchema, instrument: selectionInstrumentSchema, tickers: z.array(z.string().trim().min(1).max(16)).min(1).max(10), filters: selectionFiltersSchema })).query(async ({ input }) => screenCandidates(input)),
  }),
  researchNotes: router({
    list: protectedProcedure.input(z.object({ workspace: researchWorkspaceSchema.optional() }).optional()).query(async ({ ctx, input }) => {
      return listResearchNotes(ctx.user.id, input?.workspace);
    }),
    create: protectedProcedure.input(researchNotePayloadSchema).mutation(async ({ ctx, input }) => {
      const note = await createResearchNote(ctx.user.id, input.workspace, { title: input.title, settingsJson: input.settingsJson });
      if (!note) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "研究筆記暫時無法建立，請稍後再試。" });
      return note;
    }),
    update: protectedProcedure.input(researchNoteUpdateSchema).mutation(async ({ ctx, input }) => {
      const note = await updateResearchNote(ctx.user.id, input.id, { title: input.title, settingsJson: input.settingsJson });
      if (!note) throw new TRPCError({ code: "NOT_FOUND", message: "找不到此研究筆記，或你沒有修改權限。" });
      return note;
    }),
    remove: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const success = await removeResearchNote(ctx.user.id, input.id);
      if (!success) throw new TRPCError({ code: "NOT_FOUND", message: "找不到此研究筆記，或你沒有刪除權限。" });
      return { success: true } as const;
    }),
  }),
});

export type AppRouter = typeof appRouter;
