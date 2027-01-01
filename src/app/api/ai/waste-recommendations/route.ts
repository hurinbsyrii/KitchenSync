import { ApiError, requireWorkspace } from "@/lib/backend/server";
import { ApiError as GeminiApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";

const requestSchema = z
  .object({
    windowDays: z.union([
      z.literal(7),
      z.literal(14),
      z.literal(30),
      z.literal(90),
    ]),
    batches: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            ingredientId: z.string().min(1).max(128),
            ingredientName: z.string().min(1).max(120),
            quantity: z.number().finite().positive(),
            unit: z.string().min(1).max(32),
            daysLeft: z.number().int().min(0).max(90),
            dishes: z
              .array(
                z
                  .object({
                    id: z.string().min(1).max(128),
                    name: z.string().min(1).max(120),
                    recentOrders: z.number().int().min(0),
                    maxServings: z.number().int().min(1).max(10000),
                  })
                  .strict(),
              )
              .min(1)
              .max(12),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();

const riskSchema = z.enum(["low", "medium", "high"]);

const responseSchema = z.object({
  recommendations: z.array(
    z.object({
      batchId: z.string(),
      menuItemId: z.string(),
      risk: riskSchema,
      promotionCopy: z.string(),
      suggestedDiscount: z.number(),
      suggestedServings: z.number(),
    }),
  ),
});

// Gemini sometimes wraps JSON in a code fence or adds extra keys. Parse
// tolerantly, then drop only invalid entries instead of failing the request.
const parsedResponseSchema = z.object({
  recommendations: z
    .array(
      z.object({
        batchId: z.string().optional().default(""),
        menuItemId: z.string().optional().default(""),
        risk: z.string().optional().default("medium"),
        promotionCopy: z.string().optional().default(""),
        suggestedDiscount: z
          .union([z.number(), z.string()])
          .nullable()
          .optional(),
        suggestedServings: z
          .union([z.number(), z.string()])
          .nullable()
          .optional(),
      }),
    )
    .optional()
    .default([]),
});

type Suggestion = {
  batchId: string;
  menuItemId: string;
  risk: z.infer<typeof riskSchema>;
  promotionCopy: string;
  suggestedDiscount: number;
  suggestedServings: number;
};

const MAX_ATTEMPTS = 2;
const ATTEMPT_TIMEOUT_MS = 20_000;
const TOTAL_BUDGET_MS = 42_000;

function resolveSuggestedDiscount(
  value: number | string | null | undefined,
  risk: z.infer<typeof riskSchema>,
) {
  const fallback = risk === "high" ? 30 : risk === "medium" ? 20 : 10;
  if (value === null || value === undefined || value === "") return fallback;
  const numeric =
    typeof value === "number"
      ? value
      : Number(String(value).replace(/%/g, "").trim());
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.min(70, Math.round(numeric)));
}

function resolveSuggestedServings(
  value: number | string | null | undefined,
  maxServings: number,
) {
  if (value === null || value === undefined || value === "") return maxServings;
  const numeric =
    typeof value === "number"
      ? value
      : Number(String(value).replace(/\D/g, "").trim());
  if (!Number.isFinite(numeric)) return maxServings;
  return Math.max(1, Math.min(maxServings, Math.round(numeric)));
}

function parseResponseText(text: string) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return parsedResponseSchema.parse(JSON.parse(cleaned));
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
    if (!parsed.success) throw new ApiError("Invalid waste reduction inputs.");
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw new ApiError("AI recommendations are unavailable.", 503);

    const model =
      process.env.GEMINI_WASTE_MODEL?.trim() || "gemini-3.5-flash-lite";
    const batches = new Map(
      parsed.data.batches.map((batch) => [batch.id, batch]),
    );
    const ai = new GoogleGenAI({ apiKey });
    const deadline = Date.now() + TOTAL_BUDGET_MS;
    let recommendations: Suggestion[] = [];
    let completed = false;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const remaining = deadline - Date.now();
      if (remaining < 1_000) break;
      try {
        const result = await ai.models.generateContent({
          model,
          contents: JSON.stringify({
            windowDays: parsed.data.windowDays,
            batches: parsed.data.batches,
          }),
          config: {
            abortSignal: AbortSignal.any([
              request.signal,
              AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining)),
            ]),
            temperature: attempt === 1 ? 0.2 : 0.5,
            responseMimeType: "application/json",
            responseJsonSchema: z.toJSONSchema(responseSchema),
            systemInstruction: `Suggest practical ways to use unexpired restaurant stock that will expire within ${parsed.data.windowDays} days. Only recommend supplied menu dishes linked to each ingredient. Return at most one suggestion per batch. Preserve supplied batchId and menuItemId exactly. Assess risk from remaining quantity, days to expiry, and recent orders for candidate dishes. Write promotionCopy as one short, simple sentence (about 5-10 words) in everyday English. Use plain words like "try", "today", "fresh", "hot", and "add". Avoid fancy or formal words such as "elevate", "delight", "savor", "perfectly", and "burst", and avoid slogans or hype. Example: "Try the chicken burger today." For suggestedDiscount, suggest a practical whole-number percentage between 5 and 50 based on risk and days left (higher risk or fewer days left can justify a larger discount). It is only a suggestion because the restaurant owner will set the final discount themselves. For suggestedServings, suggest how many servings of that dish should get the promo price so the expiring stock is used before it goes bad; it must be a whole number between 1 and the dish maxServings value. Never suggest more servings than maxServings, and use a smaller number when recent orders show the dish already sells well. Never invent prices, dates, IDs, stock, or dishes, and never recommend using expired stock. Return valid JSON.`,
          },
        });
        if (!result.text) throw new Error("Missing waste suggestions");
        const validated = parseResponseText(result.text);
        const seen = new Set<string>();
        recommendations = [];
        for (const item of validated.recommendations) {
          if (recommendations.length >= 30) break;
          const batch = batches.get(item.batchId);
          const dish = batch?.dishes.find(
            (candidate) => candidate.id === item.menuItemId,
          );
          if (!batch || !dish || seen.has(batch.id)) continue;
          const resolvedRisk = riskSchema.safeParse(item.risk);
          const risk = resolvedRisk.success ? resolvedRisk.data : "medium";
          seen.add(batch.id);
          recommendations.push({
            batchId: batch.id,
            menuItemId: dish.id,
            risk,
            promotionCopy:
              item.promotionCopy.trim().slice(0, 180) ||
              `Try ${dish.name} today.`,
            suggestedDiscount: resolveSuggestedDiscount(
              item.suggestedDiscount,
              risk,
            ),
            suggestedServings: resolveSuggestedServings(
              item.suggestedServings,
              dish.maxServings,
            ),
          });
        }
        completed = true;
        if (recommendations.length > 0) break;
      } catch (error) {
        lastError = error;
        console.warn("Waste recommendations attempt failed", {
          attempt,
          error: error instanceof Error ? error.name : "Unknown",
          providerStatus:
            error instanceof GeminiApiError ? error.status : undefined,
        });
      }
      if (attempt < MAX_ATTEMPTS && deadline - Date.now() > 1_000)
        await new Promise((resolve) => setTimeout(resolve, 300));
    }

    if (!completed) {
      console.warn("Waste recommendations failed", {
        error: lastError instanceof Error ? lastError.name : "Unknown",
        providerStatus:
          lastError instanceof GeminiApiError ? lastError.status : undefined,
      });
      return Response.json(
        { error: "Gemini could not produce validated waste suggestions." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(
      {
        recommendations,
        generatedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ApiError)
      return Response.json({ error: error.message }, { status: error.status });
    console.warn("Waste recommendations failed", {
      error: error instanceof Error ? error.name : "Unknown",
      providerStatus:
        error instanceof GeminiApiError ? error.status : undefined,
    });
    return Response.json(
      { error: "Gemini could not produce validated waste suggestions." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
