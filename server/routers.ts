import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { createSimulationPreview } from "./simulationEngine";
import { createStrategyPreview } from "./strategyEngine";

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
});

export type AppRouter = typeof appRouter;
