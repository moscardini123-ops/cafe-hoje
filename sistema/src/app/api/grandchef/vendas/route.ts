import { criarClienteAdmin } from "@/lib/supabase/admin";

export const maxDuration = 60;

/**
 * Recebe as vendas de um dia do coletor do GrandChef (coletor.mjs, na raiz do repositório) e baixa o estoque
 * do Café Córrego pelas fichas técnicas. Nunca mexe no estoque da Casa (ver gc_baixar_dia no banco).
 * Autenticação: Bearer SISTEMA_TOKEN (ou CRON_SECRET, se SISTEMA_TOKEN não existir).
 */
export async function POST(req: Request) {
  const segredo = process.env.SISTEMA_TOKEN || process.env.CRON_SECRET;
  if (!segredo) return Response.json({ ok: false, erro: "Configure SISTEMA_TOKEN na Vercel." }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${segredo}`) return new Response("não autorizado", { status: 401 });

  let corpo: { dia?: string; pedidos?: number; faturamento?: number; itens?: unknown[] };
  try { corpo = await req.json(); } catch { return Response.json({ ok: false, erro: "JSON inválido" }, { status: 400 }); }
  if (!corpo.dia || !/^\d{4}-\d{2}-\d{2}$/.test(corpo.dia)) return Response.json({ ok: false, erro: "dia (AAAA-MM-DD) é obrigatório" }, { status: 400 });

  const supabase = criarClienteAdmin();
  const { data, error } = await supabase.rpc("gc_receber_dia", {
    p_dia: corpo.dia, p_pedidos: Number(corpo.pedidos ?? 0), p_faturamento: Number(corpo.faturamento ?? 0), p_itens: corpo.itens ?? [],
  });
  if (error) return Response.json({ ok: false, erro: error.message }, { status: 500 });
  return Response.json({ ok: true, resultado: data });
}
