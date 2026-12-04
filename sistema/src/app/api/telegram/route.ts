import { processarUpdate } from "@/lib/bot/processar";
import { chamarTelegram, segredoWebhook, type UpdateTelegram } from "@/lib/bot/telegram";

export const maxDuration = 300; // listas grandes levam mais de 1 minuto para interpretar

const PRECISA = ["message", "edited_message", "callback_query"];
let webhookConferido = false;

/**
 * Garante que o Telegram entrega cliques de botão (callback_query) e não só mensagens.
 * Roda uma vez por instância: se o webhook estiver registrado sem esses eventos, registra de novo.
 */
async function garantirWebhook(req: Request) {
  if (webhookConferido) return;
  webhookConferido = true;
  try {
    const info = await chamarTelegram<{ url?: string; allowed_updates?: string[] }>("getWebhookInfo");
    const permitidos = info.allowed_updates ?? [];
    const falta = permitidos.length > 0 && PRECISA.some((u) => !permitidos.includes(u));
    if (!falta) return;
    const host = process.env.NEXT_PUBLIC_SITE_URL || `https://${req.headers.get("x-forwarded-host") || req.headers.get("host")}`;
    await chamarTelegram("setWebhook", { url: `${host.replace(/\/$/, "")}/api/telegram`, secret_token: segredoWebhook(), allowed_updates: PRECISA });
    console.log("Telegram: webhook registrado de novo com", PRECISA.join(", "));
  } catch (e) {
    console.error("Telegram: não consegui conferir o webhook:", e instanceof Error ? e.message : e);
  }
}

export async function POST(req: Request) {
  if (req.headers.get("x-telegram-bot-api-secret-token") !== segredoWebhook()) {
    return new Response("não autorizado", { status: 401 });
  }
  const update = (await req.json()) as UpdateTelegram;
  await garantirWebhook(req);
  await processarUpdate(update);
  return Response.json({ ok: true });
}

export function GET() {
  return Response.json({ ok: true, bot: "cafe-mantiqueira" });
}
