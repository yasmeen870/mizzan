import type { Request, Response as ExpressResponse } from "express";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type MizanAuthContext = {
  userId: string;
  accessToken: string;
  email: string | null;
  userMetadata: Record<string, unknown>;
};

type SupabaseErrorBody = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};

export class MizanSupabaseError extends Error {
  status: number;
  code: string | null;

  constructor(status: number, body: SupabaseErrorBody | null) {
    super(body?.message ?? "Supabase request failed");
    this.status = status;
    this.code = body?.code ?? null;
  }
}

function supabaseConfig() {
  const baseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const publishableKey = process.env.SUPABASE_Publishable_key?.trim();
  if (!baseUrl || !publishableKey) return null;
  return { baseUrl, publishableKey };
}

async function readResponse<T>(response: globalThis.Response): Promise<T | null> {
  const text = await response.text();
  let value: unknown = null;
  if (text) {
    try {
      value = JSON.parse(text);
    } catch {
      value = { message: "Supabase returned an invalid response" };
    }
  }
  if (!response.ok) {
    throw new MizanSupabaseError(
      response.status,
      value && typeof value === "object" ? value as SupabaseErrorBody : null,
    );
  }
  return value as T | null;
}

export async function authenticateMizanRequest(
  req: Request,
  res: ExpressResponse,
): Promise<MizanAuthContext | null> {
  const config = supabaseConfig();
  if (!config) {
    res.status(503).json({ error: "إعداد اتصال Supabase غير مكتمل على الخادم." });
    return null;
  }

  const authorization = req.header("authorization") ?? "";
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!tokenMatch) {
    res.status(401).json({ error: "يلزم تسجيل الدخول للمتابعة." });
    return null;
  }

  try {
    const response = await fetch(`${config.baseUrl}/auth/v1/user`, {
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${tokenMatch[1]}`,
      },
      cache: "no-store",
    });
    const user = await readResponse<{
      id?: unknown;
      email?: unknown;
      user_metadata?: unknown;
    }>(response);

    if (!user || typeof user.id !== "string" || !UUID_PATTERN.test(user.id)) {
      res.status(401).json({ error: "جلسة الدخول غير صالحة. سجّلي الدخول من جديد." });
      return null;
    }

    return {
      userId: user.id,
      accessToken: tokenMatch[1],
      email: typeof user.email === "string" ? user.email : null,
      userMetadata: user.user_metadata && typeof user.user_metadata === "object"
        ? user.user_metadata as Record<string, unknown>
        : {},
    };
  } catch (error) {
    if (error instanceof MizanSupabaseError && error.status >= 400 && error.status < 500) {
      res.status(401).json({ error: "جلسة الدخول غير صالحة. سجّلي الدخول من جديد." });
      return null;
    }
    req.log.error(
      { status: error instanceof MizanSupabaseError ? error.status : undefined },
      "Mizan Supabase authentication request failed",
    );
    res.status(503).json({ error: "تعذر التحقق من جلسة الدخول حالياً." });
    return null;
  }
}

export async function mizanSupabaseRest<T>(
  auth: MizanAuthContext,
  path: string,
  init: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    prefer?: string;
  } = {},
): Promise<T | null> {
  const config = supabaseConfig();
  if (!config) throw new Error("Supabase server configuration is missing.");

  const response = await fetch(`${config.baseUrl}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${auth.accessToken}`,
      Accept: "application/json",
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(init.prefer ? { Prefer: init.prefer } : {}),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    cache: "no-store",
  });
  return readResponse<T>(response);
}

export function riyadhDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function monthRange(dateKey: string) {
  const [year, month] = dateKey.split("-").map(Number);
  const current = new Date(Date.UTC(year, month - 1, 1));
  const previous = new Date(Date.UTC(year, month - 2, 1));
  const next = new Date(Date.UTC(year, month, 1));
  const key = (date: Date) => date.toISOString().slice(0, 10);
  return { currentStart: key(current), previousStart: key(previous), nextStart: key(next) };
}

export function riyadhMonthDay(day: number, dateKey = riyadhDateKey()): string {
  const [year, month] = dateKey.split("-");
  return `${year}-${month}-${String(day).padStart(2, "0")}`;
}

export function supabaseFilter(value: string): string {
  return encodeURIComponent(value);
}
