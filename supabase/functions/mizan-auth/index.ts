import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,23}$/;
const encoder = new TextEncoder();

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function jsonBodyTooLarge(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  return Number.isFinite(contentLength) && contentLength > 4096;
}

function requestIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

async function hashIp(ip: string, secret: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`${secret}:${ip}`),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function authApiKey() {
  const legacyKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacyKey) return legacyKey;

  const publishableKeys = JSON.parse(
    Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}",
  ) as Record<string, string>;
  return publishableKeys.default ?? "";
}

async function signInWithPassword(
  supabaseUrl: string,
  apiKey: string,
  email: string,
  password: string,
) {
  const response = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: {
        apikey: apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    },
  );

  if (!response.ok) return null;
  const result = await response.json();
  if (!result.access_token || !result.refresh_token) return null;

  return {
    access_token: result.access_token as string,
    refresh_token: result.refresh_token as string,
    expires_in: result.expires_in as number,
    token_type: result.token_type as string,
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return respond({ error: "الطلب غير مدعوم." }, 405);
  }
  if (jsonBodyTooLarge(request)) {
    return respond({ error: "الطلب أكبر من المسموح." }, 413);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicApiKey = authApiKey();
  if (!supabaseUrl || !serviceRoleKey || !publicApiKey) {
    return respond({ error: "خدمة الحسابات غير جاهزة حالياً." }, 503);
  }

  let body: { action?: unknown; username?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return respond({ error: "تعذر قراءة الطلب." }, 400);
  }

  const action = body.action;
  const username =
    typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if ((action !== "register" && action !== "login") || !usernamePattern.test(username)) {
    return respond({ error: "تحقق من اسم المستخدم وحاول مرة أخرى." }, 400);
  }
  if (password.length < (action === "register" ? 10 : 1) || password.length > 128) {
    return respond(
      { error: action === "register" ? "كلمة المرور يجب أن تكون 10 أحرف على الأقل." : "بيانات الدخول غير صحيحة." },
      400,
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  try {
    const ipHash = await hashIp(requestIp(request), serviceRoleKey);
    const { data: allowed, error: rateLimitError } = await admin.rpc(
      "mizan_consume_auth_attempt",
      {
        p_action: action,
        p_ip_hash: ipHash,
        p_max_attempts: action === "register" ? 4 : 12,
        p_window_seconds: action === "register" ? 3600 : 600,
      },
    );

    if (rateLimitError || allowed !== true) {
      return respond(
        { error: rateLimitError ? "تعذر التحقق من الطلب." : "محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً." },
        rateLimitError ? 503 : 429,
      );
    }

    const email = `${username}@mizan.invalid`;
    let createdUserId: string | null = null;
    if (action === "register") {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { username },
      });

      if (error || !data.user) {
        const isConflict = error?.code === "23505" || error?.status === 422;
        return respond(
          { error: isConflict ? "اسم المستخدم مستخدم بالفعل." : "تعذر إنشاء الحساب حالياً." },
          isConflict ? 409 : 500,
        );
      }
      createdUserId = data.user.id;
    }

    const session = await signInWithPassword(
      supabaseUrl,
      publicApiKey,
      email,
      password,
    );

    if (!session) {
      if (createdUserId) {
        await admin.auth.admin.deleteUser(createdUserId);
        return respond({ error: "تعذر بدء الجلسة. حاول مرة أخرى." }, 503);
      }
      return respond({ error: "اسم المستخدم أو كلمة المرور غير صحيحة." }, 401);
    }

    return respond(session);
  } catch {
    return respond({ error: "تعذر إكمال الطلب حالياً." }, 500);
  }
});
