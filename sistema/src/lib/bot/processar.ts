import type { SupabaseClient } from "@supabase/supabase-js";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { brl, qtd } from "@/lib/tipos";
import { interpretar, carregarLocais, type AcaoBot, type Imagem } from "./interpretar";
import { textoFechamento } from "./rotina";
import { transcrever, transcricaoConfigurada } from "./transcrever";
import {
  baixarArquivo, cabecalho, enviarAck, enviarMensagem, esc, mostrarDigitando, nomeDe, removerBotoes, responderClique,
  type Botao, type CallbackTelegram, type MensagemTelegram, type OpcoesEnvio, type UpdateTelegram,
} from "./telegram";

interface Usuario { chat_id: number; nome_telegram: string; perfil_id: string | null; local_padrao: string | null }
interface Pendente { acoes: AcaoBot[]; autor: number; perfil_id: string; nota_id?: string; nota_foto?: string; rascunho?: boolean; em?: string }
interface UltimoRegistro { em: string; perfil_id: string; autor: number; resumo: string }
interface Conversa {
  chat_id: number; pendente: Pendente | null; ultimo_registro: UltimoRegistro | null;
  historico: { papel: "usuario" | "bot"; texto: string; em: string }[];
  ultimo_update_id: number | null;
  fila?: MensagemTelegram[] | null;
}

/** Travas de proteção: uma mensagem por vez por chat, proposta expira, mensagem repetida pede confirmação. */
const PENDENTE_VALIDA_MS = 3 * 3600e3;   // proposta sem confirmação por 3 h é descartada
const TRAVA_MAX_MS = 5 * 60e3;           // trava "presa" (função caiu) é ignorada depois de 5 min
const REPETIDA_JANELA_MS = 15 * 60e3;    // mensagem igual à anterior em 15 min pede confirmação
const horaBR = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const normalizar = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

const SIM = /^(sim|s|ok|okay|pode|confirma|confirmo|isso|certo|beleza|bora|manda|registra|👍|✅)[.! ]*$/i;
const NAO = /^(n[aã]o|cancela|cancelar|esquece|deixa|para|errado|❌)[.! ]*$/i;
const DESFAZ = /^(desfaz|desfazer|desfaça|reverte|reverter|volta atr[aá]s|apaga (o|a|esse|essa) [uú]ltim)/i;
const BOTOES_CONFIRMAR: Botao[][] = [[{ texto: "✅ Registrar", dado: "sim" }, { texto: "❌ Cancelar", dado: "nao" }]];

const AJUDA = `${cabecalho("🤖", "Como me usar")}Oi! Eu cuido do estoque do Café da Mantiqueira. É só me escrever (ou mandar áudio) do seu jeito:

🛒 <b>Comprei</b> 10 latas de Nescau 395 g, paguei R$ 180
🧾 <b>Foto da nota</b>: eu leio os itens e proponho a compra
🚚 <b>Levei</b> 2 kg de açúcar pro Córrego
📦 <b>Preciso</b> de 1 caixa de leite no Cambuí (pedido para a Casa)
🗑 <b>Joguei fora</b> 1 litro de leite que venceu
📋 <b>Contei</b> aqui em casa: 6 latas de milho
👩‍🍳 <b>Fiz</b> 2 receitas de pão da casa
📅 <b>Amanhã vamos fazer</b> 3 bolos (eu digo o que falta)
📝 <b>Mínimo</b> de açúcar é 5 kg · o leite agora é Piracanjuba
❓ <b>Quanto tem</b> de farinha? O que comprar? O que vence essa semana?
↩️ <b>Desfaz</b> o último

Eu mostro o que entendi e você toca em <b>Registrar</b>.`;

export async function processarUpdate(update: UpdateTelegram, opts: { daFila?: boolean } = {}) {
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
  if (!novo && !opts.daFila) return; // Telegram reenviou um update já tratado

  const responderA = grupo ? msg.message_id : undefined;
  if (!u.perfil_id) {
    if (grupo && !msg.text && !msg.photo && !msg.voice) return;
    await enviarMensagem(chat_id, `${cabecalho("🔒", "Acesso")}Oi${nome ? ", " + esc(nome.split(" ")[0]) : ""}! Eu sou o assistente de estoque do Café da Mantiqueira, mas ${grupo ? "essa pessoa" : "você"} ainda não foi liberad${grupo ? "a" : "o"} para registrar.\n\nQuem administra o sistema libera em <b>Configurações → Telegram</b> o número:\n<code>${remetente}</code>`, { responderA });
    return;
  }

  const env: OpcoesEnvio = { responderA, ack: null };

  // Trava: só uma mensagem por vez em cada chat. Se o bot ainda está tratando a anterior, esta entra na fila e é tratada em seguida, na ordem.
  if (!(await travar(supabase, chat_id))) {
    await supabase.from("telegram_conversas").update({ fila: [...(conversa.fila ?? []), msg] }).eq("chat_id", chat_id);
    await enviarAck(chat_id, "📥 Recebi. Estou terminando a mensagem anterior e já cuido desta.", responderA);
    return;
  }

  // Proposta antiga sem confirmação: descarta, para a mensagem nova não se misturar com ela.
  if (conversa.pendente?.em && Date.now() - new Date(conversa.pendente.em).getTime() > PENDENTE_VALIDA_MS) {
    const hora = horaBR(conversa.pendente.em);
    await salvarConversa(supabase, chat_id, null, conversa.historico);
    conversa.pendente = null;
    const textoSim = (msg.text ?? "").trim();
    if (SIM.test(textoSim) || NAO.test(textoSim)) {
      await destravar(supabase, chat_id);
      await enviarMensagem(chat_id, `${cabecalho("⌛", "Proposta antiga")}A proposta das ${hora} ficou mais de 3 horas sem confirmação e eu descartei. Se ainda valer, manda de novo o que quer registrar.`, env);
      return await drenarFila(supabase, chat_id, update.update_id);
    }
    await enviarMensagem(chat_id, `${cabecalho("⌛", "Proposta antiga")}A proposta das ${hora} ficou mais de 3 horas sem confirmação e eu descartei. Vou tratar só esta mensagem nova.`, env);
  }

  try {
    if (msg.photo?.length) {
      env.ack = await enviarAck(chat_id, "🔍 Lendo a nota, um instante…", responderA);
      return await tratarFoto(supabase, u, conversa, msg, nome, grupo, env);
    }

    let texto = (msg.text ?? "").trim();
    let prefixo = "";
    if (msg.voice || msg.audio) {
      if (!transcricaoConfigurada()) {
        await enviarMensagem(chat_id, `${cabecalho("🎧", "Áudio")}Ainda não consigo ouvir áudio: falta configurar a transcrição no sistema. Pode me escrever?`, env);
        return;
      }
      env.ack = await enviarAck(chat_id, "🎧 Ouvindo o áudio, um instante…", responderA);
      const a = (msg.voice ?? msg.audio)!;
      const { bytes } = await baixarArquivo(a.file_id);
      texto = await transcrever(bytes, a.mime_type ?? "audio/ogg");
      if (!texto) {
        await enviarMensagem(chat_id, `${cabecalho("🎧", "Áudio")}Não entendi o áudio, ficou mudo para mim. Pode repetir?`, env);
        return;
      }
      prefixo = `🎤 <i>${esc(texto)}</i>\n\n`;
    }
    texto = texto.replace(/@\w+bot\b/gi, "").trim(); // menção ao bot em grupo
    if (!texto) return;
    if (/^\/(start|ajuda|help)/i.test(texto)) return void (await enviarMensagem(chat_id, AJUDA, env));
    if (/^\/?(fechamento|resumo do dia|movimenta[çc][õo]es (de )?hoje)\s*$/i.test(texto)) {
      return void (await enviarMensagem(chat_id, await textoFechamento(supabase, await carregarLocais(supabase)), env));
    }

    if (conversa.pendente && SIM.test(texto)) {
      env.ack = env.ack ?? (await enviarAck(chat_id, "⏳ Registrando…", responderA));
      return await confirmar(supabase, conversa, texto, chat_id, env);
    }
    if (conversa.pendente && NAO.test(texto)) return await cancelar(supabase, conversa, texto, chat_id, env);
    if (!conversa.pendente && DESFAZ.test(texto) && texto.length < 60) return await proporDesfazer(supabase, conversa, texto, chat_id, env);

    env.ack = env.ack ?? (await enviarAck(chat_id, "⏳ Um instante, deixa eu ver…", responderA));
    await mostrarDigitando(chat_id);
    // Mensagem igual à anterior, pouco tempo depois e sem nada pendente: o modelo pergunta se é registro novo ou repetição.
    const anterior = [...conversa.historico].reverse().find((x) => x.papel === "usuario");
    const repetida = !!anterior && !conversa.pendente && normalizar(anterior.texto) === normalizar(texto) && Date.now() - new Date(anterior.em).getTime() < REPETIDA_JANELA_MS;
    const textoModelo = repetida
      ? `[AVISO DO SISTEMA: esta mensagem é idêntica à que a pessoa mandou às ${horaBR(anterior!.em)} e que já foi tratada (veja o histórico). Se aquela virou registro, NÃO proponha de novo: pergunte se é um registro NOVO (mais uma vez a mesma quantidade) ou se foi mandada repetida sem querer. Se era só uma pergunta, responda normalmente.]\n\n${texto}`
      : texto;
    const r = await interpretar(supabase, textoModelo, {
      nome: nome || u.nome_telegram,
      localPadrao: u.local_padrao,
      pendente: conversa.pendente,
      historico: conversa.historico.map(({ papel, texto }) => ({ papel, texto })),
      grupo,
    });
    await responderProposta(supabase, u, conversa, remetente, texto, r, prefixo, chat_id, env);
  } catch (e) {
    console.error("bot telegram", e);
    const m = e instanceof Error ? e.message : String(e);
    await enviarMensagem(chat_id, `${cabecalho("⚠️", "Deu problema")}Ops, deu um problema aqui do meu lado e não registrei nada. Tenta de novo daqui a pouco.\n<i>${esc(m).slice(0, 300)}</i>`, env);
  } finally {
    await destravar(supabase, chat_id);
  }
  await drenarFila(supabase, chat_id, update.update_id);
}

/** Tenta pegar a trava do chat. Falha se outra mensagem está sendo tratada há menos de 5 min. */
async function travar(supabase: SupabaseClient, chat_id: number) {
  const limite = new Date(Date.now() - TRAVA_MAX_MS).toISOString();
  const { data } = await supabase.from("telegram_conversas").update({ processando_em: new Date().toISOString() })
    .eq("chat_id", chat_id).or(`processando_em.is.null,processando_em.lt.${limite}`).select("chat_id");
  return (data?.length ?? 0) > 0;
}

async function destravar(supabase: SupabaseClient, chat_id: number) {
  await supabase.from("telegram_conversas").update({ processando_em: null }).eq("chat_id", chat_id);
}

/** Mensagens que chegaram enquanto o bot estava ocupado: trata uma a uma, na ordem. */
async function drenarFila(supabase: SupabaseClient, chat_id: number, update_id: number) {
  const { data } = await supabase.from("telegram_conversas").select("fila").eq("chat_id", chat_id).maybeSingle();
  const fila = ((data?.fila ?? []) as MensagemTelegram[]);
  if (!fila.length) return;
  await supabase.from("telegram_conversas").update({ fila: [] }).eq("chat_id", chat_id);
  for (const m of fila) await processarUpdate({ update_id, message: m }, { daFila: true });
}

/** Quem escreveu (telegram_usuarios, por pessoa) e a conversa (telegram_conversas, por chat/grupo). */
async function carregarEstado(supabase: SupabaseClient, remetente: number, nome: string, chat_id: number, update_id: number, titulo: string, tipo: string) {
  await supabase.from("telegram_usuarios").upsert({ chat_id: remetente, nome_telegram: nome, ultimo_contato: new Date().toISOString() }, { onConflict: "chat_id" });
  const [{ data: usuario }, { data: conversaExistente }] = await Promise.all([
    supabase.from("telegram_usuarios").select("*").eq("chat_id", remetente).single(),
    supabase.from("telegram_conversas").select("*").eq("chat_id", chat_id).maybeSingle(),
  ]);
  const conversa: Conversa = (conversaExistente as Conversa | null) ?? { chat_id, pendente: null, ultimo_registro: null, historico: [], ultimo_update_id: null };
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
  const env: OpcoesEnvio = { ack: null };
  try {
    if (cq.data === "desfazer") { env.ack = await enviarAck(chat_id, "⏳ Desfazendo…"); return await desfazer(supabase, conversa, chat_id, env); }
    if (cq.data === "manter") return void (await enviarMensagem(chat_id, `${cabecalho("↩️", "Desfazer")}Beleza, deixei como estava.`));
    if (!conversa.pendente) return void (await enviarMensagem(chat_id, `${cabecalho("ℹ️", "Aviso")}Esse pedido já foi resolvido.`));
    if (cq.data === "compra_faltas") return await mostrarCompraDoPlano(supabase, conversa, chat_id, env);
    if (cq.data === "sim") { env.ack = await enviarAck(chat_id, "⏳ Registrando…"); return await confirmar(supabase, conversa, "sim", chat_id, env); }
    if (cq.data === "nao") return await cancelar(supabase, conversa, "não", chat_id, env);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    await enviarMensagem(chat_id, `${cabecalho("⚠️", "Deu problema")}Ops, deu um problema: <i>${esc(m).slice(0, 300)}</i>`, env);
  }
}

async function confirmar(supabase: SupabaseClient, conversa: Conversa, texto: string, chat_id: number, env: OpcoesEnvio = {}) {
  if (conversa.pendente?.rascunho) return await mostrarCompraDoPlano(supabase, conversa, chat_id, env); // dupla confirmação do planejamento
  try {
    const { texto: resumo, em } = await aplicar(supabase, conversa.pendente!);
    const ultimo: UltimoRegistro | null = em ? { em, perfil_id: conversa.pendente!.perfil_id, autor: conversa.pendente!.autor, resumo } : conversa.ultimo_registro;
    await salvarConversa(supabase, chat_id, null, [...conversa.historico, h("usuario", texto), h("bot", semHtml(resumo))], ultimo);
    await enviarMensagem(chat_id, resumo + (em ? `\n\n<i>Errou algo? Mande "desfaz".</i>` : ""), env);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    await enviarMensagem(chat_id, `${cabecalho("⚠️", "Não registrei")}Não consegui registrar: <i>${esc(m).slice(0, 300)}</i>\nO pedido continua aqui; pode tentar de novo ou cancelar.`, { ...env, botoes: BOTOES_CONFIRMAR });
  }
}

async function cancelar(supabase: SupabaseClient, conversa: Conversa, texto: string, chat_id: number, env: OpcoesEnvio = {}) {
  await salvarConversa(supabase, chat_id, null, [...conversa.historico, h("usuario", texto), h("bot", "Cancelado.")]);
  await enviarMensagem(chat_id, `${cabecalho("🚫", "Cancelado")}Tudo bem, não registrei nada. Se quiser, me escreve de novo como foi.`, env);
}

// ---------- Desfazer ----------
async function proporDesfazer(supabase: SupabaseClient, conversa: Conversa, texto: string, chat_id: number, env: OpcoesEnvio = {}) {
  const ur = conversa.ultimo_registro;
  if (!ur) return void (await enviarMensagem(chat_id, `${cabecalho("↩️", "Desfazer")}Não tenho nenhum lançamento recente desta conversa para desfazer.`, env));
  const em = new Date(ur.em);
  const { data: movs } = await supabase.from("movimentos").select("tipo, motivo, quantidade, insumos(nome, unidade)")
    .eq("criado_por", ur.perfil_id).gte("criado_em", new Date(em.getTime() - 2000).toISOString()).lte("criado_em", new Date(em.getTime() + 2000).toISOString());
  type Mv = { tipo: string; motivo: string; quantidade: number; insumos: { nome: string; unidade: string } | null };
  const lista = ((movs ?? []) as unknown as Mv[]).map((m) => `• ${m.tipo === "entrada" ? "entrada" : "saída"} de ${esc(m.insumos?.nome ?? "?")}: ${qtd(Number(m.quantidade), m.insumos?.unidade)} (${m.motivo.replace(/_/g, " ")})`);
  if (!lista.length) return void (await enviarMensagem(chat_id, `${cabecalho("↩️", "Desfazer")}O último lançamento já não existe mais (talvez já tenha sido desfeito).`, env));
  await salvarConversa(supabase, chat_id, conversa.pendente, [...conversa.historico, h("usuario", texto), h("bot", "Propus desfazer o último lançamento.")], ur);
  await enviarMensagem(chat_id, `${cabecalho("↩️", "Desfazer o último lançamento")}Feito ${new Date(ur.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}:\n${lista.join("\n")}\n\nConfirma?`, {
    ...env, botoes: [[{ texto: "↩️ Desfazer", dado: "desfazer" }, { texto: "Deixar como está", dado: "manter" }]],
  });
}

async function desfazer(supabase: SupabaseClient, conversa: Conversa, chat_id: number, env: OpcoesEnvio = {}) {
  const ur = conversa.ultimo_registro;
  if (!ur) return void (await enviarMensagem(chat_id, `${cabecalho("↩️", "Desfazer")}Não há nada para desfazer.`, env));
  const { data, error } = await supabase.rpc("bot_desfazer", { p_usuario: ur.perfil_id, p_em: ur.em });
  if (error) throw new Error(error.message);
  const itens = data as { insumo: string; tipo: string; quantidade: number; unidade: string }[];
  const texto = itens.length ? `${cabecalho("↩️", "Desfeito")}${itens.map((i) => `• ${esc(i.insumo)}: ${qtd(Number(i.quantidade), i.unidade)} (${i.tipo})`).join("\n")}` : `${cabecalho("↩️", "Desfazer")}Não havia mais nada para desfazer.`;
  await salvarConversa(supabase, chat_id, conversa.pendente, [...conversa.historico, h("bot", semHtml(texto))], null);
  await enviarMensagem(chat_id, texto, env);
}

// ---------- Propostas ----------
async function responderProposta(
  supabase: SupabaseClient, u: Usuario, conversa: Conversa, remetente: number, textoUsuario: string,
  r: Awaited<ReturnType<typeof interpretar>>, prefixo: string, chat_id: number, env: OpcoesEnvio = {}, nota?: { id: string; foto: string },
) {
  const base = { autor: remetente, perfil_id: u.perfil_id!, nota_id: nota?.id ?? conversa.pendente?.nota_id, nota_foto: nota?.foto ?? conversa.pendente?.nota_foto, em: new Date().toISOString() };

  // Planejamento: calcula insumos e faltas; a compra só é montada depois de um clique (dupla confirmação).
  const planos = r.acoes.filter((a) => a.tipo === "planejamento");
  if (planos.length && r.perguntas.length === 0) {
    const { texto, faltas } = await calcularPlano(supabase, u, planos);
    let saida = cabecalho("📅", "Planejamento de produção") + prefixo + esc(r.resposta) + "\n\n" + texto;
    let pendente: Pendente | null = conversa.pendente;
    let botoes: Botao[][] | undefined;
    if (faltas.length) {
      pendente = { ...base, acoes: faltas, rascunho: true };
      botoes = [[{ texto: "🛒 Montar compra do que falta", dado: "compra_faltas" }]];
      saida += "\n\nSe quiser, eu monto a compra do que falta para você conferir e ajustar antes de registrar.";
    }
    await salvarConversa(supabase, chat_id, pendente, [...conversa.historico, h("usuario", textoUsuario), h("bot", `${r.resposta}\n${texto.replace(/<[^>]+>/g, "")}`)]);
    await enviarMensagem(chat_id, saida, { ...env, botoes });
    return;
  }

  const titulo = r.acoes.length && r.perguntas.length === 0 ? cabecalho("📝", "Conferir lançamento", nota ? "nota" : undefined)
    : r.perguntas.length ? cabecalho("❓", "Preciso de uma informação")
    : cabecalho("💬", "Resposta");
  let saida = titulo + prefixo + esc(r.resposta);
  let pendente: Pendente | null = null;
  let botoes: Botao[][] | undefined;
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
  await enviarMensagem(chat_id, saida, { ...env, botoes });
}

/** Soma a necessidade de insumos dos produtos planejados e compara com o saldo da unidade. */
async function calcularPlano(supabase: SupabaseClient, u: Usuario, planos: AcaoBot[]) {
  const locais = await carregarLocais(supabase);
  const local_id = planos[0].local_id ?? u.local_padrao ?? (locais.find((l) => l.padrao) ?? locais[0]).id;
  const nomeLocal = locais.find((l) => l.id === local_id)?.nome ?? "";
  const necessidade = new Map<string, number>();
  const nomesProdutos: string[] = [];
  for (const p of planos) {
    if (!p.produto_id) continue;
    const { data, error } = await supabase.rpc("necessidade_producao", { p_produto: p.produto_id, p_porcoes: p.quantidade });
    if (error) throw new Error(error.message);
    for (const n of data as { insumo_id: string; quantidade: number }[]) necessidade.set(n.insumo_id, (necessidade.get(n.insumo_id) ?? 0) + Number(n.quantidade));
    nomesProdutos.push(`${p.insumo_texto || "produto"} (${qtd(p.quantidade)} porções)`);
  }
  const ids = [...necessidade.keys()];
  const { data: estoque } = ids.length
    ? await supabase.from("v_estoque_local").select("id, nome, unidade, embalagem_qtd, embalagem_nome, saldo").eq("local_id", local_id).in("id", ids)
    : { data: [] };
  type E = { id: string; nome: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string; saldo: number };
  const linhas: string[] = [];
  const faltas: AcaoBot[] = [];
  for (const [id, precisa] of necessidade) {
    const e = (estoque as E[] | null)?.find((x) => x.id === id);
    if (!e) continue;
    const saldo = Number(e.saldo);
    const falta = Math.max(0, precisa - saldo);
    linhas.push(`${falta > 0 ? "🔴" : "🟢"} ${esc(e.nome)}: precisa ${qtd(Math.round(precisa * 1000) / 1000, e.unidade)}, tem ${qtd(saldo, e.unidade)}${falta > 0 ? `, <b>falta ${qtd(Math.round(falta * 1000) / 1000, e.unidade)}</b>` : ""}`);
    if (falta > 0) {
      const comprar = e.embalagem_qtd && e.embalagem_qtd > 0 ? Math.ceil(falta / e.embalagem_qtd - 1e-9) * e.embalagem_qtd : Math.ceil(falta * 100) / 100;
      const emb = e.embalagem_qtd && e.embalagem_qtd > 0 ? `${Math.round(comprar / e.embalagem_qtd)} ${e.embalagem_nome || "embalagem"}(s)` : qtd(comprar, e.unidade);
      faltas.push({
        tipo: "compra", insumo_id: id, produto_id: null, novo_insumo: null, insumo_texto: e.nome, quantidade: comprar, como_contou: emb,
        custo_total: null, local_id, origem_id: null, destino_id: null, motivo: null, validade: null, pedido_id: null, cadastro: null,
      });
    }
  }
  const texto = `Para ${esc(nomesProdutos.join(" + "))} em ${esc(nomeLocal)}:\n${linhas.join("\n")}${faltas.length ? "" : "\n\nTem tudo em estoque. 👍"}`;
  return { texto, faltas };
}

/** Segunda etapa do planejamento: mostra a compra montada para conferir/editar e registrar. */
async function mostrarCompraDoPlano(supabase: SupabaseClient, conversa: Conversa, chat_id: number, env: OpcoesEnvio = {}) {
  const p = conversa.pendente!;
  const pendente: Pendente = { ...p, rascunho: false };
  await salvarConversa(supabase, chat_id, pendente, [...conversa.historico, h("bot", `Compra montada a partir do planejamento.\n[ações propostas: ${JSON.stringify(pendente.acoes)}]`)]);
  await enviarMensagem(chat_id, `${cabecalho("🛒", "Compra do que falta")}Sem valores por enquanto; se souber, me diga os preços.\n\n${await resumirAcoes(supabase, pendente.acoes)}\n\nConfira as quantidades. Pode me corrigir por mensagem ("tira o fermento", "farinha só 2 kg") ou registrar.`, { ...env, botoes: BOTOES_CONFIRMAR });
}

const h = (papel: "usuario" | "bot", texto: string) => ({ papel, texto, em: new Date().toISOString() });
const semHtml = (t: string) => t.replace(/<[^>]+>/g, "").replace(/━+\n/g, "");

async function salvarConversa(supabase: SupabaseClient, chat_id: number, pendente: Pendente | null, historico: Conversa["historico"], ultimo_registro?: UltimoRegistro | null) {
  await supabase.from("telegram_conversas").upsert(
    { chat_id, pendente, historico: historico.slice(-12), atualizado_em: new Date().toISOString(), ...(ultimo_registro !== undefined ? { ultimo_registro } : {}) },
    { onConflict: "chat_id" },
  );
}

/** Texto do que vai ser registrado. */
type Ins = { id: string; nome: string; marca: string; unidade: string; origem_insumo_id?: string | null; origem_qtd?: number | null; origem?: { nome: string; unidade: string } | null };
async function resumirAcoes(supabase: SupabaseClient, acoes: AcaoBot[]) {
  const locais = await carregarLocais(supabase);
  const ids = acoes.map((a) => a.insumo_id).filter((x): x is string => !!x);
  const pids = acoes.map((a) => a.produto_id).filter((x): x is string => !!x);
  const [{ data: insumos }, { data: produtos }] = await Promise.all([
    ids.length ? supabase.from("insumos").select("id, nome, marca, unidade, origem_insumo_id, origem_qtd, origem:insumos!insumos_origem_insumo_id_fkey(nome, unidade)").in("id", ids).overrideTypes<Ins[]>() : Promise.resolve({ data: [] as Ins[] }),
    pids.length ? supabase.from("produtos").select("id, nome").in("id", pids) : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
  ]);
  const nomeInsumo = (a: AcaoBot) => {
    if (a.tipo === "planejamento") return (produtos ?? []).find((p) => p.id === a.produto_id)?.nome ?? a.insumo_texto;
    const i = (insumos ?? []).find((x) => x.id === a.insumo_id);
    if (i) return `${i.nome}${i.marca ? ` ${i.marca}` : ""}`;
    return a.novo_insumo ? `${a.novo_insumo.nome}${a.novo_insumo.marca ? ` ${a.novo_insumo.marca}` : ""} (novo)` : a.insumo_texto;
  };
  const unidade = (a: AcaoBot) => (a.tipo === "planejamento" ? "porções" : (insumos ?? []).find((x) => x.id === a.insumo_id)?.unidade ?? a.novo_insumo?.unidade ?? "");
  const origem = (a: AcaoBot) => {
    const i = ((insumos ?? []) as Ins[]).find((x) => x.id === a.insumo_id);
    if (!i?.origem || !i.origem_qtd) return "";
    return `sai sozinho ${qtd(Math.round(a.quantidade * Number(i.origem_qtd) * 1000) / 1000, i.origem.unidade)} de ${i.origem.nome}`;
  };
  const local = (id: string | null) => locais.find((l) => l.id === id)?.nome ?? "?";
  const casaId = (locais.find((l) => l.padrao) ?? locais[0])?.id;
  return acoes.map((a) => {
    const base = qtd(a.quantidade, unidade(a));
    const q = `${base}${a.como_contou && a.como_contou !== base ? ` (${a.como_contou})` : ""}`;
    switch (a.tipo) {
      case "compra": return `🛒 Compra em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}${a.custo_total ? `, ${brl(a.custo_total)}` : ", sem valor"}${a.validade ? `, vence ${a.validade.split("-").reverse().join("/")}` : ""}`;
      case "envio": return `${a.destino_id === casaId ? "↩️ Devolução" : "🚚 Envio"} ${local(a.origem_id)} → ${local(a.destino_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}${a.pedido_id ? " (atende pedido)" : ""}`;
      case "saida": return `🗑 Saída em ${local(a.local_id)} (${a.motivo ?? "outro"}): <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "contagem": return `📋 Contagem em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b> = ${esc(q)}${a.validade ? `, vence ${a.validade.split("-").reverse().join("/")}` : ""}`;
      case "producao": return `👩‍🍳 Produção em ${local(a.local_id)}: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)} (${origem(a) ? esc(origem(a)) : "entra pronto no estoque; os ingredientes você dá saída à parte"})`;
      case "planejamento": return `📅 Planejar: <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "pedido": return `📦 Pedido para ${local(a.destino_id)} (sai de ${local(a.origem_id)}): <b>${esc(nomeInsumo(a))}</b>, ${esc(q)}`;
      case "cancelar_pedido": return `🚫 Cancelar pedido: <b>${esc(nomeInsumo(a))}</b>`;
      case "cadastro": {
        const c = a.cadastro;
        const partes: string[] = [];
        if (!c) return `📝 Cadastro: <b>${esc(nomeInsumo(a))}</b>`;
        if (c.novo_nome) partes.push(`nome → ${esc(c.novo_nome)}`);
        if (c.estoque_minimo != null) partes.push(`mínimo ${qtd(c.estoque_minimo, unidade(a))}`);
        if (c.marca != null) partes.push(`marca ${esc(c.marca)}`);
        if (c.embalagem_qtd != null || c.embalagem_nome) partes.push(`embalagem ${esc(c.embalagem_nome ?? "")} de ${qtd(c.embalagem_qtd ?? 0, unidade(a))}`);
        if (c.contar_semanal != null) partes.push(c.contar_semanal ? "contar toda semana" : "sair da contagem semanal");
        if (c.preco_embalagem != null) partes.push(`preço ${brl(c.preco_embalagem)} por embalagem`);
        if (c.codigo_barras) partes.push(`código ${esc(c.codigo_barras)}`);
        return `📝 Cadastro de <b>${esc(nomeInsumo(a))}</b>: ${partes.join(", ")}`;
      }
    }
  }).join("\n");
}

/** Cria insumos novos, completa locais padrão e aplica tudo pelo banco em nome do perfil de quem pediu. */
async function aplicar(supabase: SupabaseClient, p: Pendente): Promise<{ texto: string; em: string | null }> {
  const locais = await carregarLocais(supabase);
  const casa = (locais.find((l) => l.padrao) ?? locais[0]).id;
  const { data: autor } = await supabase.from("telegram_usuarios").select("local_padrao, apelido").eq("chat_id", p.autor).maybeSingle();
  const padrao = autor?.local_padrao ?? casa;
  const prontas = [];
  for (const a of p.acoes) {
    if (a.tipo === "planejamento") continue;
    let insumo_id = a.insumo_id;
    if (!insumo_id && a.novo_insumo) {
      const n = a.novo_insumo;
      const { data: existente } = await supabase.from("insumos").select("id, ativo").ilike("nome", n.nome).maybeSingle();
      if (existente) {
        insumo_id = existente.id;
        if (!existente.ativo) await supabase.from("insumos").update({ ativo: true }).eq("id", existente.id);
      }
      else {
        const { data, error } = await supabase.from("insumos").insert({
          nome: n.nome, marca: n.marca, unidade: n.unidade, embalagem_qtd: n.embalagem_qtd, embalagem_nome: n.embalagem_nome,
          categoria: a.tipo === "producao" ? "Feitos na Casa" : "Geral", tipo: a.tipo === "producao" ? "produzido" : "producao",
        }).select("id").single();
        if (error) throw new Error(`Não consegui criar o insumo ${n.nome}: ${error.message}`);
        insumo_id = data.id;
      }
    }
    if (a.tipo !== "cancelar_pedido" && !insumo_id) throw new Error(`Não sei qual ${a.tipo === "producao" ? "item" : "insumo"} é "${a.insumo_texto}".`);
    if (a.tipo === "envio" && !a.destino_id) throw new Error(`Não sei para qual loja foi "${a.insumo_texto}".`);
    prontas.push({
      tipo: a.tipo,
      insumo_id,
      produto_id: a.produto_id,
      pedido_id: a.pedido_id,
      quantidade: a.quantidade,
      custo_unitario: a.tipo === "compra" && a.custo_total ? a.custo_total / a.quantidade : null,
      local_id: a.local_id ?? (a.tipo === "compra" ? casa : padrao),
      origem_id: a.origem_id ?? casa,
      destino_id: a.destino_id ?? (a.tipo === "pedido" ? padrao : null),
      motivo: a.motivo ?? "outro",
      validade: a.validade,
      nota_foto: a.tipo === "compra" ? p.nota_foto ?? null : null,
      observacao: `via Telegram: ${a.como_contou || a.insumo_texto}`.slice(0, 200),
      ...(a.cadastro ?? {}),
    });
  }
  if (!prontas.length) return { texto: `${cabecalho("ℹ️", "Aviso")}Nada para registrar.`, em: null };
  const { data, error } = await supabase.rpc("bot_aplicar", { p_usuario: p.perfil_id, p_acoes: prontas });
  if (error) throw new Error(error.message);
  const resultados = data as { ok: boolean; tipo?: string; insumo?: string; quantidade?: number; erro?: string; faltou?: number; diferenca?: number; em?: string }[];
  const linhas = resultados.map((r) => {
    if (!r.ok) return `⚠️ ${esc(r.insumo ?? "")}: ${esc(r.erro ?? "erro")}`;
    if (r.tipo === "producao") return `👩‍🍳 ${esc(r.insumo ?? "")}: ${qtd(Number(r.quantidade ?? 0))} prontos no estoque`;
    if (r.tipo === "pedido") return `📦 Pedido anotado: ${esc(r.insumo ?? "")}, ${qtd(Number(r.quantidade ?? 0))}. Quando a Casa separar, é só dizer "levei o pedido".`;
    if (r.tipo === "cancelar_pedido") return `🚫 Pedido de ${esc(r.insumo ?? "")} cancelado.`;
    if (r.tipo === "cadastro") return `📝 ${esc(r.insumo ?? "")} atualizado.`;
    const extra = r.faltou && Number(r.faltou) > 0 ? ` (faltaram ${qtd(Number(r.faltou))} no estoque)` : r.tipo === "contagem" && r.diferenca != null ? ` (diferença ${Number(r.diferenca) > 0 ? "+" : ""}${qtd(Number(r.diferenca))})` : "";
    return `✅ ${esc(r.insumo ?? "")}: ${qtd(Number(r.quantidade ?? 0))}${extra}`;
  });
  const todosOk = resultados.every((r) => r.ok);
  if (p.nota_id && resultados.some((r) => r.ok && r.tipo === "compra")) {
    await supabase.from("notas_pendentes").update({ processada_em: new Date().toISOString(), processada_por: p.perfil_id }).eq("id", p.nota_id);
  }
  const em = resultados.find((r) => r.ok && r.em && !["pedido", "cancelar_pedido", "cadastro"].includes(r.tipo ?? ""))?.em ?? null;
  const obrigado = resultados.some((r) => r.ok) ? `\n\n${agradecer(autor?.apelido)}` : "";
  return { texto: `${cabecalho("✅", todosOk ? "Registrado" : "Registrado em parte")}${linhas.join("\n")}${obrigado}`, em };
}

const AGRADECIMENTOS = [
  "Obrigado, {nome}! Cada registro desses deixa o estoque mais certo. 💛",
  "Valeu, {nome}! Com você lançando assim, o controle fica redondinho. 🙌",
  "Obrigado por registrar, {nome}! Isso ajuda demais a casa toda. ☕",
  "Boa, {nome}! Mais um lançamento certinho. Obrigado! 👏",
  "Valeu demais, {nome}! É assim que a gente sabe o que tem e o que falta. 💛",
  "Obrigado, {nome}! Estoque em dia é trabalho de equipe, e você está fazendo a sua parte. ✨",
  "Que capricho, {nome}! Obrigado por manter tudo anotado. 🙏",
  "Registrado e agradecido, {nome}! Você faz o sistema funcionar. ☕💛",
];
/** Frase curta e calorosa no fim de cada registro, variando a cada vez. Usa o apelido cadastrado (sem apelido, sai sem nome). */
function agradecer(apelido?: string | null) {
  const primeiro = (apelido ?? "").trim().split(/\s+/)[0];
  const frase = AGRADECIMENTOS[Math.floor(Math.random() * AGRADECIMENTOS.length)];
  return esc(primeiro ? frase.replace("{nome}", primeiro) : frase.replace(", {nome}", "").replace(" {nome}", ""));
}

/** Foto: guarda na Caixa de notas e tenta ler os itens para propor a compra. */
async function tratarFoto(supabase: SupabaseClient, u: Usuario, conversa: Conversa, msg: MensagemTelegram, nome: string, grupo: boolean, env: OpcoesEnvio = {}) {
  const chat_id = msg.chat.id;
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
  await responderProposta(supabase, u, conversa, msg.from?.id ?? chat_id, `[foto da nota]${legenda ? " " + legenda : ""}`, r, prefixo, chat_id, env, { id: nota.id, foto: destino });
}
