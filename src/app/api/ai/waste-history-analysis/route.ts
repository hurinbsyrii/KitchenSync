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
  })
  .strict();

const responseSchema = z
  .object({
    recommendations: z
      .array(
        z
          .object({
            ingredientId: z.string().min(1),
            actionType: z.enum([
              "purchase",
              "frequency",
              "menu",
              "storage",
              "usage",
            ]),
            finding: z.string().min(1).max(240),
            recommendation: z.string().min(1).max(300),
            menuIdea: z
              .object({
                name: z.string().min(1).max(120),
                ingredientIds: z.array(z.string().min(1)).min(1).max(8),
                demandMenuItemIds: z.array(z.string().min(1)).min(1).max(5),
                demandReason: z.string().min(1).max(180),
              })
              .strict()
              .nullable(),
          })
          .strict(),
      )
      .max(8),
  })
  .strict();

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

    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model:
        process.env.GEMINI_WASTE_HISTORY_MODEL?.trim() ||
        process.env.GEMINI_WASTE_MODEL?.trim() ||
        "gemini-3.5-flash-lite",
      contents: JSON.stringify(parsed.data),
      config: {
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(25_000),
        ]),
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(responseSchema),
        systemInstruction: `Analyze the supplied restaurant data. Waste quantity, waste event counts, expired waste event counts, estimated menu usage, and popular dish orders cover the last ${parsed.data.wasteWindowDays} days; purchases cover the last ${parsed.data.purchaseWindowDays} days. Recommend actions only when supported by these inputs: reduce purchases when buying exceeds estimated use and waste is recurring; order smaller amounts more often when waste is recurring and purchases arrive in larger or infrequent deliveries; review storage when expired waste is recurring without a stronger purchase or usage explanation; improve usage when stock is repeatedly wasted or unused. State findings using only supplied quantities and counts; never invent metrics, prices, dates, causes, or supplier facts. You may propose a new menu concept only when there is recurring waste or excess stock for its main ingredient and at least one supplied popular dish gives a real customer-demand signal. Use only supplied ingredient IDs for menu ingredients and only supplied popular menu IDs for demand evidence. Do not claim the proposed concept is validated or already sells. Write finding, recommendation, menuIdea name, and menuIdea demandReason in very simple everyday English that a busy restaurant owner understands at a glance. Use short, direct sentences (about 8-14 words) and words like "buy", "use", "store", "waste", "less", and "more often". Do not use formal or corporate words such as "align", "optimize", "implement", "leverage", "mitigate", "ensure", "excess inventory", "estimated menu usage", or "recurring". For finding, state one simple fact with the ingredient name and real supplied numbers. For recommendation, give one simple action starting with a verb. For example (replace with real supplied data): finding "You bought 12 kg Chicken but only used 5 kg in 30 days." and recommendation "Buy less Chicken next time. Try about 5 kg." Keep menuIdea name and demandReason simple too. Return concise, practical recommendations and valid JSON.`,
      },
    });
    if (!result.text) throw new Error("Missing waste analysis");
    const validated = responseSchema.parse(JSON.parse(result.text));
    const ingredients = new Map(
      parsed.data.ingredients.map((item) => [item.id, item]),
    );
    const popularMenu = new Map(
      parsed.data.popularMenuItems.map((item) => [item.id, item]),
    );
    const seenIngredients = new Set<string>();
    for (const item of validated.recommendations) {
      const ingredient = ingredients.get(item.ingredientId);
      if (!ingredient || seenIngredients.has(item.ingredientId))
        throw new Error("Unexpected waste analysis ingredient");
      seenIngredients.add(item.ingredientId);
      if (item.actionType === "menu" && !item.menuIdea)
        throw new Error("Menu recommendation is missing its menu idea");
      if (item.menuIdea) {
        if (
          !item.menuIdea.ingredientIds.includes(item.ingredientId) ||
          item.menuIdea.ingredientIds.some((id) => !ingredients.has(id)) ||
          item.menuIdea.demandMenuItemIds.some((id) => !popularMenu.has(id))
        )
          throw new Error("Unexpected menu idea references");
      }
    }
    return Response.json(
      {
        recommendations: validated.recommendations,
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
      { status: 502 },
    );
  }
}
