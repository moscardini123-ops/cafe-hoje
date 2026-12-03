"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { criarClienteServidor } from "@/lib/supabase/server";
import { chamarTelegram, segredoWebhook } from "@/lib/bot/telegram";
import { rodarRotina, type FalhaEnvio } from "@/lib/bot/rotina";

async function exigirGestor() {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims?.sub as string | undefined;
  if (!uid) throw new Error("Sem sessão");
  const { data: perfil } = await supabase.from("perfis").select("papel").eq("id", uid).maybeSingle();
  if (!perfil || !["admin", "gerente"].includes(perfil.papel)) throw new Error("Só gestores mexem aqui.");
  return supabase;
}

export async function liberarChat(formData: FormData) {
  const supabase = await exigirGestor();
  const chat_id = Number(formData.get("chat_id"));
  const perfil_id = String(formData.get("perfil_id") || "") || null;
  const local_padrao = String(formData.get("local_padrao") || "") || null;
  const avisos = formData.get("avisos") === "on";
  const lembrete_contagem = formData.get("lembrete_contagem") === "on";
  const { error } = await supabase.from("telegram_usuarios").update({ perfil_id, local_padrao, avisos, lembrete_contagem }).eq("chat_id", chat_id);
  if (error) throw new Error(error.message);
  revalidatePath("/configuracoes/telegram");
}

export async function salvarGrupo(formData: FormData) {
  const supabase = await exigirGestor();
  const chat_id = Number(formData.get("chat_id"));
  const local_padrao = String(formData.get("local_padrao") || "") || null;
  const avisos = formData.get("avisos") === "on";
  const lembrete_contagem = formData.get("lembrete_contagem") === "on";
  const { error } = await supabase.from("telegram_conversas").update({ local_padrao, avisos, lembrete_contagem }).eq("chat_id", chat_id);
  if (error) throw new Error(error.message);
  revalidatePath("/configuracoes/telegram");
}

export async function removerChat(formData: FormData) {
  const supabase = await exigirGestor();
  const { error } = await supabase.from("telegram_usuarios").delete().eq("chat_id", Number(formData.get("chat_id")));
  if (error) throw new Error(error.message);
  revalidatePath("/configuracoes/telegram");
}

export async function registrarWebhook() {
  await exigirGestor();
  const h = await headers();
  const host = process.env.NEXT_PUBLIC_SITE_URL || `https://${h.get("x-forwarded-host") || h.get("host")}`;
  await chamarTelegram("setWebhook", {
    url: `${host.replace(/\/$/, "")}/api/telegram`,
    secret_token: segredoWebhook(),
    allowed_updates: ["message", "edited_message", "callback_query"],
  });
  revalidatePath("/configuracoes/telegram");
}

function explicarFalhas(falhas: FalhaEnvio[]) {
  if (!falhas.length) return "";
  return " Não chegou para " + falhas.map((f) => f.erro.includes("can't initiate conversation")
    ? `${f.nome} (precisa abrir o bot no Telegram e mandar um "oi" uma vez; o Telegram não deixa o bot puxar conversa)`
    : `${f.nome} (${f.erro})`).join("; ") + ".";
}

/** Roda a rotina sem derrubar a página: um erro vira mensagem na tela. */
async function rodarComAviso(opts: Parameters<typeof rodarRotina>[0]) {
  try {
    return await rodarRotina(opts);
  } catch (e) {
    voltarCom(`Deu erro ao enviar: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function voltarCom(msg: string): never {
  revalidatePath("/configuracoes/telegram");
  redirect(`/configuracoes/telegram?msg=${encodeURIComponent(msg)}`);
}

export async function testarAvisos() {
  await exigirGestor();
  const r = await rodarComAviso({ soAvisos: true, forcarAvisos: true });
  voltarCom(r.destinatarios === 0 || !r.comAvisos
    ? "Ninguém está marcado para receber avisos. Marque \"Recebe avisos\" em algum chat acima."
    : `Resumo enviado para ${r.avisosEnviados} chat${r.avisosEnviados === 1 ? "" : "s"}${r.semAvisos ? " (hoje não há nada a avisar; foi a mensagem de \"tudo em ordem\")" : ""}.${explicarFalhas(r.falhas)}`);
}

export async function testarLembrete() {
  await exigirGestor();
  const r = await rodarComAviso({ soLembrete: true, forcarLembrete: true });
  voltarCom(!r.comLembrete
    ? "Ninguém está marcado para receber o lembrete de contagem. Marque \"Lembrete de contagem\" em algum chat acima."
    : `Lembrete enviado para ${r.lembretesEnviados} chat${r.lembretesEnviados === 1 ? "" : "s"}.${explicarFalhas(r.falhas)}`);
}

export async function testarSemanal() {
  await exigirGestor();
  const r = await rodarComAviso({ soSemanal: true, forcarSemanal: true });
  voltarCom(!r.comAvisos
    ? "Ninguém está marcado para receber avisos. Marque \"Recebe avisos\" em algum chat acima."
    : `Resumo da semana enviado para ${r.semanaisEnviados} chat${r.semanaisEnviados === 1 ? "" : "s"}.${explicarFalhas(r.falhas)}`);
}
