import { criarClienteAdmin } from "@/lib/supabase/admin";
import { qtd } from "@/lib/tipos";
import { carregarLocais } from "./interpretar";
import { enviarMensagem, esc } from "./telegram";

interface Linha {
  id: string; nome: string; marca: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string; estoque_minimo: number; contar_semanal: boolean;
  local_id: string; local_nome: string; saldo: number; valor_estoque: number; proximo_vencimento: string | null; qtd_vencida: number; qtd_vencendo_7d: number; abaixo_minimo: boolean;
}
interface Destinatario { chat_id: number; perfil_id: string | null; local_padrao: string | null; avisos: boolean; lembrete_contagem: boolean }

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const emb = (q: number, l: Linha) => (l.embalagem_qtd && l.embalagem_qtd > 0 && !(l.embalagem_qtd === 1 && ["un", "pct", "cx"].includes(l.unidade))
  ? `${Number((q / l.embalagem_qtd).toFixed(1)).toLocaleString("pt-BR")} ${l.embalagem_nome || "emb."}${q / l.embalagem_qtd !== 1 ? "s" : ""} (${qtd(q, l.unidade)})`
  : qtd(q, l.unidade));

export function ehSegunda() {
  return new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Sao_Paulo" }) === "Mon";
}

/** Rotina diária: avisos de estoque para quem pediu e, na segunda, lembrete de contagem. */
export async function rodarRotina(opts: { forcarLembrete?: boolean; soAvisos?: boolean; soLembrete?: boolean } = {}) {
  const supabase = criarClienteAdmin();
  const [{ data: dest }, { data: linhas }, locais, { count: notas }] = await Promise.all([
    supabase.from("telegram_usuarios").select("chat_id, perfil_id, local_padrao, avisos, lembrete_contagem").not("perfil_id", "is", null),
    supabase.from("v_estoque_local").select("id, nome, marca, unidade, embalagem_qtd, embalagem_nome, estoque_minimo, contar_semanal, local_id, local_nome, saldo, valor_estoque, proximo_vencimento, qtd_vencida, qtd_vencendo_7d, abaixo_minimo").eq("ativo", true).order("nome"),
    carregarLocais(supabase),
    supabase.from("notas_pendentes").select("id", { count: "exact", head: true }).is("processada_em", null),
  ]);
  const destinatarios = (dest ?? []) as Destinatario[];
  const todas = (linhas ?? []) as Linha[];
  const casa = (locais.find((l) => l.padrao) ?? locais[0])?.id;
  let avisosEnviados = 0, lembretesEnviados = 0;

  // ---- Avisos ----
  if (!opts.soLembrete) {
    const vencidos = todas.filter((l) => Number(l.qtd_vencida) > 0);
    const vencendo = todas.filter((l) => Number(l.qtd_vencida) === 0 && Number(l.qtd_vencendo_7d) > 0);
    // mínimo é por insumo (somando unidades): compara o total com o mínimo
    const porInsumo = new Map<string, Linha[]>();
    for (const l of todas) porInsumo.set(l.id, [...(porInsumo.get(l.id) ?? []), l]);
    const abaixo = [...porInsumo.values()].filter((ls) => Number(ls[0].estoque_minimo) > 0 && ls.reduce((s, l) => s + Number(l.saldo), 0) < Number(ls[0].estoque_minimo));
    const blocos: string[] = [];
    if (vencidos.length) blocos.push(`⛔ <b>Vencidos</b>\n${vencidos.map((l) => `• ${esc(l.nome)} em ${esc(l.local_nome)}: ${emb(Number(l.qtd_vencida), l)}`).join("\n")}`);
    if (vencendo.length) blocos.push(`⏳ <b>Vencem em 7 dias</b>\n${vencendo.map((l) => `• ${esc(l.nome)} em ${esc(l.local_nome)}: ${emb(Number(l.qtd_vencendo_7d), l)}${l.proximo_vencimento ? `, dia ${dataBR(l.proximo_vencimento)}` : ""}`).join("\n")}`);
    if (abaixo.length) blocos.push(`📉 <b>Abaixo do mínimo</b>\n${abaixo.map((ls) => `• ${esc(ls[0].nome)}: ${emb(ls.reduce((s, l) => s + Number(l.saldo), 0), ls[0])} (mínimo ${qtd(Number(ls[0].estoque_minimo), ls[0].unidade)})`).join("\n")}`);
    if ((notas ?? 0) > 0) blocos.push(`🧾 <b>${notas} nota${notas === 1 ? "" : "s"}</b> na Caixa de notas esperando lançamento.`);
    if (blocos.length) {
      const texto = `Bom dia! Resumo do estoque de hoje:\n\n${blocos.join("\n\n")}`;
      for (const d of destinatarios.filter((d) => d.avisos)) {
        await enviarMensagem(d.chat_id, texto);
        avisosEnviados++;
      }
    }
  }

  // ---- Lembrete de contagem (segunda-feira) ----
  if (!opts.soAvisos && (opts.forcarLembrete || ehSegunda())) {
    for (const d of destinatarios.filter((d) => d.lembrete_contagem)) {
      const local = d.local_padrao ?? casa;
      const nomeLocal = locais.find((l) => l.id === local)?.nome ?? "";
      const doLocal = todas.filter((l) => l.local_id === local);
      let itens = doLocal.filter((l) => l.contar_semanal);
      if (!itens.length) itens = [...doLocal].filter((l) => Number(l.saldo) > 0).sort((a, b) => Number(b.valor_estoque) - Number(a.valor_estoque)).slice(0, 8);
      if (!itens.length) continue;
      const lista = itens.map((l) => `• ${esc(l.nome)}${l.marca ? ` ${esc(l.marca)}` : ""}${l.embalagem_qtd && l.embalagem_nome ? ` (${esc(l.embalagem_nome)}s)` : ` (${l.unidade})`}`).join("\n");
      await enviarMensagem(d.chat_id, `Bom dia! Hoje é dia de contar os itens mais importantes em <b>${esc(nomeLocal)}</b>:\n\n${lista}\n\nÉ só me responder, por exemplo: "Contei: Nescau 12 latas, café 3 kg". Pode ser por áudio.`);
      lembretesEnviados++;
    }
  }
  return { avisosEnviados, lembretesEnviados, destinatarios: destinatarios.length };
}
