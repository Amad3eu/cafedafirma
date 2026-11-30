import { cleanText, json, preflight, readJson } from "@/lib/api";
import {
  removeSubscription,
  saveSubscription,
  vapidKeys,
} from "@/lib/realtime";
import { storageKind } from "@/lib/store";
import { isPushEndpoint } from "@/lib/webpush";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function OPTIONS() {
  return preflight();
}

/**
 * GET /api/push → { enabled, publicKey }
 * Chave pública VAPID que a extensão usa para se inscrever. Sem banco
 * compartilhado não há o que avisar, então `enabled: false`.
 */
export async function GET() {
  if (storageKind() === "none") return json({ enabled: false, publicKey: null });
  try {
    const keys = await vapidKeys();
    return json({ enabled: Boolean(keys), publicKey: keys?.publicKey ?? null });
  } catch (error) {
    console.error("[api/push] GET", error);
    return json({ enabled: false, publicKey: null, error: "Falha ao preparar as chaves." }, 500);
  }
}

/** POST /api/push  body: { endpoint, who?, browser? } — inscreve ou renova. */
export async function POST(request: Request) {
  if (storageKind() === "none") return json({ ok: false, reason: "sem banco" });
  const payload = await readJson<{ endpoint?: unknown; who?: unknown; browser?: unknown }>(request);
  if (!isPushEndpoint(payload.endpoint)) {
    return json({ error: "Endpoint de push inválido." }, 400);
  }
  try {
    const saved = await saveSubscription({
      endpoint: payload.endpoint,
      who: cleanText(payload.who, 60),
      browser: cleanText(payload.browser, 20),
      at: Date.now(),
    });
    if (!saved) return json({ error: "Limite de navegadores inscritos atingido." }, 429);
    return json({ ok: true });
  } catch (error) {
    console.error("[api/push] POST", error);
    return json({ error: "Não foi possível guardar a inscrição." }, 500);
  }
}

/** DELETE /api/push?endpoint=... — a extensão desliga ou troca de site. */
export async function DELETE(request: Request) {
  if (storageKind() === "none") return json({ removed: false });
  const endpoint = new URL(request.url).searchParams.get("endpoint");
  if (!isPushEndpoint(endpoint)) return json({ error: "Endpoint de push inválido." }, 400);
  try {
    return json({ removed: await removeSubscription(endpoint) });
  } catch (error) {
    console.error("[api/push] DELETE", error);
    return json({ error: "Não foi possível remover a inscrição." }, 500);
  }
}
