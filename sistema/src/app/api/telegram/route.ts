import { processarUpdate } from "@/lib/bot/processar";
import { segredoWebhook, type UpdateTelegram } from "@/lib/bot/telegram";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (req.headers.get("x-telegram-bot-api-secret-token") !== segredoWebhook()) {
    return new Response("não autorizado", { status: 401 });
  }
  const update = (await req.json()) as UpdateTelegram;
  await processarUpdate(update);
  return Response.json({ ok: true });
}

export function GET() {
  return Response.json({ ok: true, bot: "cafe-mantiqueira" });
}
