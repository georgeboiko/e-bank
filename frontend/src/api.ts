import { accessToken, SessionExpiredError } from "./auth";

export const sessionExpiredEvent = "ebank:session-expired";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let token: string;
  try {
    token = await accessToken();
  } catch (error) {
    if (error instanceof SessionExpiredError && !init.signal?.aborted) {
      window.dispatchEvent(new Event(sessionExpiredEvent));
    }
    throw error;
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  if (init.body != null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, cache: "no-store" });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, "Не удалось связаться с сервером. Проверьте подключение и повторите попытку.");
  }
  if (response.status === 401 && !init.signal?.aborted) {
    window.dispatchEvent(new Event(sessionExpiredEvent));
  }
  if (!response.ok) {
    const problem: { detail?: string; title?: string; code?: string } | null =
      await response.json().catch(() => null);
    const message = problem?.detail || problem?.title || (response.status === 403
      ? "У вас нет доступа к этому действию."
      : `Не удалось выполнить запрос (HTTP ${response.status}).`);
    throw new ApiError(response.status, message, problem?.code);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

type QueryValue = string | number | boolean | null | undefined;

export function queryString(params: Record<string, QueryValue>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") query.set(key, String(value));
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
}
