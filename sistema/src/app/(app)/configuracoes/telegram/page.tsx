import { Suspense } from "react";
import { criarClienteServidor } from "@/lib/supabase/server";
import { chamarTelegram } from "@/lib/bot/telegram";
import { PAPEIS, type Papel } from "@/lib/tipos";
import { liberarChat, registrarWebhook, removerChat, salvarGrupo, testarAvisos, testarLembrete, testarSemanal } from "./acoes";

export const metadata = { title: "Bot do Telegram" };

export default function PaginaTelegram({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Bot do Telegram</h1>
        <p className="text-sm text-muted">Quem pode falar com o bot, em nome de quem os registros entram e se o Telegram está apontando para este sistema.</p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted">Carregando…</p>}>
        <Aviso searchParams={searchParams} />
        <Conteudo />
      </Suspense>
    </div>
  );
}

async function Aviso({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  return msg ? <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm">{msg}</p> : null;
}

interface ChatTelegram { chat_id: number; nome_telegram: string; perfil_id: string | null; local_padrao: string | null; ultimo_contato: string; avisos: boolean; lembrete_contagem: boolean }
interface Grupo { chat_id: number; titulo: string; atualizado_em: string; local_padrao: string | null; avisos: boolean; lembrete_contagem: boolean }

async function Conteudo() {
  const supabase = await criarClienteServidor();
  const [{ data: chats }, { data: perfis }, { data: locais }, { data: grupos }] = await Promise.all([
    supabase.from("telegram_usuarios").select("*").order("ultimo_contato", { ascending: false }),
    supabase.from("perfis").select("id, nome, papel").eq("ativo", true).order("nome"),
    supabase.from("locais").select("id, nome").eq("ativo", true).order("ordem"),
    supabase.from("telegram_conversas").select("chat_id, titulo, atualizado_em, local_padrao, avisos, lembrete_contagem").neq("tipo", "private").order("atualizado_em", { ascending: false }),
  ]);

  const variaveis = {
    TELEGRAM_BOT_TOKEN: !!process.env.TELEGRAM_BOT_TOKEN,
    ANTHROPIC_API_KEY: !!process.env.ANTHROPIC_API_KEY,
    SUPABASE_SECRET_KEY: !!process.env.SUPABASE_SECRET_KEY,
  };
  const opcionais = {
    "GROQ_API_KEY, OPENAI_API_KEY ou DEEPGRAM_API_KEY": { ok: !!(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.DEEPGRAM_API_KEY), para: "entender mensagens de áudio" },
    CRON_SECRET: { ok: !!process.env.CRON_SECRET, para: "avisos diários e lembrete de contagem automáticos (qualquer senha longa inventada)" },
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
        <ul className="text-sm space-y-1 border-t border-border pt-2">
          {Object.entries(opcionais).map(([k, v]) => (
            <li key={k} className="flex items-center gap-2">
              <span className={v.ok ? "text-success" : "text-muted"}>{v.ok ? "●" : "○"}</span>
              <code className="text-xs">{k}</code>
              <span className="text-muted">{v.ok ? "configurada" : "opcional"}: {v.para}</span>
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
                <div className="flex flex-col gap-1 text-xs text-muted sm:col-span-4">
                  <label className="flex items-center gap-2"><input type="checkbox" name="avisos" defaultChecked={c.avisos} /> Recebe o resumo da manhã (vencidos, vencendo, abaixo do mínimo, vendas de ontem) e o fechamento do dia às 21h (tudo que entrou e saiu)</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="lembrete_contagem" defaultChecked={c.lembrete_contagem} /> Recebe o lembrete de contagem na segunda-feira</label>
                </div>
                <div className="flex gap-2">
                  <button className="botao-primario">Salvar</button>
                  <button className="botao-perigo" formAction={removerChat}>Remover</button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">3. Grupo da equipe</h2>
        <p className="text-sm text-muted">Dá para usar o bot num grupo (você, sua mãe e o bot): cada registro entra em nome de quem escreveu e todo mundo acompanha. No @BotFather mande <code>/setprivacy</code>, escolha o bot e <b>Disable</b>, para ele ler as mensagens do grupo; depois crie o grupo e adicione o bot. Se o bot já estava no grupo, remova e adicione de novo.</p>
        {!!grupos?.length && (
          <ul className="divide-y divide-border">
            {(grupos as Grupo[]).map((g) => (
              <li key={g.chat_id} className="py-3">
                <form action={salvarGrupo} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                  <input type="hidden" name="chat_id" value={g.chat_id} />
                  <div className="min-w-0">
                    <p className="font-medium truncate">{g.titulo || "(grupo sem nome)"} <span className="text-xs text-muted">#{g.chat_id}</span></p>
                    <p className="text-xs text-muted">última mensagem {new Date(g.atualizado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
                  </div>
                  <label className="text-xs text-muted">Unidade do grupo
                    <select name="local_padrao" defaultValue={g.local_padrao ?? ""} className="campo mt-1 block">
                      <option value="">padrão (Casa)</option>
                      {locais?.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
                    </select>
                  </label>
                  <button className="botao-primario">Salvar</button>
                  <div className="flex flex-col gap-1 text-xs text-muted sm:col-span-3">
                    <label className="flex items-center gap-2"><input type="checkbox" name="avisos" defaultChecked={g.avisos} /> O grupo recebe o resumo da manhã, o fechamento do dia (21h) e o resumo da semana</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="lembrete_contagem" defaultChecked={g.lembrete_contagem} /> O grupo recebe o lembrete de contagem na segunda-feira (dos itens da unidade acima)</label>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">4. Avisos automáticos</h2>
        <p className="text-sm text-muted">Todo dia às 8h o sistema manda para as pessoas e grupos marcados acima um resumo com vencidos, vencendo em 7 dias, abaixo do mínimo, notas pendentes e as vendas de ontem no Córrego baixadas pelo GrandChef (só se houver algo). Às 21h vai o fechamento do dia: compras, produção, retiradas, envios para as lojas, vendas baixadas, perdas e contagens de hoje (também sai na hora escrevendo “fechamento” para o bot). Na segunda vai também o lembrete de contagem, e no domingo o resumo da semana (compras, produção, desperdício, envios para as lojas, diferenças de contagem). Precisa de <code>CRON_SECRET</code> na Vercel.</p>
        <div className="flex flex-wrap gap-2">
          <form action={testarAvisos}><button className="botao-secundario">Enviar resumo agora (teste)</button></form>
          <form action={testarLembrete}><button className="botao-secundario">Enviar lembrete agora (teste)</button></form>
          <form action={testarSemanal}><button className="botao-secundario">Enviar resumo da semana (teste)</button></form>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-2 text-sm">
        <h2 className="font-semibold">Como a pessoa usa</h2>
        <p>Ela escreve ou manda áudio do jeito dela: “Comprei 10 latas de Nescau 395 g, paguei 180”, “Levei 2 kg de açúcar pro Córrego”, “Joguei fora 1 litro de leite”, “Contei aqui 6 latas de milho”, “Fiz 2 receitas de pão da casa”. O bot mostra o que entendeu e ela toca em <b>Registrar</b>. Foto da nota: o bot lê os itens, propõe a compra e guarda a foto na Caixa de notas. Perguntas como “o que está acabando?”, “o que comprar?” ou “o que vence essa semana?” ele responde na hora. “Desfaz” reverte o último lançamento. “Levei 2 kg de açúcar pro Córrego” é um envio: sai da Casa e entra no estoque do Córrego, que as vendas do GrandChef baixam sozinhas (para o Cambuí, só sai da Casa). “Fiz 3 tortas de morango” põe as tortas prontas no estoque da Casa, sem baixar ingredientes; “peguei 3 farinhas e 2 ovos” é a saída dos ingredientes. Pão de queijo e croissant são assados na Casa: “tirei 12 pães de queijo pro Córrego” vira produção de 12 assados (o congelado sai sozinho, 90 g cada) e envio dos assados para a loja. “Preciso de 1 caixa de leite no Cambuí” vira um pedido para a Casa, atendido com “levei o pedido”. “Amanhã vamos fazer 3 bolos” mostra os insumos e o que falta, e monta a compra em duas etapas. “Mínimo de açúcar é 5 kg” ou “o leite agora é Piracanjuba” atualizam o cadastro.</p>
      </section>
    </>
  );
}
