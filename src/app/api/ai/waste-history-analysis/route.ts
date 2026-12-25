import { ApiError, requireWorkspace } from "@/lib/backend/server";
import { ApiError as GeminiApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";

const windowDaysSchema = z.union([
  z.literal(7),
  z.literal(14),
  z.literal(30),
  z.literal(90),
]);

const requestSchema = z
  .object({
    wasteWindowDays: windowDaysSchema,
    purchaseWindowDays: windowDaysSchema,
    ingredients: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            name: z.string().min(1).max(120),
            unit: z.string().min(1).max(32),
            currentStock: z.number().finite().min(0),
            wasteQuantity: z.number().finite().min(0),
            wasteEvents: z.number().int().min(0),
            expiredWasteEvents: z.number().int().min(0),
            purchasedQuantity: z.number().finite().min(0),
            purchaseDeliveries: z.number().int().min(0),
            estimatedMenuUsage: z.number().finite().min(0),
          })
          .strict(),
      )
      .max(500),
    popularMenuItems: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            name: z.string().min(1).max(120),
            category: z.string().min(1).max(40),
            orders: z.number().int().positive(),
            ingredientIds: z.array(z.string().min(1).max(128)).max(30),
          })
          .strict(),
      )
      .max(12),
    existingMenuItems: z
      .array(
        z
          .object({
            name: z.string().max(120),
            category: z.string().max(40),
          })
          .strict(),
      )
      .max(500)
      .optional()
      .default([]),
  })
  .strict();

const actionTypeSchema = z.enum([
  "purchase",
  "frequency",
  "menu",
  "storage",
  "usage",
]);

const responseSchema = z.object({
  recommendations: z.array(
    z.object({
      ingredientId: z.string(),
      actionType: actionTypeSchema,
      finding: z.string(),
      recommendation: z.string(),
      menuIdea: z
        .object({
          name: z.string(),
          ingredientIds: z.array(z.string()),
          demandMenuItemIds: z.array(z.string()),
          demandReason: z.string(),
        })
        .nullable(),
    }),
  ),
});

// Gemini sometimes wraps JSON in a code fence, omits nullable fields, or adds
// extra keys. Parse tolerantly, then filter out only the invalid entries so one
// bad item does not discard the whole analysis.
const parsedResponseSchema = z.object({
  recommendations: z
    .array(
      z.object({
        ingredientId: z.string().optional().default(""),
        actionType: z.string().optional().default(""),
        finding: z.string().optional().default(""),
        recommendation: z.string().optional().default(""),
        menuIdea: z
          .object({
            name: z.string().optional().default(""),
            ingredientIds: z.array(z.string()).optional().default([]),
            demandMenuItemIds: z.array(z.string()).optional().default([]),
            demandReason: z.string().optional().default(""),
          })
          .nullable()
          .optional()
          .default(null),
      }),
    )
    .optional()
    .default([]),
});

type HistoryRecommendation = {
  ingredientId: string;
  actionType: z.infer<typeof actionTypeSchema>;
  finding: string;
  recommendation: string;
  menuIdea: {
    name: string;
    ingredientIds: string[];
    demandMenuItemIds: string[];
    demandReason: string;
  } | null;
};

const MAX_ATTEMPTS = 2;
const ATTEMPT_TIMEOUT_MS = 20_000;
const TOTAL_BUDGET_MS = 42_000;

function parseResponseText(text: string) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return parsedResponseSchema.parse(JSON.parse(cleaned));
}

function normalizeMenuName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}

function sanitizeRecommendations(
  items: z.infer<typeof parsedResponseSchema>["recommendations"],
  ingredients: Map<string, { id: string; name: string }>,
  popularMenu: Map<string, { id: string; name: string }>,
  existingMenuItems: { name: string; category: string }[],
): HistoryRecommendation[] {
  const result: HistoryRecommendation[] = [];
  const seen = new Set<string>();
  const usedMenuIdeaNames = new Set<string>();
  const existingMenuNames = new Set(
    existingMenuItems.map((item) => normalizeMenuName(item.name)),
  );
  const ingredientIdByName = new Map(
    Array.from(ingredients.values()).map((item) => [
      item.name.trim().toLowerCase(),
      item.id,
    ]),
  );
  const menuIdByName = new Map(
    Array.from(popularMenu.values()).map((item) => [
      item.name.trim().toLowerCase(),
      item.id,
    ]),
  );
  const resolveIds = (
    values: string[],
    valid: Map<string, unknown>,
    byName: Map<string, string>,
  ) =>
    Array.from(
      new Set(
        values
          .map((value) => {
            const trimmed = value.trim();
            if (!trimmed) return null;
            if (valid.has(trimmed)) return trimmed;
            return byName.get(trimmed.toLowerCase()) ?? null;
          })
          .filter((value): value is string => Boolean(value)),
      ),
    );

  for (const item of items) {
    if (result.length >= 8) break;
    const ingredient = ingredients.get(item.ingredientId);
    if (!ingredient || seen.has(item.ingredientId)) continue;
    const recommendation = item.recommendation.trim().slice(0, 300);
    if (!recommendation) continue;
    const parsedAction = actionTypeSchema.safeParse(item.actionType);
    const finding =
      item.finding.trim().slice(0, 240) ||
      `${ingredient.name} has repeated waste.`;
    let menuIdea: HistoryRecommendation["menuIdea"] = null;
    if (item.menuIdea) {
      const name = item.menuIdea.name.trim().slice(0, 120);
      const normalizedName = normalizeMenuName(name);
      const isExistingDish = existingMenuNames.has(normalizedName);
      const isDuplicateIdea = usedMenuIdeaNames.has(normalizedName);
      const resolvedIngredients = resolveIds(
        item.menuIdea.ingredientIds,
        ingredients,
        ingredientIdByName,
      );
      const ingredientIds = (
        resolvedIngredients.length > 0
          ? resolvedIngredients
          : [item.ingredientId]
      ).slice(0, 8);
      if (!ingredientIds.includes(item.ingredientId))
        ingredientIds.unshift(item.ingredientId);
      let demandMenuItemIds = resolveIds(
        item.menuIdea.demandMenuItemIds,
        popularMenu,
        menuIdByName,
      ).slice(0, 5);
      if (demandMenuItemIds.length === 0)
        demandMenuItemIds = Array.from(popularMenu.keys()).slice(0, 2);
      if (
        name &&
        normalizedName &&
        !isExistingDish &&
        !isDuplicateIdea &&
        (demandMenuItemIds.length > 0 || existingMenuItems.length > 0)
      ) {
        usedMenuIdeaNames.add(normalizedName);
        menuIdea = {
          name,
          ingredientIds: ingredientIds.slice(0, 8),
          demandMenuItemIds,
          demandReason:
            item.menuIdea.demandReason.trim().slice(0, 180) ||
            "Popular with your customers.",
        };
      }
    }
    const actionType =
      parsedAction.success && !(parsedAction.data === "menu" && !menuIdea)
        ? parsedAction.data
        : "usage";
    seen.add(item.ingredientId);
    result.push({
      ingredientId: item.ingredientId,
      actionType,
      finding,
      recommendation,
      menuIdea,
    });
  }
  return result;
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
    if (!parsed.success) throw new ApiError("Invalid waste analysis inputs.");
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw new ApiError("AI recommendations are unavailable.", 503);

    const model =
      process.env.GEMINI_WASTE_HISTORY_MODEL?.trim() ||
      process.env.GEMINI_WASTE_MODEL?.trim() ||
      "gemini-3.5-flash-lite";
    const ingredients = new Map(
      parsed.data.ingredients.map((item) => [item.id, item]),
    );
    const popularMenu = new Map(
      parsed.data.popularMenuItems.map((item) => [item.id, item]),
    );
    const hasWasteSignal = parsed.data.ingredients.some(
      (item) => item.wasteEvents > 0 || item.expiredWasteEvents > 0,
    );
    const qualifyingMenuIngredients = parsed.data.ingredients.filter(
      (item) =>
        item.wasteEvents > 0 ||
        item.expiredWasteEvents > 0 ||
        item.purchasedQuantity > item.estimatedMenuUsage + item.wasteQuantity,
    ).length;
    const hasMenuContext =
      parsed.data.popularMenuItems.length > 0 ||
      parsed.data.existingMenuItems.length > 0;
    const desiredMenuIdeas = hasMenuContext
      ? Math.min(qualifyingMenuIngredients, 3)
      : 0;
    const ai = new GoogleGenAI({ apiKey });
    const deadline = Date.now() + TOTAL_BUDGET_MS;
    let recommendations: HistoryRecommendation[] = [];
    let bestRecommendations: HistoryRecommendation[] = [];
    let bestScore = -1;
    let completed = false;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const remaining = deadline - Date.now();
      if (remaining < 1_000) break;
      try {
        const result = await ai.models.generateContent({
          model,
          contents: JSON.stringify(parsed.data),
          config: {
            abortSignal: AbortSignal.any([
              request.signal,
              AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining)),
            ]),
            temperature: attempt === 1 ? 0.2 : 0.5,
            responseMimeType: "application/json",
            responseJsonSchema: z.toJSONSchema(responseSchema),
            systemInstruction: `Analyze the supplied restaurant data like an experienced, logical restaurant operator. Waste quantity, waste event counts, expired waste event counts, estimated menu usage, and popular dish orders cover the last ${parsed.data.wasteWindowDays} days; purchases cover the last ${parsed.data.purchaseWindowDays} days. Compare the numbers first, rank ingredients by urgency (repeated waste, expired waste, and buying that is far above usage), and give only actions supported by the data: reduce purchases when buying exceeds estimated use and waste is recurring; order smaller amounts more often when waste is recurring and deliveries are large or infrequent; review storage when expired waste is recurring without a stronger purchase or usage explanation; improve usage when stock is repeatedly wasted or unused. Do not give generic filler, do not repeat the same advice for different ingredients, and never invent metrics, prices, dates, causes, or supplier facts. State findings using only supplied quantities and counts. If ANY ingredient has wasteEvents greater than 0 or expiredWasteEvents greater than 0, you MUST return at least one recommendation for the ingredient with the most waste; never return an empty recommendations array when waste is present in the data. You should propose a new menu concept when an ingredient has any waste, expired waste, or buying above usage, and the menu gives a related dish to build on. existingMenuItems lists every dish already on the menu; a menuIdea must be a genuinely new dish that is NOT already in existingMenuItems, not a small rename of an existing dish, and not repeated across recommendations. Keep each menuIdea logically related to the current menu and demand evidence: make it a natural variation, extension, or pairing of a supplied popular dish (or, if no popular dish exists, an existing dish of a similar category) and use the wasted ingredient as a main ingredient. Prefer simple, practical variants the kitchen can actually make, such as turning a popular rice bowl or burger into a related wrap, slider, or bowl variation, instead of a random unrelated dish. Use only supplied ingredient IDs for menu ingredients and only supplied popular menu IDs for demand evidence; if there is no popular dish, leave demandMenuItemIds empty. For EVERY recommendation about an ingredient with wasteEvents above 0, expiredWasteEvents above 0, or buying above usage, include a distinct menuIdea with actionType "menu" whenever a related, practical new dish can be named. Do not leave menuIdea null just because waste happened only once. Do not limit menu ideas to only one recommendation: multiple different ingredients can each have their own different menu idea, as long as every name is unique, not in existingMenuItems, and logically related to a supplied popular or existing dish. Do not claim the proposed concept is validated or already sells. Write finding, recommendation, menuIdea name, and menuIdea demandReason in very simple everyday English that a busy restaurant owner understands at a glance. Use short, direct sentences (about 8-14 words) and words like "buy", "use", "store", "waste", "less", and "more often". Do not use formal or corporate words such as "align", "optimize", "implement", "leverage", "mitigate", "ensure", "excess inventory", "estimated menu usage", or "recurring". For finding, state one simple fact with the ingredient name and real supplied numbers. For recommendation, give one simple action starting with a verb. For example (replace with real supplied data): finding "You bought 12 kg Chicken but only used 5 kg in 30 days." and recommendation "Buy less Chicken next time. Try about 5 kg." Keep menuIdea name and demandReason simple too. Return concise, practical recommendations and valid JSON.`,
          },
        });
        if (!result.text) throw new Error("Missing waste analysis");
        const validated = parseResponseText(result.text);
        recommendations = sanitizeRecommendations(
          validated.recommendations,
          ingredients,
          popularMenu,
          parsed.data.existingMenuItems,
        );
        completed = true;
        const menuIdeaCount = recommendations.filter(
          (item) => item.menuIdea,
        ).length;
        const score = menuIdeaCount * 10 + recommendations.length;
        if (score > bestScore) {
          bestScore = score;
          bestRecommendations = recommendations;
        }
        if (
          recommendations.length > 0 &&
          (menuIdeaCount >= desiredMenuIdeas || !hasWasteSignal)
        )
          break;
        if (recommendations.length === 0 && !hasWasteSignal) break;
      } catch (error) {
        lastError = error;
        console.warn("Waste history analysis attempt failed", {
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
      console.warn("Waste history analysis failed", {
        error: lastError instanceof Error ? lastError.name : "Unknown",
        providerStatus:
          lastError instanceof GeminiApiError ? lastError.status : undefined,
      });
      return Response.json(
        { error: "Gemini could not produce validated waste analysis." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(
      {
        recommendations: bestRecommendations,
        generatedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ApiError)
      return Response.json({ error: error.message }, { status: error.status });
    console.warn("Waste history analysis failed", {
      error: error instanceof Error ? error.name : "Unknown",
      providerStatus:
        error instanceof GeminiApiError ? error.status : undefined,
    });
    return Response.json(
      { error: "Gemini could not produce validated waste analysis." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
