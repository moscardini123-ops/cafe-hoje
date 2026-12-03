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

export async function enviarMensagem(chat_id: number, html: string) {
  // Limite do Telegram: 4096 caracteres por mensagem.
  const partes: string[] = [];
  let resto = html;
  while (resto.length > 3900) {
    const corte = resto.lastIndexOf("\n", 3900);
    partes.push(resto.slice(0, corte > 0 ? corte : 3900));
    resto = resto.slice(corte > 0 ? corte + 1 : 3900);
  }
  partes.push(resto);
  for (const p of partes) await chamarTelegram("sendMessage", { chat_id, text: p, parse_mode: "HTML" });
}

export async function baixarArquivo(file_id: string): Promise<{ bytes: ArrayBuffer; caminho: string }> {
  const info = await chamarTelegram<{ file_path: string }>("getFile", { file_id });
  const r = await fetch(`${API}/file/bot${tokenBot()}/${info.file_path}`);
  if (!r.ok) throw new Error("Não consegui baixar a foto do Telegram.");
  return { bytes: await r.arrayBuffer(), caminho: info.file_path };
}

export interface MensagemTelegram {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number; first_name?: string; last_name?: string; username?: string };
  text?: string;
  caption?: string;
  photo?: { file_id: string; width: number; height: number }[];
}
export interface UpdateTelegram {
  update_id: number;
  message?: MensagemTelegram;
  edited_message?: MensagemTelegram;
}
