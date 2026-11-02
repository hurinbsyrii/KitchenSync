// Receipt recognition is local-only. Retire the former paid cloud endpoint.
export function POST() {
  return Response.json(
    {
      error:
        "Receipt scanning now runs free in your browser. Open /inventory and choose Scan receipt for free.",
    },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
