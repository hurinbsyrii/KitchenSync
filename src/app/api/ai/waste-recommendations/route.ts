import { ApiError, requireWorkspace } from "@/lib/backend/server";
import { ApiError as GeminiApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";

const requestSchema = z
  .object({
    batches: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            ingredientId: z.string().min(1).max(128),
            ingredientName: z.string().min(1).max(120),
            quantity: z.number().finite().positive(),
            unit: z.string().min(1).max(32),
            daysLeft: z.number().int().min(0).max(7),
            dishes: z
              .array(
                z
                  .object({
                    id: z.string().min(1).max(128),
                    name: z.string().min(1).max(120),
                    recentOrders: z.number().int().min(0),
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

const responseSchema = z
  .object({
    recommendations: z.array(
      z
        .object({
          batchId: z.string().min(1),
          menuItemId: z.string().min(1),
          risk: z.enum(["low", "medium", "high"]),
          promotionCopy: z.string().min(1).max(180),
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
    await requireWorkspace(true);
    const parsed = requestSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) throw new ApiError("Invalid waste reduction inputs.");
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw new ApiError("AI recommendations are unavailable.", 503);

    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: process.env.GEMINI_WASTE_MODEL?.trim() || "gemini-3.5-flash-lite",
      contents: JSON.stringify({ batches: parsed.data.batches }),
      config: {
        abortSignal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(25_000),
        ]),
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(responseSchema),
        systemInstruction:
          "Suggest practical ways to use unexpired restaurant stock that will expire within seven days. Only recommend supplied menu dishes linked to each ingredient. Return at most one suggestion per batch. Preserve supplied batchId and menuItemId exactly. Assess risk from remaining quantity, days to expiry, and recent orders for candidate dishes. Write one short promotional sentence in plain, everyday language. Avoid flowery adjectives, slogans, and hype. Never invent prices, discounts, dates, IDs, stock, or dishes, and never recommend using expired stock. Return valid JSON.",
      },
    });
    if (!result.text) throw new Error("Missing waste suggestions");
    const validated = responseSchema.parse(JSON.parse(result.text));
    const batches = new Map(
      parsed.data.batches.map((batch) => [batch.id, batch]),
    );
    const seen = new Set<string>();
    for (const item of validated.recommendations) {
      const batch = batches.get(item.batchId);
      const dish = batch?.dishes.find(
        (candidate) => candidate.id === item.menuItemId,
      );
      if (!batch || !dish || seen.has(item.batchId))
        throw new Error("Unexpected waste recommendation references");
      seen.add(item.batchId);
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
    console.warn("Waste recommendations failed", {
      error: error instanceof Error ? error.name : "Unknown",
      providerStatus:
        error instanceof GeminiApiError ? error.status : undefined,
    });
    return Response.json(
      { error: "Gemini could not produce validated waste suggestions." },
      { status: 502 },
    );
  }
}
