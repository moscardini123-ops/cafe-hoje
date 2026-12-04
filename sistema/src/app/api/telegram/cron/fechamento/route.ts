import { rodarFechamento } from "@/lib/bot/rotina";

export const maxDuration = 60;

/** Chamado pelo cron da Vercel às 21h (0h UTC): movimentações do dia para quem recebe avisos. */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return Response.json({ ok: false, erro: "Configure CRON_SECRET na Vercel." }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${segredo}`) return new Response("não autorizado", { status: 401 });
  const r = await rodarFechamento();
  return Response.json({ ok: true, ...r });
}
