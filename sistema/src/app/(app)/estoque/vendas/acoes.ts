"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";

async function exigirGestor() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims?.sub as string | undefined;
  if (!uid) throw new Error("Sem sessão");
  const { data: perfil } = await supabase.from("perfis").select("papel").eq("id", uid).maybeSingle();
  if (!perfil || !["admin", "gerente"].includes(perfil.papel)) throw new Error("Só gestores mexem aqui.");
  return supabase;
}

function voltarCom(msg: string): never {
  revalidatePath("/estoque/vendas");
  redirect(`/estoque/vendas?msg=${encodeURIComponent(msg)}`);
}

/** Reaplica no Córrego o que ainda não foi baixado dos dias em que esse produto apareceu. */
async function reprocessarPendentes(supabase: Awaited<ReturnType<typeof criarClienteServidor>>, chave?: string) {
  let q = supabase.from("vendas_gc_itens").select("dia, quantidade, baixado");
  if (chave) q = q.eq("chave", chave);
  const { data } = await q;
  const dias = [...new Set((data ?? []).filter((x) => Number(x.quantidade) !== Number(x.baixado)).map((x) => x.dia as string))].sort();
  let baixados = 0;
  for (const dia of dias) {
    const { data: r, error } = await supabase.rpc("gc_baixar_dia", { p_dia: dia });
    if (error) throw new Error(error.message);
    baixados += Number((r as { rodada?: { itens?: number } })?.rodada?.itens ?? 0);
  }
  return { dias: dias.length, baixados };
}

export async function salvarMapa(formData: FormData) {
  const supabase = await exigirGestor();
  const chave = String(formData.get("chave") || "");
  const produto_id = String(formData.get("produto_id") || "") || null;
  const insumo_id = produto_id ? null : String(formData.get("insumo_id") || "") || null;
  const fator = Number(String(formData.get("fator") || "1").replace(",", ".")) || 1;
  const ignorar = formData.get("ignorar") === "on";
  const { error } = await supabase.from("grandchef_produtos").update({ produto_id, insumo_id, fator, ignorar }).eq("chave", chave);
  if (error) throw new Error(error.message);
  let msg = "De/para salvo.";
  if (produto_id || insumo_id || ignorar) {
    try {
      const r = await reprocessarPendentes(supabase, chave);
      if (r.dias) msg += ` ${r.baixados} baixa${r.baixados === 1 ? "" : "s"} aplicada${r.baixados === 1 ? "" : "s"} em ${r.dias} dia${r.dias === 1 ? "" : "s"} pendente${r.dias === 1 ? "" : "s"}.`;
    } catch (e) {
      msg += ` Não consegui reprocessar: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  voltarCom(msg);
}

export async function reprocessarDia(formData: FormData) {
  const supabase = await exigirGestor();
  const dia = String(formData.get("dia") || "");
  const { data, error } = await supabase.rpc("gc_baixar_dia", { p_dia: dia });
  if (error) voltarCom(`Erro ao reprocessar ${dia}: ${error.message}`);
  const r = data as { rodada?: { itens?: number }; sem_mapa?: unknown[]; faltas?: unknown[] };
  voltarCom(`Dia ${dia.split("-").reverse().join("/")}: ${r?.rodada?.itens ?? 0} produto(s) baixado(s) agora, ${r?.sem_mapa?.length ?? 0} sem de/para, ${r?.faltas?.length ?? 0} item(ns) sem saldo.`);
}
