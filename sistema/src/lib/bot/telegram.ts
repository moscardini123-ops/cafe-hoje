import { createHash } from "node:crypto";

const API = "https://api.telegram.org";

export function tokenBot() {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new Error("Falta TELEGRAM_BOT_TOKEN nas variáveis de ambiente.");
  return t;
}

/** Segredo que o Telegram manda em cada chamada ao webhook. Derivado do token se não houver um definido. */
export function segredoWebhook() {
  return process.env.TELEGRAM_WEBHOOK_SECRET || createHash("sha256").update(tokenBot()).digest("hex").slice(0, 40);
}

export async function chamarTelegram<T = unknown>(metodo: string, corpo?: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${API}/bot${tokenBot()}/${metodo}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = (await r.json()) as { ok: boolean; result?: T; description?: string };
  if (!j.ok) throw new Error(j.description || `Telegram ${metodo} falhou`);
  return j.result as T;
}

/** Escapa texto para o modo HTML do Telegram. */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const LINHA = "━━━━━━━━━━━━━━━";
/** Título padrão de toda mensagem do bot: emoji + TÍTULO em caixa alta (+ complemento) e uma linha separadora. */
export function cabecalho(emoji: string, titulo: string, sub?: string) {
  return `${emoji} <b>${esc(titulo.toUpperCase())}</b>${sub ? ` · ${esc(sub)}` : ""}\n${LINHA}\n`;
}

export type Botao = { texto: string; dado: string };

export interface OpcoesEnvio {
  botoes?: Botao[][];       // teclado abaixo da mensagem
  responderA?: number;      // message_id a citar (útil em grupo)
  ack?: { message_id: number } | null;  // mensagem "um instante…" já enviada: a resposta substitui o texto dela
}

/** Aviso imediato ("um instante…") para a pessoa ver que o bot recebeu. A resposta final edita esta mensagem. */
export async function enviarAck(chat_id: number, texto: string, responderA?: number) {
  try {
    return await chamarTelegram<{ message_id: number }>("sendMessage", {
      chat_id, text: texto, parse_mode: "HTML",
      ...(responderA ? { reply_parameters: { message_id: responderA, allow_sending_without_reply: true } } : {}),
    });
  } catch {
    return null;
  }
}

export async function enviarMensagem(chat_id: number, html: string, opcoes: OpcoesEnvio = {}) {
  // Limite do Telegram: 4096 caracteres por mensagem.
  const partes: string[] = [];
  let resto = html;
  while (resto.length > 3900) {
    const corte = resto.lastIndexOf("\n", 3900);
    partes.push(resto.slice(0, corte > 0 ? corte : 3900));
    resto = resto.slice(corte > 0 ? corte + 1 : 3900);
  }
  partes.push(resto);
  const teclado = opcoes.botoes?.length ? { inline_keyboard: opcoes.botoes.map((linha) => linha.map((b) => ({ text: b.texto, callback_data: b.dado }))) } : undefined;
  if (opcoes.ack && partes.length === 1) {
    try {
      await chamarTelegram("editMessageText", { chat_id, message_id: opcoes.ack.message_id, text: partes[0], parse_mode: "HTML", ...(teclado ? { reply_markup: teclado } : {}) });
      return opcoes.ack;
    } catch {
      // não deu para editar (mensagem apagada, texto igual...): manda nova
    }
  } else if (opcoes.ack) {
    try { await chamarTelegram("deleteMessage", { chat_id, message_id: opcoes.ack.message_id }); } catch { /* ok */ }
  }
  let ultima: { message_id: number } | null = null;
  for (const [i, p] of partes.entries()) {
    const ehUltima = i === partes.length - 1;
    ultima = await chamarTelegram<{ message_id: number }>("sendMessage", {
      chat_id,
      text: p,
      parse_mode: "HTML",
      ...(i === 0 && opcoes.responderA && !opcoes.ack ? { reply_parameters: { message_id: opcoes.responderA, allow_sending_without_reply: true } } : {}),
      ...(ehUltima && teclado ? { reply_markup: teclado } : {}),
    });
  }
  return ultima;
}

/** Tira os botões de uma mensagem já enviada (depois que a pessoa clicou). */
export async function removerBotoes(chat_id: number, message_id: number) {
  try {
    await chamarTelegram("editMessageReplyMarkup", { chat_id, message_id, reply_markup: { inline_keyboard: [] } });
  } catch {
    // mensagem antiga ou já sem botões: não importa
  }
}

export async function responderClique(callback_query_id: string, texto?: string) {
  try {
    await chamarTelegram("answerCallbackQuery", { callback_query_id, text: texto });
  } catch {
    // clique expirado: ignorar
  }
}

export async function mostrarDigitando(chat_id: number) {
  try {
    await chamarTelegram("sendChatAction", { chat_id, action: "typing" });
  } catch {
    // cosmético
  }
}

export async function baixarArquivo(file_id: string): Promise<{ bytes: ArrayBuffer; caminho: string }> {
  const info = await chamarTelegram<{ file_path: string }>("getFile", { file_id });
  const r = await fetch(`${API}/file/bot${tokenBot()}/${info.file_path}`);
  if (!r.ok) throw new Error("Não consegui baixar o arquivo do Telegram.");
  return { bytes: await r.arrayBuffer(), caminho: info.file_path };
}

export interface UsuarioTelegram { id: number; first_name?: string; last_name?: string; username?: string; is_bot?: boolean }
export interface MensagemTelegram {
  message_id: number;
  chat: { id: number; type: "private" | "group" | "supergroup" | "channel"; title?: string };
  from?: UsuarioTelegram;
  text?: string;
  caption?: string;
  photo?: { file_id: string; width: number; height: number; file_size?: number }[];
  voice?: { file_id: string; duration: number; mime_type?: string };
  audio?: { file_id: string; duration: number; mime_type?: string; file_name?: string };
  reply_to_message?: { message_id: number; from?: UsuarioTelegram };
}
export interface CallbackTelegram {
  id: string;
  from: UsuarioTelegram;
  message?: { message_id: number; chat: { id: number; type: string } };
  data?: string;
}
export interface UpdateTelegram {
  update_id: number;
  message?: MensagemTelegram;
  edited_message?: MensagemTelegram;
  callback_query?: CallbackTelegram;
}

export const nomeDe = (u?: UsuarioTelegram) => [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.username || "";
