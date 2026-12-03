import { Suspense } from "react";
import { criarClienteServidor } from "@/lib/supabase/server";
import { chamarTelegram } from "@/lib/bot/telegram";
import { PAPEIS, type Papel } from "@/lib/tipos";
import { liberarChat, registrarWebhook, removerChat } from "./acoes";

export const metadata = { title: "Bot do Telegram" };

export default function PaginaTelegram() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Bot do Telegram</h1>
        <p className="text-sm text-muted">Quem pode falar com o bot, em nome de quem os registros entram e se o Telegram está apontando para este sistema.</p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted">Carregando…</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}

interface ChatTelegram { chat_id: number; nome_telegram: string; perfil_id: string | null; local_padrao: string | null; ultimo_contato: string }

async function Conteudo() {
  const supabase = await criarClienteServidor();
  const [{ data: chats }, { data: perfis }, { data: locais }] = await Promise.all([
    supabase.from("telegram_usuarios").select("*").order("ultimo_contato", { ascending: false }),
    supabase.from("perfis").select("id, nome, papel").eq("ativo", true).order("nome"),
    supabase.from("locais").select("id, nome").eq("ativo", true).order("ordem"),
  ]);

  const variaveis = {
    TELEGRAM_BOT_TOKEN: !!process.env.TELEGRAM_BOT_TOKEN,
    ANTHROPIC_API_KEY: !!process.env.ANTHROPIC_API_KEY,
    SUPABASE_SECRET_KEY: !!process.env.SUPABASE_SECRET_KEY,
  };
  interface InfoWebhook { url?: string; pending_update_count?: number; last_error_message?: string; last_error_date?: number }
  let bot: { username?: string } | null = null;
  let webhook: InfoWebhook | null = null;
  let erroTelegram = "";
  if (variaveis.TELEGRAM_BOT_TOKEN) {
    try {
      [bot, webhook] = await Promise.all([chamarTelegram<{ username: string }>("getMe"), chamarTelegram<InfoWebhook>("getWebhookInfo")]);
    } catch (e) {
      erroTelegram = e instanceof Error ? e.message : String(e);
    }
  }

  return (
    <>
      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">1. Ligação com o Telegram</h2>
        <ul className="text-sm space-y-1">
          {Object.entries(variaveis).map(([k, ok]) => (
            <li key={k} className="flex items-center gap-2">
              <span className={ok ? "text-success" : "text-danger"}>{ok ? "●" : "○"}</span>
              <code className="text-xs">{k}</code>
              <span className="text-muted">{ok ? "configurada na Vercel" : "falta configurar na Vercel (Settings → Environment Variables) e fazer novo deploy"}</span>
            </li>
          ))}
        </ul>
        {erroTelegram && <p className="text-sm text-danger">Telegram respondeu: {erroTelegram}</p>}
        {bot && (
          <div className="text-sm space-y-1">
            <p>Bot: <a className="text-primary underline" href={`https://t.me/${bot.username}`} target="_blank" rel="noreferrer">@{bot.username}</a></p>
            <p>
              Webhook: {webhook?.url ? <code className="text-xs">{webhook.url}</code> : <span className="text-danger">ainda não registrado</span>}
              {webhook?.pending_update_count ? <span className="text-muted"> · {webhook.pending_update_count} mensagens na fila</span> : null}
            </p>
            {webhook?.last_error_message && <p className="text-danger">Último erro do Telegram: {webhook.last_error_message}</p>}
            <form action={registrarWebhook}>
              <button className="botao-primario">{webhook?.url ? "Registrar de novo" : "Registrar webhook"}</button>
            </form>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">2. Quem pode usar o bot</h2>
        <p className="text-sm text-muted">Cada pessoa manda qualquer mensagem para o bot. Ela aparece aqui e você escolhe em nome de quem os registros entram e qual unidade é a “casa” dela.</p>
        {!chats?.length && <p className="text-sm text-muted">Ninguém escreveu para o bot ainda.</p>}
        <ul className="divide-y divide-border">
          {(chats as ChatTelegram[] | null)?.map((c) => (
            <li key={c.chat_id} className="py-3">
              <form action={liberarChat} className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
                <input type="hidden" name="chat_id" value={c.chat_id} />
                <div className="min-w-0">
                  <p className="font-medium truncate">{c.nome_telegram || "(sem nome)"} <span className="text-xs text-muted">#{c.chat_id}</span></p>
                  <p className="text-xs text-muted">último contato {new Date(c.ultimo_contato).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
                </div>
                <label className="text-xs text-muted">Registra como
                  <select name="perfil_id" defaultValue={c.perfil_id ?? ""} className="campo mt-1 block">
                    <option value="">— bloqueado —</option>
                    {perfis?.map((p) => <option key={p.id} value={p.id}>{p.nome} ({PAPEIS[p.papel as Papel]})</option>)}
                  </select>
                </label>
                <label className="text-xs text-muted">Unidade dela
                  <select name="local_padrao" defaultValue={c.local_padrao ?? ""} className="campo mt-1 block">
                    <option value="">padrão (Casa)</option>
                    {locais?.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
                  </select>
                </label>
                <div className="flex gap-2">
                  <button className="botao-primario">Salvar</button>
                  <button className="botao-perigo" formAction={removerChat}>Remover</button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-2 text-sm">
        <h2 className="font-semibold">Como a pessoa usa</h2>
        <p>Ela escreve do jeito dela: “Comprei 10 latas de Nescau 395 g, paguei 180”, “Levei 2 kg de açúcar pro Córrego”, “Joguei fora 1 litro de leite”, “Contei aqui 6 latas de milho”. O bot repete o que entendeu e ela responde <b>sim</b>. Foto da nota vai direto para a Caixa de notas.</p>
      </section>
    </>
  );
}
