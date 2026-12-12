export class BackendRequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "BackendRequestError";
  }
}

const snapshotPaths = new Set(["catalog", "workspace", "trace-orders"]);
let snapshots = new Map<string, { etag: string; data: unknown }>();
const inflightGets = new Map<string, Promise<unknown>>();

export async function api<T>(
  path: string,
  body?: unknown,
  method?: string,
  headers?: Record<string, string>,
): Promise<T> {
  const requestMethod = method ?? (body === undefined ? "GET" : "POST");
  const canDedupe = requestMethod === "GET" && body === undefined && !headers;
  if (canDedupe) {
    const existing = inflightGets.get(path);
    if (existing) return existing as Promise<T>;
  }
  const snapshotPath = requestMethod === "GET" && snapshotPaths.has(path);
  const cache = snapshots;
  const previous = snapshotPath ? cache.get(path) : undefined;
  const run = (async (): Promise<T> => {
    const response = await fetch(`/api/backend/${path}`, {
      method: requestMethod,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(previous ? { "If-None-Match": previous.etag } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (response.status === 304 && previous) return previous.data as T;
    const data = await response.json();
    if (!response.ok) {
      if (snapshotPath && (response.status === 401 || response.status === 403))
        cache.delete(path);
      throw new BackendRequestError(
        data.error || "The request failed. Please try again.",
        response.status,
      );
    }
    // In-flight reads may finish after logout. Their cache is no longer used.
    if (path === "auth/logout" && requestMethod === "POST") {
      snapshots = new Map();
      inflightGets.clear();
    }
    if (snapshotPath) {
      const etag = response.headers.get("etag");
      if (etag) cache.set(path, { etag, data });
      else if (cache.get(path) === previous) cache.delete(path);
    }
    return data as T;
  })();
  if (!canDedupe) return run;
  inflightGets.set(path, run);
  try {
    return await run;
  } finally {
    if (inflightGets.get(path) === run) inflightGets.delete(path);
  }
}
