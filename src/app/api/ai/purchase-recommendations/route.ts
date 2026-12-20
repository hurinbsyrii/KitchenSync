import { ApiError, requireWorkspace } from "@/lib/backend/server";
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
  })
  .strict();
const responseSchema = z
  .object({
    items: z.array(
      z
        .object({
          ingredientId: z.string(),
          predictedDemand: z.number().finite().min(0),
          explanation: z.string().min(1).max(500),
        })
        .strict(),
    ),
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
    if (!parsed.success)
      throw new ApiError("Invalid purchase planning inputs.");
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey)
      throw new ApiError(
        "AI recommendations are unavailable. Showing average-based estimates.",
        503,
      );
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model:
        process.env.GEMINI_PURCHASE_MODEL?.trim() || "gemini-3.5-flash-lite",
      contents: JSON.stringify({
        planningDays: parsed.data.days,
        ingredients: parsed.data.ingredients,
      }),
      config: {
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(25_000),
        ]),
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(responseSchema),
        systemInstruction:
          "Forecast total ingredient demand for the selected planning period. Use only supplied accepted-order daily ingredient usage. Review recent daily usage and weekday patterns when supplied history supports that. If history is insufficient, explicitly say so and use the supplied dailyUsage multiplied by planningDays. Never invent demand, dates, IDs, prices, or stock. Return one item per ingredient, preserve IDs, and express predictedDemand in the ingredient unit for the full period. The supplied automatic safetyStock, usableStock, and unitPrice are context. KitchenSync calculates recommended purchase as max(0, predictedDemand + safetyStock - usableStock), then estimates cost using unitPrice. Return valid JSON.",
      },
    });
    if (!result.text) throw new Error("Missing forecast");
    const validated = responseSchema.parse(JSON.parse(result.text));
    const ids = new Set(parsed.data.ingredients.map((item) => item.id));
    if (
      validated.items.length !== ids.size ||
      validated.items.some((item) => !ids.has(item.ingredientId)) ||
      new Set(validated.items.map((item) => item.ingredientId)).size !==
        ids.size
    )
      throw new Error("Unexpected ingredient forecasts");
    return Response.json(
      {
        items: validated.items,
        generatedAt: new Date().toISOString(),
        source: "gemini",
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
        error:
          "Gemini could not produce a validated forecast. Average-based estimates are shown.",
      },
      { status: 502 },
    );
  }
}
