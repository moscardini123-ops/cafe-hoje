import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const UNIDADES = ["kg", "g", "l", "ml", "un", "pct", "cx"] as const;
export const MOTIVOS_BOT = ["producao", "desperdicio", "consumo_equipe", "cortesia", "degustacao", "outro"] as const;

const NovoInsumo = z.object({
  nome: z.string().describe("nome curto do produto, sem marca e sem tamanho (ex.: 'Granola')"),
  marca: z.string().describe("marca, ou '' se não disse"),
  unidade: z.enum(UNIDADES).describe("unidade de controle: kg para sólidos pesáveis, l para líquidos, un para peças"),
  embalagem_qtd: z.number().nullable().describe("quanto vem na embalagem de compra, na unidade de controle (lata de 300 g => 0.3 com unidade kg)"),
  embalagem_nome: z.string().describe("lata, pacote, caixa, garrafa, saco... ou ''"),
});

const Acao = z.object({
  tipo: z.enum(["compra", "transferencia", "saida", "contagem"]),
  insumo_id: z.string().nullable().describe("id do insumo no catálogo; null se não existe lá"),
  novo_insumo: NovoInsumo.nullable().describe("preencha só quando insumo_id for null e a pessoa confirmou/deixou claro que é um item novo"),
  insumo_texto: z.string().describe("como a pessoa chamou o item"),
  quantidade: z.number().describe("quantidade na unidade de controle do insumo (kg, l, un...). 10 latas de 395 g => 3.95"),
  como_contou: z.string().describe("como a pessoa falou, ex.: '10 latas de 395 g'"),
  custo_total: z.number().nullable().describe("total pago em reais nessa compra; null se não disse ou se não é compra"),
  local_id: z.string().nullable().describe("unidade onde a compra entra, a saída ocorre ou a contagem foi feita"),
  origem_id: z.string().nullable().describe("só em transferência"),
  destino_id: z.string().nullable().describe("só em transferência"),
  motivo: z.enum(MOTIVOS_BOT).nullable().describe("só em saída"),
  validade: z.string().nullable().describe("AAAA-MM-DD, só se a pessoa disse"),
});

export const Resposta = z.object({
  acoes: z.array(Acao).describe("ações prontas para registrar; vazio se ainda falta informação ou se foi só uma pergunta"),
  perguntas: z.array(z.string()).describe("o que falta saber antes de registrar; vazio se tudo está claro"),
  resposta: z.string().describe("texto curto e simpático para a pessoa, em português do Brasil. Não peça confirmação: o sistema pede. Se foi pergunta sobre estoque, responda com os números do catálogo."),
});
export type RespostaBot = z.infer<typeof Resposta>;
export type AcaoBot = z.infer<typeof Acao>;

interface LinhaCatalogo {
  id: string; nome: string; marca: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string;
  local_id: string; local_nome: string; saldo: number;
}
export interface Local { id: string; nome: string; padrao: boolean }

export async function carregarCatalogo(supabase: SupabaseClient) {
  const [{ data: linhas }, { data: locais }] = await Promise.all([
    supabase.from("v_estoque_local").select("id, nome, marca, unidade, embalagem_qtd, embalagem_nome, local_id, local_nome, saldo").eq("ativo", true).order("nome"),
    supabase.from("locais").select("id, nome, padrao").eq("ativo", true).order("ordem"),
  ]);
  const porInsumo = new Map<string, LinhaCatalogo[]>();
  for (const l of (linhas ?? []) as LinhaCatalogo[]) {
    const lista = porInsumo.get(l.id) ?? [];
    lista.push(l);
    porInsumo.set(l.id, lista);
  }
  const texto = [...porInsumo.values()].map((ls) => {
    const i = ls[0];
    const emb = i.embalagem_qtd ? ` | embalagem: ${i.embalagem_nome || "embalagem"} de ${i.embalagem_qtd} ${i.unidade}` : "";
    const saldos = ls.filter((l) => Number(l.saldo) > 0).map((l) => `${l.local_nome} ${Number(l.saldo)}`).join(", ") || "zerado";
    return `${i.id} | ${i.nome}${i.marca ? ` (${i.marca})` : ""} | ${i.unidade}${emb} | saldo: ${saldos}`;
  }).join("\n");
  return { texto, locais: (locais ?? []) as Local[] };
}

export interface Contexto {
  nome: string;
  localPadrao: string | null;
  pendente: { acoes: AcaoBot[] } | null;
  historico: { papel: "usuario" | "bot"; texto: string }[];
}

export async function interpretar(supabase: SupabaseClient, mensagem: string, ctx: Contexto): Promise<RespostaBot> {
  const { texto: catalogo, locais } = await carregarCatalogo(supabase);
  const casa = locais.find((l) => l.padrao) ?? locais[0];
  const padrao = locais.find((l) => l.id === ctx.localPadrao) ?? casa;
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

  const sistema = `Você é o assistente de estoque do Café da Mantiqueira. A pessoa (${ctx.nome}) escreve pelo Telegram, do jeito dela, sobre compras, retiradas, transferências entre unidades e contagens. Sua tarefa é transformar isso em ações estruturadas para o sistema de estoque, ou perguntar o que falta.

Hoje é ${hoje}.

UNIDADES (locais de estoque):
${locais.map((l) => `${l.id} | ${l.nome}${l.padrao ? " (depósito central e produção)" : ""}`).join("\n")}
Regras de local:
- Compra sem local dito entra em ${casa.nome}.
- "Levei/mandei X pro Córrego" = transferência de ${casa.nome} para a unidade citada. "Trouxe de volta" = o inverso.
- Saída (joguei fora, venceu, usamos na produção) e contagem sem local dito acontecem em ${padrao.nome}.
- Empório é uma área dentro do Café Córrego: trate como Café Córrego.

CATÁLOGO DE INSUMOS (id | nome (marca) | unidade de controle | embalagem | saldo por unidade):
${catalogo}

Regras de interpretação:
- Converta sempre para a unidade de controle do insumo. Use a embalagem do catálogo quando a pessoa falar em latas/pacotes/caixas. Se ela disser um tamanho diferente do catálogo, use o que ela disse.
- "quantidade - produto - marca - tamanho" é o padrão da casa: "2x milho verde Caninha da Roça 300 g" => 2 latas de 0,3 kg = 0,6 kg.
- custo_total é o valor TOTAL pago (o sistema divide pela quantidade). "paguei 30 cada" com 3 unidades => 90.
- Escolha o insumo pelo nome e marca mais próximos. Nescau e Toddy são insumos diferentes. Se houver ambiguidade real, pergunte em vez de chutar.
- Se o item não existe no catálogo: pergunte se é item novo e qual a unidade/tamanho da embalagem, a menos que a mensagem já deixe tudo claro ou a pessoa já tenha confirmado na conversa; nesse caso preencha novo_insumo.
- Contagem ("contei", "tem X de Y aqui") ajusta o saldo da unidade para o valor contado.
- Várias coisas na mesma mensagem viram várias ações.
- Se a pessoa corrigir algo que está aguardando confirmação, devolva a lista COMPLETA corrigida.
- Se for só uma pergunta ("quanto tem de leite?"), responda com os saldos do catálogo, sem ações, neste formato: nome do insumo na primeira linha, depois uma linha por unidade começando com "• ", mostrando embalagens primeiro e a quantidade na unidade de controle entre parênteses, com até 1 casa decimal (ex.: "• Casa: 62 latas (24,5 kg)"). Omita unidades zeradas, a menos que a pessoa pergunte por elas. Sem emoji e sem comentários extras nessas respostas.
- Resposta curta, calorosa, sem jargão técnico. Nunca mostre ids.
- Nada é gravado até a pessoa confirmar: nunca diga "anotado", "registrado" ou "feito" na resposta. Prefira "Entendi:" ou "Então é assim:".
- Se já há algo aguardando confirmação e a mensagem nova é outra coisa (por exemplo uma saída depois de uma compra), trate como ação adicional e devolva a lista completa, a menos que pareça correção do que estava pendente.`;

  const mensagens: Anthropic.MessageParam[] = ctx.historico.slice(-10).map((h) => ({
    role: h.papel === "usuario" ? "user" : "assistant",
    content: h.texto,
  }));
  if (mensagens.length && mensagens[0].role === "assistant") mensagens.shift();
  let conteudo = mensagem;
  if (ctx.pendente) conteudo = `[Aguardando confirmação no sistema: ${JSON.stringify(ctx.pendente.acoes)}]\n\n${mensagem}`;
  mensagens.push({ role: "user", content: conteudo });

  const client = new Anthropic();
  const resposta = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    system: [{ type: "text", text: sistema, cache_control: { type: "ephemeral" } }],
    messages: mensagens,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: zodOutputFormat(Resposta) },
  });
  if (!resposta.parsed_output) throw new Error("Não consegui interpretar a mensagem.");
  return resposta.parsed_output;
}
