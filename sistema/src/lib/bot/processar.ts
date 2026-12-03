import type { SupabaseClient } from "@supabase/supabase-js";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { brl, qtd } from "@/lib/tipos";
import { interpretar, carregarLocais, type AcaoBot, type Imagem } from "./interpretar";
import { transcrever, transcricaoConfigurada } from "./transcrever";
import {
  baixarArquivo, enviarMensagem, esc, mostrarDigitando, nomeDe, removerBotoes, responderClique,
  type CallbackTelegram, type MensagemTelegram, type UpdateTelegram,
} from "./telegram";

interface Usuario { chat_id: number; nome_telegram: string; perfil_id: string | null; local_padrao: string | null }
interface Pendente { acoes: AcaoBot[]; autor: number; perfil_id: string; nota_id?: string; nota_foto?: string }
interface Conversa {
  chat_id: number; pendente: Pendente | null;
  historico: { papel: "usuario" | "bot"; texto: string; em: string }[];
  ultimo_update_id: number | null;
}

const SIM = /^(sim|s|ok|okay|pode|confirma|confirmo|isso|certo|beleza|bora|manda|registra|👍|✅)[.! ]*$/i;
const NAO = /^(n[aã]o|cancela|cancelar|esquece|deixa|para|errado|❌)[.! ]*$/i;
const BOTOES_CONFIRMAR = [[{ texto: "✅ Registrar", dado: "sim" }, { texto: "❌ Cancelar", dado: "nao" }]];

const AJUDA = `Oi! Eu cuido do estoque do Café da Mantiqueira. É só me escrever (ou mandar áudio) do seu jeito:

🛒 <b>Comprei</b> 10 latas de Nescau 395 g, paguei R$ 180
🚚 <b>Levei</b> 2 kg de açúcar pro Córrego
🗑 <b>Joguei fora</b> 1 litro de leite que venceu
📋 <b>Contei</b> aqui em casa: 6 latas de milho
👩‍🍳 <b>Fiz</b> 2 receitas de pão da casa
❓ <b>Quanto tem</b> de farinha? O que está acabando? O que vence essa semana?

Eu mostro o que entendi e você toca em <b>Registrar</b>. Pode mandar <b>foto da nota</b> também: eu leio os itens e proponho a compra.`;

export async function processarUpdate(update: UpdateTelegram) {
  if (update.callback_query) return processarClique(update.callback_query, update.update_id);
  const msg = update.message ?? update.edited_message;
  if (!msg || msg.from?.is_bot) return;
  if (!["private", "group", "supergroup"].includes(msg.chat.type)) return;

  const chat_id = msg.chat.id;
  const grupo = msg.chat.type !== "private";
  const remetente = msg.from?.id ?? chat_id;
  const nome = nomeDe(msg.from);
  const supabase = criarClienteAdmin();

  const { u, conversa, novo } = await carregarEstado(supabase, remetente, nome, chat_id, update.update_id, grupo ? msg.chat.title ?? "grupo" : "", msg.chat.type);
  if (!novo) return; // Telegram reenviou um update já tratado

  const responderA = grupo ? msg.message_id : undefined;
  if (!u.perfil_id) {
    if (grupo && !msg.text && !msg.photo && !msg.voice) return;
    await enviarMensagem(chat_id, `Oi${nome ? ", " + esc(nome.split(" ")[0]) : ""}! Eu sou o assistente de estoque do Café da Mantiqueira, mas ${grupo ? "essa pessoa" : "você"} ainda não foi liberad${grupo ? "a" : "o"} para registrar.\n\nQuem administra o sistema libera em <b>Configurações → Telegram</b> o número:\n<code>${remetente}</code>`, { responderA });
    return;
  }

  try {
    if (msg.photo?.length) return await tratarFoto(supabase, u, conversa, msg, nome, grupo);

    let texto = (msg.text ?? "").trim();
    let prefixo = "";
    if (msg.voice || msg.audio) {
      if (!transcricaoConfigurada()) {
        await enviarMensagem(chat_id, "Ainda não consigo ouvir áudio: falta configurar a transcrição no sistema. Pode me escrever?", { responderA });
        return;
      }
      await mostrarDigitando(chat_id);
      const a = (msg.voice ?? msg.audio)!;
      const { bytes } = await baixarArquivo(a.file_id);
      texto = await transcrever(bytes, a.mime_type ?? "audio/ogg");
      if (!texto) {
        await enviarMensagem(chat_id, "Não entendi o áudio, ficou mudo para mim. Pode repetir?", { responderA });
        return;
      }
      prefixo = `🎤 <i>${esc(texto)}</i>\n\n`;
    }
    texto = texto.replace(/@\w+bot\b/gi, "").trim(); // menção ao bot em grupo
    if (!texto) return;
    if (/^\/(start|ajuda|help)/i.test(texto)) return void (await enviarMensagem(chat_id, AJUDA, { responderA }));

    if (conversa.pendente && SIM.test(texto)) return await confirmar(supabase, conversa, texto, chat_id, responderA);
    if (conversa.pendente && NAO.test(texto)) return await cancelar(supabase, conversa, texto, chat_id, responderA);

    await mostrarDigitando(chat_id);
    const r = await interpretar(supabase, texto, {
      nome: nome || u.nome_telegram,
      localPadrao: u.local_padrao,
      pendente: conversa.pendente,
      historico: conversa.historico.map(({ papel, texto }) => ({ papel, texto })),
      grupo,
    });
    await responderProposta(supabase, u, conversa, remetente, texto, r, prefixo, chat_id, responderA);
  } catch (e) {
    console.error("bot telegram", e);
    const m = e instanceof Error ? e.message : String(e);
    await enviarMensagem(chat_id, `Ops, deu um problema aqui do meu lado e não registrei nada. Tenta de novo daqui a pouco.\n<i>${esc(m).slice(0, 300)}</i>`, { responderA });
  }
}

/** Quem escreveu (telegram_usuarios, por pessoa) e a conversa (telegram_conversas, por chat/grupo). */
async function carregarEstado(supabase: SupabaseClient, remetente: number, nome: string, chat_id: number, update_id: number, titulo: string, tipo: string) {
  await supabase.from("telegram_usuarios").upsert({ chat_id: remetente, nome_telegram: nome, ultimo_contato: new Date().toISOString() }, { onConflict: "chat_id" });
  const [{ data: usuario }, { data: conversaExistente }] = await Promise.all([
    supabase.from("telegram_usuarios").select("*").eq("chat_id", remetente).single(),
    supabase.from("telegram_conversas").select("*").eq("chat_id", chat_id).maybeSingle(),
  ]);
  const conversa: Conversa = (conversaExistente as Conversa | null) ?? { chat_id, pendente: null, historico: [], ultimo_update_id: null };
  const novo = conversa.ultimo_update_id == null || update_id > conversa.ultimo_update_id;
  if (novo) {
    conversa.ultimo_update_id = update_id;
    await supabase.from("telegram_conversas").upsert({ chat_id, ultimo_update_id: update_id, tipo, titulo }, { onConflict: "chat_id" });
  }
  return { u: usuario as Usuario, conversa, novo };
}

async function processarClique(cq: CallbackTelegram, update_id: number) {
  const chat_id = cq.message?.chat.id;
  if (!chat_id) return void (await responderClique(cq.id));
  const supabase = criarClienteAdmin();
  const { u, conversa, novo } = await carregarEstado(supabase, cq.from.id, nomeDe(cq.from), chat_id, update_id, "", cq.message?.chat.type ?? "private");
  if (!novo) return void (await responderClique(cq.id));
  if (!u.perfil_id) return void (await responderClique(cq.id, "Você ainda não foi liberado para registrar."));
  await responderClique(cq.id);
  if (cq.message) await removerBotoes(chat_id, cq.message.message_id);
  if (!conversa.pendente) return void (await enviarMensagem(chat_id, "Esse pedido já foi resolvido."));
  if (cq.data === "sim") return await confirmar(supabase, conversa, "sim", chat_id);
  if (cq.data === "nao") return await cancelar(supabase, conversa, "não", chat_id);
}

async function confirmar(supabase: SupabaseClient, conversa: Conversa, texto: string, chat_id: number, responderA?: number) {
  try {
    const resumo = await aplicar(supabase, conversa.pendente!);
    await salvarConversa(supabase, chat_id, null, [...conversa.historico, h("usuario", texto), h("bot", resumo)]);
    await enviarMensagem(chat_id, resumo, { responderA });
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    await enviarMensagem(chat_id, `Não consegui registrar: <i>${esc(m).slice(0, 300)}</i>\nO pedido continua aqui; pode tentar de novo ou cancelar.`, { responderA, botoes: BOTOES_CONFIRMAR });
  }
}

async function cancelar(supabase: SupabaseClient, conversa: Conversa, texto: string, chat_id: number, responderA?: number) {
  await salvarConversa(supabase, chat_id, null, [...conversa.historico, h("usuario", texto), h("bot", "Cancelado.")]);
  await enviarMensagem(chat_id, "Tudo bem, não registrei nada. Se quiser, me escreve de novo como foi.", { responderA });
}

async function responderProposta(
  supabase: SupabaseClient, u: Usuario, conversa: Conversa, remetente: number, textoUsuario: string,
  r: Awaited<ReturnType<typeof interpretar>>, prefixo: string, chat_id: number, responderA?: number, nota?: { id: string; foto: string },
) {
  let saida = prefixo + esc(r.resposta);
  let pendente: Pendente | null = null;
  let botoes: typeof BOTOES_CONFIRMAR | undefined;
  const base = { autor: remetente, perfil_id: u.perfil_id!, nota_id: nota?.id ?? conversa.pendente?.nota_id, nota_foto: nota?.foto ?? conversa.pendente?.nota_foto };
  if (r.acoes.length && r.perguntas.length === 0) {
    saida += `\n\n${await resumirAcoes(supabase, r.acoes)}\n\nPosso registrar?`;
    pendente = { ...base, acoes: r.acoes };
    botoes = BOTOES_CONFIRMAR;
  } else if (r.perguntas.length) {
    saida += "\n\n" + r.perguntas.map((p) => `• ${esc(p)}`).join("\n");
    pendente = r.acoes.length ? { ...base, acoes: r.acoes } : conversa.pendente; // guarda o que já entendeu até a pessoa responder
  } else {
    pendente = conversa.pendente; // só uma pergunta/conversa: a proposta anterior continua valendo
  }
  const registroBot = r.resposta + (pendente && pendente !== conversa.pendente ? `\n[ações propostas: ${JSON.stringify(pendente.acoes)}]` : "");
  await salvarConversa(supabase, chat_id, pendente, [...conversa.historico, h("usuario", textoUsuario), h("bot", registroBot)]);
  await enviarMensagem(chat_id, saida, { responderA, botoes });
}

const h = (papel: "usuario" | "bot", texto: string) => ({ papel, texto, em: new Date().toISOString() });

async function salvarConversa(supabase: SupabaseClient, chat_id: number, pendente: Pendente | null, historico: Conversa["historico"]) {
  await supabase.from("telegram_conversas").upsert(
    { chat_id, pendente, historico: historico.slice(-12), atualizado_em: new Date().toISOString() },
    { onConflict: "chat_id" },
  );
}

/** Texto do que vai ser registrado. */
async function resumirAcoes(supabase: SupabaseClient, acoes: AcaoBot[]) {
  const locais = await carregarLocais(supabase);
  const ids = acoes.map((a) => a.insumo_id).filter((x): x is string => !!x);
  const pids = acoes.map((a) => a.produto_id).filter((x): x is string => !!x);
  const [{ data: insumos }, { data: produtos }] = await Promise.all([
    ids.length ? supabase.from("insumos").select("id, nome, marca, unidade").in("id", ids) : Promise.resolve({ data: [] as { id: string; nome: string; marca: string; unidade: string }[] }),
    pids.length ? supabase.from("produtos").select("id, nome").in("id", pids) : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
  ]);
  const nomeInsumo = (a: AcaoBot) => {
    if (a.tipo === "producao") return (produtos ?? []).find((p) => p.id === a.produto_id)?.nome ?? a.insumo_texto;
    const i = (insumos ?? []).find((x) => x.id === a.insumo_id);
    if (i) return `${i.nome}${i.marca ? ` ${i.marca}` : ""}`;
    return a.novo_insumo ? `${a.novo_insumo.nome}${a.novo_insumo.marca ? ` ${a.novo_insumo.marca}` : ""} (novo)` : a.insumo_texto;
  };
  const unidade = (a: AcaoBot) => (a.tipo === "producao" ? "porções" : (insumos ?? []).find((x) => x.id === a.insumo_id)?.unidade ?? a.novo_insumo?.unidade ?? "");
  const local = (id: string | null) => locais.find((l) => l.id === id)?.nome ?? "?";
  return acoes.map((a) => {
    const base = qtd(a.quantidade, unidade(a));
    const q = `${base}${a.como_contou && a.como_contou !== base ? ` (${a.como_contou})` : ""}`;
    switch (a.tipo) {
      case "compra": return `🛒 Compra em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}${a.custo_total ? `, ${brl(a.custo_total)}` : ", sem valor"}${a.validade ? `, vence ${a.validade.split("-").reverse().join("/")}` : ""}`;
      case "transferencia": return `🚚 ${local(a.origem_id)} → ${local(a.destino_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "saida": return `🗑 Saída em ${local(a.local_id)} (${a.motivo ?? "outro"}): <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "contagem": return `📋 Contagem em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b> = ${esc(q)}`;
      case "producao": return `👩‍🍳 Produção em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)} (baixa os insumos da ficha)`;
    }
  }).join("\n");
}

/** Cria insumos novos, completa locais padrão e aplica tudo pelo banco em nome do perfil de quem pediu. */
async function aplicar(supabase: SupabaseClient, p: Pendente) {
  const locais = await carregarLocais(supabase);
  const casa = (locais.find((l) => l.padrao) ?? locais[0]).id;
  const { data: autor } = await supabase.from("telegram_usuarios").select("local_padrao").eq("chat_id", p.autor).maybeSingle();
  const padrao = autor?.local_padrao ?? casa;
  const prontas = [];
  for (const a of p.acoes) {
    let insumo_id = a.insumo_id;
    if (a.tipo !== "producao" && !insumo_id && a.novo_insumo) {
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
    if (a.tipo === "producao" && !a.produto_id) throw new Error(`Não sei qual produto é "${a.insumo_texto}".`);
    if (a.tipo !== "producao" && !insumo_id) throw new Error(`Não sei qual insumo é "${a.insumo_texto}".`);
    prontas.push({
      tipo: a.tipo,
      insumo_id,
      produto_id: a.produto_id,
      quantidade: a.quantidade,
      custo_unitario: a.tipo === "compra" && a.custo_total ? a.custo_total / a.quantidade : null,
      local_id: a.local_id ?? (a.tipo === "compra" ? casa : padrao),
      origem_id: a.origem_id ?? casa,
      destino_id: a.destino_id,
      motivo: a.motivo ?? "outro",
      validade: a.validade,
      nota_foto: a.tipo === "compra" ? p.nota_foto ?? null : null,
      observacao: `via Telegram: ${a.como_contou || a.insumo_texto}`.slice(0, 200),
    });
  }
  const { data, error } = await supabase.rpc("bot_aplicar", { p_usuario: p.perfil_id, p_acoes: prontas });
  if (error) throw new Error(error.message);
  type Item = { insumo: string; unidade: string; quantidade: number; faltou: number };
  const resultados = data as { ok: boolean; tipo?: string; insumo?: string; quantidade?: number; erro?: string; faltou?: number; diferenca?: number; itens?: Item[] }[];
  const linhas = resultados.map((r) => {
    if (!r.ok) return `⚠️ ${esc(r.insumo ?? "")}: ${esc(r.erro ?? "erro")}`;
    if (r.tipo === "producao") {
      const itens = (r.itens ?? []).map((i) => `   – ${esc(i.insumo)} ${qtd(Number(i.quantidade), i.unidade)}${Number(i.faltou) > 0 ? ` (faltaram ${qtd(Number(i.faltou))})` : ""}`).join("\n");
      return `✅ ${esc(r.insumo ?? "")}: ${qtd(Number(r.quantidade ?? 0))} porções\n${itens}`;
    }
    const extra = r.faltou && Number(r.faltou) > 0 ? ` (faltaram ${qtd(Number(r.faltou))} no estoque)` : r.tipo === "contagem" && r.diferenca != null ? ` (diferença ${Number(r.diferenca) > 0 ? "+" : ""}${qtd(Number(r.diferenca))})` : "";
    return `✅ ${esc(r.insumo ?? "")}: ${qtd(Number(r.quantidade ?? 0))}${extra}`;
  });
  const todosOk = resultados.every((r) => r.ok);
  if (p.nota_id && resultados.some((r) => r.ok && r.tipo === "compra")) {
    await supabase.from("notas_pendentes").update({ processada_em: new Date().toISOString(), processada_por: p.perfil_id }).eq("id", p.nota_id);
  }
  return `${todosOk ? "Registrado!" : "Registrei o que deu:"}\n${linhas.join("\n")}`;
}

/** Foto: guarda na Caixa de notas e tenta ler os itens para propor a compra. */
async function tratarFoto(supabase: SupabaseClient, u: Usuario, conversa: Conversa, msg: MensagemTelegram, nome: string, grupo: boolean) {
  const chat_id = msg.chat.id;
  const responderA = grupo ? msg.message_id : undefined;
  await mostrarDigitando(chat_id);
  const maior = msg.photo![msg.photo!.length - 1];
  const { bytes, caminho } = await baixarArquivo(maior.file_id);
  const ext = (caminho.split(".").pop() || "jpg").toLowerCase();
  const media_type: Imagem["media_type"] = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const destino = `${hoje}/telegram-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from("notas").upload(destino, Buffer.from(bytes), { contentType: media_type });
  if (up.error) throw new Error(up.error.message);
  const locais = await carregarLocais(supabase);
  const local_id = u.local_padrao ?? (locais.find((l) => l.padrao) ?? locais[0]).id;
  const { data: nota, error } = await supabase.from("notas_pendentes")
    .insert({ local_id, foto: destino, observacao: (msg.caption ?? "").trim() || "via Telegram", enviada_por: u.perfil_id })
    .select("id").single();
  if (error) throw new Error(error.message);

  const legenda = (msg.caption ?? "").trim();
  const r = await interpretar(supabase, legenda ? `Foto da nota. A pessoa escreveu junto: "${legenda}"` : "Foto da nota de compra.", {
    nome: nome || u.nome_telegram,
    localPadrao: u.local_padrao,
    pendente: conversa.pendente,
    historico: conversa.historico.map(({ papel, texto }) => ({ papel, texto })),
    grupo,
  }, { data: Buffer.from(bytes).toString("base64"), media_type });

  const prefixo = `📸 Foto guardada na <b>Caixa de notas</b>.\n\n`;
  await responderProposta(supabase, u, conversa, msg.from?.id ?? chat_id, `[foto da nota]${legenda ? " " + legenda : ""}`, r, prefixo, chat_id, responderA, { id: nota.id, foto: destino });
}
