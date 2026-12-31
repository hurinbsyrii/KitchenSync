import { ApiError, requireWorkspace } from "@/lib/backend/server";
import { analyzeUsageTrend, comparePeriods } from "@/lib/demand-situation";
import { buildDemandEvidence } from "@/lib/festive-demand";
import { buildMalaysiaCalendarContext } from "@/lib/malaysia-calendar";
import { resolveAiPurchaseDemand } from "@/lib/purchase-recommendations";
import { ApiError as GeminiApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";

const requestSchema = z
  .object({
    days: z.union([z.literal(7), z.literal(14), z.literal(30)]),
    ingredients: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            name: z.string().min(1).max(120),
            unit: z.string().min(1).max(32),
            dailyUsage: z.number().finite().min(0),
            safetyStock: z.number().finite().min(0),
            usableStock: z.number().finite().min(0),
            unitPrice: z.number().finite().min(0).nullable(),
            recentDailyUsage: z
              .array(
                z
                  .object({
                    date: z.iso.date(),
                    quantity: z.number().finite().min(0),
                  })
                  .strict(),
              )
              .max(30),
          })
          .strict(),
      )
      .max(500),
    situation: z
      .object({
        openOrders: z.number().int().min(0),
        pendingOrders: z.number().int().min(0),
        acceptedOrdersLast7Days: z.number().int().min(0),
        acceptedOrdersPrevious7Days: z.number().int().min(0),
      })
      .strict()
      .optional(),
    dailyOrders: z
      .array(
        z
          .object({
            date: z.iso.date(),
            acceptedOrders: z.number().int().min(0),
          })
          .strict(),
      )
      .max(366)
      .optional(),
    events: z
      .array(
        z
          .object({
            date: z.iso.date(),
            name: z.string().min(1).max(120),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();
const responseSchema = z
  .object({
    holidayNote: z.string().max(400),
    items: z
      .array(
        z
          .object({
            ingredientId: z.string(),
            predictedDemand: z.number().finite().min(0),
            explanation: z.string().min(1).max(500),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
// Gemini occasionally wraps JSON in a code fence or adds whitespace. Parse
// tolerantly while still requiring every ingredient to have a valid forecast.
const parsedResponseSchema = z.object({
  holidayNote: z.string().optional().default(""),
  items: z.array(
    z.object({
      ingredientId: z.string(),
      predictedDemand: z.union([
        z.number(),
        z
          .string()
          .trim()
          .transform((value) => Number(value)),
      ]),
      explanation: z.string().optional().default(""),
    }),
  ),
});

const MAX_ROUNDS = 2;
const ATTEMPT_TIMEOUT_MS = 8_000;
const TOTAL_BUDGET_MS = 24_000;

function parseResponseText(text: string) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return parsedResponseSchema.parse(JSON.parse(cleaned));
}

function modelCandidates() {
  const configured = process.env.GEMINI_PURCHASE_MODEL?.trim();
  // Prefer the known-working model first so a bad override cannot block
  // recommendations; keep the override as a fallback.
  return Array.from(
    new Set(["gemini-3.5-flash-lite", configured].filter(Boolean)),
  ) as string[];
}

function failureReason(error: unknown) {
  if (error instanceof GeminiApiError)
    return `gemini:${error.status ?? "error"}`;
  if (error instanceof z.ZodError)
    return `schema:${error.issues
      .slice(0, 3)
      .map((issue) => issue.path.join(".") || issue.message)
      .join(",")}`;
  if (error instanceof Error) return `${error.name}:${error.message}`;
  return "Unknown";
}

export async function POST(request: Request) {
  try {
    const origin = new URL(process.env.NEXT_PUBLIC_APP_URL || request.url)
      .origin;
    if (request.headers.get("origin") !== origin)
      throw new ApiError("Request origin is not allowed.", 403);
    await requireWorkspace();
    const parsed = requestSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success)
      throw new ApiError("Invalid purchase planning inputs.");
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey)
      throw new ApiError("Could not update suggestions right now.", 503);
    const calendar = buildMalaysiaCalendarContext({
      days: parsed.data.days,
    });
    const demandEvidence = buildDemandEvidence({
      today: calendar.today,
      days: parsed.data.days,
      dailyOrders: parsed.data.dailyOrders ?? [],
      events: parsed.data.events ?? [],
    });
    const situation = parsed.data.situation;
    const orderTrend = situation
      ? comparePeriods(
          situation.acceptedOrdersLast7Days,
          situation.acceptedOrdersPrevious7Days,
        )
      : null;
    const currentSituation = situation
      ? {
          today: calendar.today,
          ...situation,
          orderChangePercent: orderTrend?.changePercent ?? null,
          orderDirection: orderTrend?.direction ?? "no-data",
        }
      : null;
    const ingredientsForAi = parsed.data.ingredients.map((ingredient) => ({
      ...ingredient,
      usageTrend: analyzeUsageTrend(
        ingredient.recentDailyUsage,
        calendar.today,
      ),
    }));
    const contents = JSON.stringify({
      planningDays: parsed.data.days,
      calendar,
      demandEvidence,
      upcomingEvents: parsed.data.events ?? [],
      currentSituation,
      ingredients: ingredientsForAi,
    });
    const ids = new Set(parsed.data.ingredients.map((item) => item.id));
    const usageById = new Map(
      parsed.data.ingredients.map((item) => [item.id, item.dailyUsage]),
    );
    const deadline = Date.now() + TOTAL_BUDGET_MS;
    const failures: string[] = [];
    let validated: z.infer<typeof parsedResponseSchema> | null = null;
    let usedModel = "";

    const candidates = modelCandidates();
    for (let round = 1; round <= MAX_ROUNDS && !validated; round += 1) {
      for (const model of candidates) {
        const remaining = deadline - Date.now();
        if (remaining < 1_000) break;
        try {
          const ai = new GoogleGenAI({ apiKey });
          const result = await ai.models.generateContent({
            model,
            contents,
            config: {
              abortSignal: AbortSignal.any([
                request.signal,
                AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining)),
              ]),
              responseMimeType: "application/json",
              responseJsonSchema: z.toJSONSchema(responseSchema),
              systemInstruction: [
                "Forecast total ingredient demand for the selected planning period in Malaysia using only the supplied raw data: demandEvidence.dailyHistory, demandEvidence.upcomingDays, calendar, currentSituation, recentDailyUsage, and usageTrend.",
                "demandEvidence.dailyHistory is the real accepted-order count for every past date in the history window, including zero-order days, with holiday and event labels attached to each date. demandEvidence.upcomingDays lists the future planning dates with their weekday and holiday/event labels. Each dailyHistory entry is real recorded data, not a prediction.",
                "You must calculate expected order changes yourself from this raw history. Compare each upcoming day with past days in dailyHistory that share the same weekday and, when it has a holiday/event label, with past days that share the same event label. Estimate the normal weekday level from the actual acceptedOrders values, estimate any event effect by comparing past event days with nearby normal same-weekday days, and consider the recent level from the latest dailyHistory days. Do not use any fixed percentage or assumption for normal days, holidays, or events.",
                "If an upcoming day has a holiday/event label but dailyHistory has no matching past labelled day, do not assume a spike. Use the normal weekday pattern and clearly tell staff there is not enough past data for that event.",
                "If demandEvidence.dataAvailable is false or historyDays is less than 7, say there is not enough order history and estimate using the supplied dailyUsage multiplied by planningDays.",
                "Weigh the current situation and recent trend heavily instead of relying only on a long-run average: compare recentDailyUsage and usageTrend (last 7 days versus previous 7 days, and recent 14 versus previous 14) and currentSituation.orderDirection/orderChangePercent (accepted order momentum in the last 7 days versus previous 7 days). If demand is rising, raise predictedDemand toward the recent higher pace; if falling, lower it toward the recent lower pace; if steady, stay near the recent pace. Do not overreact to a single unusual day; look for sustained movement across recent days and current order activity.",
                "currentSituation.openOrders are accepted orders still open, while pendingOrders are not yet confirmed: treat open orders as a sign that current demand is active and pending orders only as possible extra demand, but never add them on top of recentDailyUsage because accepted orders are already included in the daily usage history.",
                "Never invent demand, dates, holidays, events, news, IDs, prices, or stock. Return one item per ingredient, preserve IDs, and express predictedDemand in the ingredient unit for the full period.",
                "Write every explanation in very simple, everyday English for older, non-technical restaurant staff: use short sentences and plain words, and avoid jargon such as forecast, derived, incorporating, uplift, baseline, planning window, demand forecast, momentum, or trend. Describe expected use and its reason only; do not tell staff to buy or not buy because KitchenSync calculates and shows the final Recommended purchase amount separately.",
                "Each ingredient explanation must talk only about that ingredient's expected use and its reason, for example: 'You used more chicken in the last week, so you may need a little extra.' or 'Orders have been steady, so this is the usual amount for 7 days.' Do not mention holidays or events in individual ingredient explanations because that belongs in holidayNote. Keep each explanation to 1-2 short sentences.",
                "Return holidayNote once for the whole plan, not per ingredient. If a holiday or event falls in this planning period, write 1-2 short simple sentences: when past orders show it changed demand, say that plainly (for example: 'New Year's Day is coming in this plan and orders were higher on that day in the past, so we planned a little more.'); when there is no matching past data, say plainly there is not enough past data for that day so the usual weekday amount was used. If there are no holidays or events in this plan, return an empty string for holidayNote.",
                "The supplied automatic safetyStock, usableStock, and unitPrice are context. KitchenSync calculates recommended purchase as max(0, predictedDemand + safetyStock - usableStock), then estimates cost using unitPrice. Return valid JSON.",
              ].join(" "),
            },
          });
          if (!result.text) throw new Error("Missing forecast");
          const candidate = parseResponseText(result.text);
          if (
            candidate.items.length !== ids.size ||
            candidate.items.some((item) => !ids.has(item.ingredientId)) ||
            new Set(candidate.items.map((item) => item.ingredientId)).size !==
              ids.size
          )
            throw new Error("Unexpected ingredient forecasts");
          validated = candidate;
          usedModel = model;
          break;
        } catch (error) {
          failures.push(`${model}#${round}:${failureReason(error)}`);
          console.warn("Purchase forecast attempt failed", {
            model,
            attempt: round,
            reason: failureReason(error),
          });
        }
      }
      if (!validated && deadline - Date.now() > 1_500)
        await new Promise((resolve) => setTimeout(resolve, 300));
    }

    if (!validated) {
      console.warn("Purchase forecast failed", {
        attempts: failures.length,
        failures,
      });
      return Response.json(
        {
          error: "Could not update suggestions right now.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const items = validated.items.map((item) => ({
      ...item,
      explanation:
        item.explanation.trim() ||
        "Based on the usual ingredient use from your recent orders.",
      predictedDemand: resolveAiPurchaseDemand(
        item.predictedDemand,
        usageById.get(item.ingredientId) ?? 0,
        parsed.data.days,
      ),
    }));
    return Response.json(
      {
        items,
        holidayNote: validated.holidayNote.trim(),
        model: usedModel,
        generatedAt: new Date().toISOString(),
        source: "gemini",
        calendar: {
          today: calendar.today,
          planningPeriod: calendar.planningPeriod,
          holidaysInPeriod: calendar.holidaysInPeriod,
          weekendDays: calendar.weekendDays,
          holidayDays: calendar.holidayDays,
        },
        situation: currentSituation,
        festive: {
          eventsInPlan: demandEvidence.eventsInPlan,
          dataAvailable: demandEvidence.dataAvailable,
          historyDays: demandEvidence.historyDays,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ApiError)
      return Response.json({ error: error.message }, { status: error.status });
    console.warn("Purchase forecast failed", {
      error: error instanceof Error ? error.name : "Unknown",
      providerStatus:
        error instanceof GeminiApiError ? error.status : undefined,
    });
    return Response.json(
      {
        error: "Could not update suggestions right now.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
