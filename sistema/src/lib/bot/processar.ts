import type { SupabaseClient } from "@supabase/supabase-js";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { brl, qtd } from "@/lib/tipos";
import { interpretar, carregarCatalogo, type AcaoBot } from "./interpretar";
import { baixarArquivo, enviarMensagem, esc, type MensagemTelegram, type UpdateTelegram } from "./telegram";

interface Usuario { chat_id: number; nome_telegram: string; perfil_id: string | null; local_padrao: string | null }
interface Conversa { chat_id: number; pendente: { acoes: AcaoBot[] } | null; historico: { papel: "usuario" | "bot"; texto: string; em: string }[]; ultimo_update_id: number | null }

const SIM = /^(sim|s|ok|okay|pode|confirma|confirmo|isso|certo|beleza|bora|manda|registra|👍|✅)[.! ]*$/i;
const NAO = /^(n[aã]o|cancela|cancelar|esquece|deixa|para|errado|❌)[.! ]*$/i;

const AJUDA = `Oi! Eu cuido do estoque do Café da Mantiqueira. É só me escrever do seu jeito:

🛒 <b>Comprei</b> 10 latas de Nescau 395 g, paguei R$ 180
🚚 <b>Levei</b> 2 kg de açúcar pro Córrego
🗑 <b>Joguei fora</b> 1 litro de leite que venceu
📋 <b>Contei</b> aqui em casa: 6 latas de milho
❓ <b>Quanto tem</b> de farinha?

Eu confirmo o que entendi e você responde <b>sim</b> para registrar. Pode mandar <b>foto da nota</b> também, que eu guardo na Caixa de notas.`;

export async function processarUpdate(update: UpdateTelegram) {
  const msg = update.message ?? update.edited_message;
  if (!msg || msg.chat.type !== "private") return;
  const chat_id = msg.chat.id;
  const nome = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || msg.from?.username || "";
  const supabase = criarClienteAdmin();

  await supabase.from("telegram_usuarios").upsert({ chat_id, nome_telegram: nome, ultimo_contato: new Date().toISOString() }, { onConflict: "chat_id" });
  const [{ data: usuario }, { data: conversaExistente }] = await Promise.all([
    supabase.from("telegram_usuarios").select("*").eq("chat_id", chat_id).single(),
    supabase.from("telegram_conversas").select("*").eq("chat_id", chat_id).maybeSingle(),
  ]);
  const u = usuario as Usuario;
  const conversa: Conversa = (conversaExistente as Conversa | null) ?? { chat_id, pendente: null, historico: [], ultimo_update_id: null };
  if (conversa.ultimo_update_id != null && update.update_id <= conversa.ultimo_update_id) return; // já processado
  conversa.ultimo_update_id = update.update_id;
  await supabase.from("telegram_conversas").upsert({ chat_id, ultimo_update_id: update.update_id }, { onConflict: "chat_id" });

  if (!u.perfil_id) {
    await enviarMensagem(chat_id, `Oi${nome ? ", " + esc(nome.split(" ")[0]) : ""}! Eu sou o assistente de estoque do Café da Mantiqueira, mas ainda não fui liberado para você.\n\nPeça para quem administra o sistema liberar este número em <b>Configurações → Telegram</b>:\n<code>${chat_id}</code>`);
    return;
  }

  try {
    if (msg.photo?.length) {
      await guardarFotoNota(supabase, u, msg);
      return;
    }
    const texto = (msg.text ?? "").trim();
    if (!texto) return;
    if (/^\/(start|ajuda|help)/i.test(texto)) {
      await enviarMensagem(chat_id, AJUDA);
      return;
    }

    if (conversa.pendente && SIM.test(texto)) {
      const resumo = await aplicar(supabase, u, conversa.pendente.acoes);
      await salvarConversa(supabase, chat_id, null, [...conversa.historico, h("usuario", texto), h("bot", resumo)]);
      await enviarMensagem(chat_id, resumo);
      return;
    }
    if (conversa.pendente && NAO.test(texto)) {
      await salvarConversa(supabase, chat_id, null, [...conversa.historico, h("usuario", texto), h("bot", "Cancelado.")]);
      await enviarMensagem(chat_id, "Tudo bem, não registrei nada. Se quiser, me escreve de novo como foi.");
      return;
    }

    const r = await interpretar(supabase, texto, {
      nome: nome || u.nome_telegram,
      localPadrao: u.local_padrao,
      pendente: conversa.pendente,
      historico: conversa.historico.map(({ papel, texto }) => ({ papel, texto })),
    });

    let saida = esc(r.resposta);
    let pendente: Conversa["pendente"] = null;
    if (r.acoes.length && r.perguntas.length === 0) {
      const { texto: resumo } = await resumirAcoes(supabase, r.acoes);
      saida += `\n\n${resumo}\n\nPosso registrar? Responda <b>sim</b> ou me corrija.`;
      pendente = { acoes: r.acoes };
    } else if (r.perguntas.length) {
      saida += "\n\n" + r.perguntas.map((p) => `• ${esc(p)}`).join("\n");
      pendente = r.acoes.length ? { acoes: r.acoes } : conversa.pendente; // guarda o que já entendeu até a pessoa responder
    } else {
      pendente = conversa.pendente; // foi só uma pergunta/conversa: a proposta anterior continua valendo
    }
    await salvarConversa(supabase, chat_id, pendente, [...conversa.historico, h("usuario", texto), h("bot", r.resposta + (pendente ? `\n[ações propostas: ${JSON.stringify(pendente.acoes)}]` : ""))]);
    await enviarMensagem(chat_id, saida);
  } catch (e) {
    console.error("bot telegram", e);
    const m = e instanceof Error ? e.message : String(e);
    await enviarMensagem(chat_id, `Ops, deu um problema aqui do meu lado e não registrei nada. Tenta de novo daqui a pouco.\n<i>${esc(m).slice(0, 300)}</i>`);
  }
}

const h = (papel: "usuario" | "bot", texto: string) => ({ papel, texto, em: new Date().toISOString() });

async function salvarConversa(supabase: SupabaseClient, chat_id: number, pendente: Conversa["pendente"], historico: Conversa["historico"]) {
  await supabase.from("telegram_conversas").upsert(
    { chat_id, pendente, historico: historico.slice(-12), atualizado_em: new Date().toISOString() },
    { onConflict: "chat_id" },
  );
}

/** Nomes dos insumos e unidades para montar textos. */
async function resumirAcoes(supabase: SupabaseClient, acoes: AcaoBot[]) {
  const { locais } = await carregarCatalogo(supabase);
  const ids = acoes.map((a) => a.insumo_id).filter((x): x is string => !!x);
  const { data: insumos } = ids.length ? await supabase.from("insumos").select("id, nome, marca, unidade").in("id", ids) : { data: [] };
  const nomeInsumo = (a: AcaoBot) => {
    const i = (insumos ?? []).find((x) => x.id === a.insumo_id);
    if (i) return `${i.nome}${i.marca ? ` ${i.marca}` : ""}`;
    return a.novo_insumo ? `${a.novo_insumo.nome}${a.novo_insumo.marca ? ` ${a.novo_insumo.marca}` : ""} (novo)` : a.insumo_texto;
  };
  const unidade = (a: AcaoBot) => (insumos ?? []).find((x) => x.id === a.insumo_id)?.unidade ?? a.novo_insumo?.unidade ?? "";
  const local = (id: string | null) => locais.find((l) => l.id === id)?.nome ?? "?";
  const linhas = acoes.map((a) => {
    const q = `${qtd(a.quantidade, unidade(a))}${a.como_contou && a.como_contou !== qtd(a.quantidade, unidade(a)) ? ` (${a.como_contou})` : ""}`;
    switch (a.tipo) {
      case "compra": return `🛒 Compra em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}${a.custo_total ? `, ${brl(a.custo_total)}` : ", sem valor"}${a.validade ? `, vence ${a.validade.split("-").reverse().join("/")}` : ""}`;
      case "transferencia": return `🚚 ${local(a.origem_id)} → ${local(a.destino_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "saida": return `🗑 Saída em ${local(a.local_id)} (${a.motivo ?? "outro"}): <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "contagem": return `📋 Contagem em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b> = ${esc(q)}`;
    }
  });
  return { texto: linhas.join("\n"), locais };
}

/** Cria insumos novos, completa locais padrão e aplica tudo pelo banco em nome do perfil da pessoa. */
async function aplicar(supabase: SupabaseClient, u: Usuario, acoes: AcaoBot[]) {
  const { locais } = await carregarCatalogo(supabase);
  const casa = (locais.find((l) => l.padrao) ?? locais[0]).id;
  const padrao = u.local_padrao ?? casa;
  const prontas = [];
  for (const a of acoes) {
    let insumo_id = a.insumo_id;
    if (!insumo_id && a.novo_insumo) {
      const n = a.novo_insumo;
      const { data: existente } = await supabase.from("insumos").select("id").ilike("nome", n.nome).maybeSingle();
      if (existente) insumo_id = existente.id;
      else {
        const { data, error } = await supabase.from("insumos").insert({
          nome: n.nome, marca: n.marca, unidade: n.unidade, embalagem_qtd: n.embalagem_qtd, embalagem_nome: n.embalagem_nome, categoria: "Geral", tipo: "producao",
        }).select("id").single();
        if (error) throw new Error(`Não consegui criar o insumo ${n.nome}: ${error.message}`);
        insumo_id = data.id;
      }
    }
    if (!insumo_id) throw new Error(`Não sei qual insumo é "${a.insumo_texto}".`);
    prontas.push({
      tipo: a.tipo,
      insumo_id,
      quantidade: a.quantidade,
      custo_unitario: a.tipo === "compra" && a.custo_total ? a.custo_total / a.quantidade : null,
      local_id: a.local_id ?? (a.tipo === "compra" ? casa : padrao),
      origem_id: a.origem_id ?? casa,
      destino_id: a.destino_id,
      motivo: a.motivo ?? "outro",
      validade: a.validade,
      observacao: `via Telegram: ${a.como_contou || a.insumo_texto}`.slice(0, 200),
    });
  }
  const { data, error } = await supabase.rpc("bot_aplicar", { p_usuario: u.perfil_id, p_acoes: prontas });
  if (error) throw new Error(error.message);
  const resultados = data as { ok: boolean; tipo?: string; insumo?: string; quantidade?: number; erro?: string; faltou?: number; diferenca?: number }[];
  const linhas = resultados.map((r) => {
    if (!r.ok) return `⚠️ ${esc(r.insumo ?? "")}: ${esc(r.erro ?? "erro")}`;
    const extra = r.faltou && Number(r.faltou) > 0 ? ` (faltaram ${qtd(Number(r.faltou))} no estoque)` : r.tipo === "contagem" && r.diferenca != null ? ` (diferença ${Number(r.diferenca) > 0 ? "+" : ""}${qtd(Number(r.diferenca))})` : "";
    return `✅ ${esc(r.insumo ?? "")}: ${qtd(Number(r.quantidade ?? 0))}${extra}`;
  });
  const todosOk = resultados.every((r) => r.ok);
  return `${todosOk ? "Registrado!" : "Registrei o que deu:"}\n${linhas.join("\n")}`;
}

async function guardarFotoNota(supabase: SupabaseClient, u: Usuario, msg: MensagemTelegram) {
  const maior = msg.photo![msg.photo!.length - 1];
  const { bytes, caminho } = await baixarArquivo(maior.file_id);
  const ext = (caminho.split(".").pop() || "jpg").toLowerCase();
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const destino = `${hoje}/telegram-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from("notas").upload(destino, Buffer.from(bytes), { contentType: ext === "png" ? "image/png" : "image/jpeg" });
  if (up.error) throw new Error(up.error.message);
  const { locais } = await carregarCatalogo(supabase);
  const local_id = u.local_padrao ?? (locais.find((l) => l.padrao) ?? locais[0]).id;
  const { error } = await supabase.from("notas_pendentes").insert({ local_id, foto: destino, observacao: (msg.caption ?? "").trim(), enviada_por: u.perfil_id });
  if (error) throw new Error(error.message);
  const nomeLocal = locais.find((l) => l.id === local_id)?.nome ?? "";
  await enviarMensagem(msg.chat.id, `📸 Foto guardada na <b>Caixa de notas</b> (${esc(nomeLocal)}). Quem cuida do estoque lança depois.${msg.caption ? "" : "\n\nDica: se escrever junto o que comprou e quanto pagou, eu já registro na hora."}`);
}
