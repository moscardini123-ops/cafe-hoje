import { rodarRotina } from "@/lib/bot/rotina";

export const maxDuration = 60;

/** Chamado pelo cron da Vercel uma vez por dia (ver vercel.json). */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return Response.json({ ok: false, erro: "Configure CRON_SECRET na Vercel." }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${segredo}`) return new Response("não autorizado", { status: 401 });
  const r = await rodarRotina();
  return Response.json({ ok: true, ...r });
}
