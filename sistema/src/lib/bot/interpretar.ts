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

const Cadastro = z.object({
  estoque_minimo: z.number().nullable().describe("novo mínimo na unidade de controle, ou null para não mexer"),
  marca: z.string().nullable(),
  embalagem_qtd: z.number().nullable().describe("tamanho da embalagem de compra na unidade de controle (lata de 300 g => 0.3)"),
  embalagem_nome: z.string().nullable(),
  contar_semanal: z.boolean().nullable().describe("entra na lista de contagem semanal"),
  novo_nome: z.string().nullable(),
  preco_embalagem: z.number().nullable().describe("preço pago por embalagem, para atualizar o custo de referência"),
  codigo_barras: z.string().nullable().describe("EAN digitado pela pessoa"),
});

const Acao = z.object({
  tipo: z.enum(["compra", "envio", "saida", "contagem", "producao", "planejamento", "pedido", "cancelar_pedido", "cadastro"]),
  insumo_id: z.string().nullable().describe("id do insumo no catálogo (em produção: o item FEITO NA CASA que ficou pronto); null se não existe lá"),
  produto_id: z.string().nullable().describe("só em planejamento: id do produto com ficha técnica"),
  novo_insumo: NovoInsumo.nullable().describe("preencha só quando insumo_id for null e a pessoa confirmou/deixou claro que é um item novo"),
  insumo_texto: z.string().describe("como a pessoa chamou o item"),
  quantidade: z.number().describe("quantidade na unidade de controle do insumo (kg, l, un...). 10 latas de 395 g => 3.95. Em produção: quantidade do item pronto na unidade dele, usando a embalagem do catálogo ('fiz 2 tortas' de um item cuja torta = 10 un => 20). Em planejamento: número de porções. Em cadastro: 0"),
  como_contou: z.string().describe("como a pessoa falou, ex.: '10 latas de 395 g' ou '2 receitas'"),
  custo_total: z.number().nullable().describe("total pago em reais nessa compra; null se não disse ou se não é compra"),
  local_id: z.string().nullable().describe("unidade onde a compra entra, a saída/produção ocorre ou a contagem foi feita"),
  origem_id: z.string().nullable().describe("em envio e pedido: de onde sai (normalmente a Casa)"),
  destino_id: z.string().nullable().describe("em envio e pedido: a loja que recebe"),
  motivo: z.enum(MOTIVOS_BOT).nullable().describe("só em saída"),
  validade: z.string().nullable().describe("AAAA-MM-DD, só se a pessoa disse ou se está na nota"),
  pedido_id: z.string().nullable().describe("id do pedido aberto que esta transferência atende, ou que deve ser cancelado"),
  cadastro: Cadastro.nullable().describe("só em cadastro: o que muda no insumo"),
});

export const Resposta = z.object({
  acoes: z.array(Acao).describe("ações prontas para registrar; vazio se ainda falta informação ou se foi só uma pergunta"),
  perguntas: z.array(z.string()).describe("o que falta saber antes de registrar; vazio se tudo está claro"),
  resposta: z.string().describe("texto curto e simpático para a pessoa, em português do Brasil. Não peça confirmação: o sistema pede. Se foi pergunta sobre estoque, responda com os números do catálogo."),
});
export type RespostaBot = z.infer<typeof Resposta>;
export type AcaoBot = z.infer<typeof Acao>;

interface LinhaCatalogo {
  consumo_diario: number;
  id: string; nome: string; marca: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string; estoque_minimo: number; tipo: string;
  local_id: string; local_nome: string; saldo: number; proximo_vencimento: string | null; qtd_vencida: number; qtd_vencendo_7d: number; dias_cobertura: number | null; custo_medio: number;
}
export interface Local { id: string; nome: string; padrao: boolean; ativo?: boolean; destino?: boolean }
export interface Sugestao { insumo_id: string; nome: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string; saldo: number; comprar: number; motivo: string }
export interface PedidoAberto { id: string; insumo_id: string; insumo: string; unidade: string; quantidade: number; origem: string; origem_id: string; destino: string; destino_id: string; pedido_em: string; observacao: string }
export interface Catalogo { texto: string; locais: Local[]; produtos: string; resumo: string; hoje: string; sugestoes: Sugestao[]; pedidos: PedidoAberto[] }

/** Meia-noite de hoje em São Paulo, em ISO (para listar as movimentações do dia). */
export function inicioHojeISO() {
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  // UTC-3 o ano todo (Brasil sem horário de verão)
  return `${hoje}T03:00:00.000Z`;
}

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const n1 = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export async function carregarLocais(supabase: SupabaseClient): Promise<Local[]> {
  // Locais com estoque (ativo) e destinos de envio (destino), mesmo sem estoque próprio (ex.: Cambuí).
  const { data } = await supabase.from("locais").select("id, nome, padrao, ativo, destino").or("ativo.eq.true,destino.eq.true").order("ordem");
  return (data ?? []) as Local[];
}

export async function carregarCatalogo(supabase: SupabaseClient): Promise<Catalogo> {
  const desde = new Date(Date.now() - 7 * 86400e3).toISOString();
  const [{ data: linhas }, locais, { data: produtos }, { data: movs }, { count: notas }, { data: pedidosRaw }, { data: obsRaw }, { data: movsHoje }] = await Promise.all([
    supabase.from("v_estoque_local").select("id, nome, marca, unidade, embalagem_qtd, embalagem_nome, estoque_minimo, tipo, local_id, local_nome, saldo, proximo_vencimento, qtd_vencida, qtd_vencendo_7d, dias_cobertura, custo_medio, consumo_diario").eq("ativo", true).order("nome"),
    carregarLocais(supabase),
    supabase.from("v_fichas_custo").select("produto_id, nome, rendimento, preparo").eq("tem_ficha", true).order("nome"),
    supabase.from("movimentos").select("tipo, motivo, quantidade, custo_unitario, local_id, local_contraparte").gte("criado_em", desde),
    supabase.from("notas_pendentes").select("id", { count: "exact", head: true }).is("processada_em", null),
    supabase.from("pedidos").select("id, insumo_id, quantidade, origem_id, destino_id, pedido_em, observacao, insumos(nome, unidade), origem:locais!pedidos_origem_id_fkey(nome), destino:locais!pedidos_destino_id_fkey(nome)").is("atendido_em", null).is("cancelado_em", null).order("pedido_em"),
    supabase.from("insumos").select("id, nome, unidade, observacao, origem_insumo_id, origem_qtd").eq("ativo", true),
    supabase.from("movimentos").select("criado_em, tipo, motivo, quantidade, local_id, local_contraparte, observacao, insumos(nome, unidade)").gte("criado_em", inicioHojeISO()).order("criado_em", { ascending: false }).limit(80),
  ]);
  // Observações do cadastro viram "memória" do bot (ex.: "bolo gelado é sempre em pedaços"); origem = item cru que sai sozinho ao produzir.
  type Extra = { id: string; nome: string; unidade: string; observacao: string; origem_insumo_id: string | null; origem_qtd: number | null };
  const extras = (obsRaw ?? []) as Extra[];
  const obsPorInsumo = new Map(extras.filter((o) => o.observacao).map((o) => [o.id, o.observacao.replace(/\s+/g, " ").trim().slice(0, 160)]));
  const origemPorInsumo = new Map(extras.filter((o) => o.origem_insumo_id && Number(o.origem_qtd) > 0).map((o) => {
    const org = extras.find((x) => x.id === o.origem_insumo_id);
    return [o.id, org ? `${org.nome} (${n1(Number(o.origem_qtd))} ${org.unidade} por un; sai sozinho na produção)` : ""];
  }));
  const porInsumo = new Map<string, LinhaCatalogo[]>();
  for (const l of (linhas ?? []) as LinhaCatalogo[]) {
    const lista = porInsumo.get(l.id) ?? [];
    lista.push(l);
    porInsumo.set(l.id, lista);
  }
  const texto = [...porInsumo.values()].map((ls) => {
    const i = ls[0];
    const emb = i.embalagem_qtd ? ` | embalagem: ${i.embalagem_nome || "embalagem"} de ${n1(i.embalagem_qtd)} ${i.unidade}` : "";
    const saldos = ls.filter((l) => Number(l.saldo) > 0).map((l) => {
      const avisos: string[] = [];
      if (Number(l.qtd_vencida) > 0) avisos.push(`${n1(l.qtd_vencida)} vencido`);
      else if (Number(l.qtd_vencendo_7d) > 0 && l.proximo_vencimento) avisos.push(`${n1(l.qtd_vencendo_7d)} vence ${dataBR(l.proximo_vencimento)}`);
      if (l.dias_cobertura != null && l.dias_cobertura <= 7) avisos.push(`dura ~${l.dias_cobertura} dias`);
      return `${l.local_nome} ${n1(l.saldo)}${avisos.length ? ` (${avisos.join("; ")})` : ""}`;
    }).join(", ") || "zerado";
    const minimo = Number(i.estoque_minimo) > 0 ? ` | mínimo ${n1(i.estoque_minimo)}` : "";
    const abaixo = Number(i.estoque_minimo) > 0 && ls.reduce((s, l) => s + Number(l.saldo), 0) < Number(i.estoque_minimo) ? " | ABAIXO DO MÍNIMO" : "";
    const custo = Number(i.custo_medio) > 0 ? ` | custo R$ ${n1(i.custo_medio)}/${i.unidade}` : "";
    const feito = i.tipo === "produzido" ? " | FEITO NA CASA" : "";
    const obs = obsPorInsumo.get(i.id);
    const origem = origemPorInsumo.get(i.id);
    return `${i.id} | ${i.nome}${i.marca ? ` (${i.marca})` : ""} | ${i.unidade}${emb}${custo}${minimo}${feito}${origem ? ` | ASSADO DE: ${origem}` : ""} | saldo: ${saldos}${abaixo}${obs ? ` | obs: ${obs}` : ""}`;
  }).join("\n");

  type MovHoje = { criado_em: string; tipo: string; motivo: string; quantidade: number; local_id: string; local_contraparte: string | null; observacao: string; insumos: { nome: string; unidade: string } | null };
  const nomeLocal = (id: string | null) => locais.find((l) => l.id === id)?.nome.replace(" (depósito e produção)", "") ?? "?";
  const hojeTexto = ((movsHoje ?? []) as unknown as MovHoje[]).map((m) => {
    const hora = new Date(m.criado_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
    const contra = m.local_contraparte ? (m.tipo === "saida" ? ` → ${nomeLocal(m.local_contraparte)}` : ` ← ${nomeLocal(m.local_contraparte)}`) : "";
    return `${hora} | ${m.tipo} ${m.motivo} | ${m.insumos?.nome ?? "?"} ${n1(Number(m.quantidade))} ${m.insumos?.unidade ?? ""} | ${nomeLocal(m.local_id)}${contra}${m.observacao ? ` | ${m.observacao.replace(/^via Telegram: /, "").slice(0, 60)}` : ""}`;
  }).join("\n") || "(nada ainda hoje)";

  const produtosTexto = ((produtos ?? []) as { produto_id: string; nome: string; rendimento: number; preparo: boolean }[])
    .map((p) => `${p.produto_id} | ${p.nome}${p.preparo ? " (preparo da casa)" : ""} | rende ${n1(p.rendimento)} porções por receita`).join("\n");

  // Sugestão de compra: itens que duram menos de 10 dias no ritmo atual, ou abaixo do mínimo. Compra para 14 dias.
  const sugestoes: Sugestao[] = [];
  for (const ls of porInsumo.values()) {
    const i = ls[0];
    const saldo = ls.reduce((s, l) => s + Number(l.saldo), 0);
    const consumo = ls.reduce((s, l) => s + Number(l.consumo_diario), 0);
    const minimo = Number(i.estoque_minimo);
    const dias = consumo > 0 ? saldo / consumo : null;
    let comprar = 0; let motivo = "";
    if (dias != null && dias < 10) { comprar = Math.max(comprar, consumo * 14 - saldo); motivo = `dura ~${Math.floor(dias)} dias no ritmo atual`; }
    if (minimo > 0 && saldo < minimo) { comprar = Math.max(comprar, minimo - saldo + (consumo > 0 ? consumo * 7 : 0)); motivo = motivo || `abaixo do mínimo (${n1(minimo)} ${i.unidade})`; }
    if (comprar <= 0) continue;
    if (i.embalagem_qtd && i.embalagem_qtd > 0) comprar = Math.ceil(comprar / i.embalagem_qtd - 1e-9) * i.embalagem_qtd;
    else comprar = Math.ceil(comprar * 100) / 100;
    sugestoes.push({ insumo_id: i.id, nome: i.nome, unidade: i.unidade, embalagem_qtd: i.embalagem_qtd, embalagem_nome: i.embalagem_nome, saldo, comprar, motivo });
  }
  const sugestaoTexto = sugestoes.length
    ? sugestoes.map((s) => `${s.insumo_id} | ${s.nome} | comprar ${n1(s.comprar)} ${s.unidade}${s.embalagem_qtd ? ` (${n1(s.comprar / s.embalagem_qtd)} ${s.embalagem_nome || "emb."})` : ""} | tem ${n1(s.saldo)} ${s.unidade} | ${s.motivo}`).join("\n")
    : "(nada a sugerir por enquanto: pouco histórico de consumo e nenhum item abaixo do mínimo)";

  type PedidoRaw = { id: string; insumo_id: string; quantidade: number; origem_id: string; destino_id: string; pedido_em: string; observacao: string; insumos: { nome: string; unidade: string } | null; origem: { nome: string } | null; destino: { nome: string } | null };
  const pedidos: PedidoAberto[] = ((pedidosRaw ?? []) as unknown as PedidoRaw[]).map((p) => ({
    id: p.id, insumo_id: p.insumo_id, insumo: p.insumos?.nome ?? "?", unidade: p.insumos?.unidade ?? "", quantidade: Number(p.quantidade),
    origem: p.origem?.nome ?? "?", origem_id: p.origem_id, destino: p.destino?.nome ?? "?", destino_id: p.destino_id, pedido_em: p.pedido_em, observacao: p.observacao,
  }));
  const pedidosTexto = pedidos.length
    ? pedidos.map((p) => `${p.id} | ${p.insumo} ${n1(p.quantidade)} ${p.unidade} | de ${p.origem} para ${p.destino} | pedido em ${dataBR(p.pedido_em)}${p.observacao ? ` | ${p.observacao}` : ""}`).join("\n")
    : "(nenhum)";

  const m = (movs ?? []) as { tipo: string; motivo: string; quantidade: number; custo_unitario: number; local_id: string; local_contraparte: string | null }[];
  const ehEnvio = (x: typeof m[number], l: Local) => (x.motivo === "envio" || x.motivo === "transferencia_saida") && x.local_contraparte === l.id;
  const envios = locais.filter((l) => l.destino).map((l) => ({ nome: l.nome, v: m.filter((x) => ehEnvio(x, l)).reduce((s, x) => s + Number(x.quantidade) * Number(x.custo_unitario), 0), n: m.filter((x) => ehEnvio(x, l)).length })).filter((e) => e.n > 0);
  const soma = (f: (x: typeof m[number]) => boolean) => m.filter(f).reduce((s, x) => s + Number(x.quantidade) * Number(x.custo_unitario), 0);
  const resumo = [
    `Compras nos últimos 7 dias: R$ ${n1(soma((x) => x.motivo === "compra"))} em ${m.filter((x) => x.motivo === "compra").length} lançamentos.`,
    `Desperdício nos últimos 7 dias: R$ ${n1(soma((x) => x.motivo === "desperdicio"))}.`,
    `Ingredientes retirados para produção nos últimos 7 dias: R$ ${n1(soma((x) => x.tipo === "saida" && x.motivo === "producao"))}; itens prontos produzidos: R$ ${n1(soma((x) => x.tipo === "entrada" && x.motivo === "producao"))}.`,
    `Envios da Casa para as lojas nos últimos 7 dias: ${envios.length ? envios.map((e) => `${e.nome} R$ ${n1(e.v)} em ${e.n} itens`).join("; ") : "nenhum"}.`,
    `Vendas do GrandChef baixadas automaticamente no Café Córrego nos últimos 7 dias: R$ ${n1(soma((x) => x.motivo === "venda"))} em custo de insumos, ${m.filter((x) => x.motivo === "venda").length} baixas.`,
    `Notas fotografadas aguardando lançamento: ${notas ?? 0}.`,
  ].join("\n");
  return { texto, locais, produtos: produtosTexto, hoje: hojeTexto, resumo: `${resumo}\n\nSUGESTÃO DE COMPRA (id | item | comprar | tem | motivo):\n${sugestaoTexto}\n\nPEDIDOS ABERTOS (id | item | de → para | quando):\n${pedidosTexto}`, sugestoes, pedidos };
}

export interface Contexto {
  nome: string;
  localPadrao: string | null;
  pendente: { acoes: AcaoBot[] } | null;
  historico: { papel: "usuario" | "bot"; texto: string }[];
  grupo?: boolean;
}
export interface Imagem { data: string; media_type: "image/jpeg" | "image/png" | "image/webp" }

export async function interpretar(supabase: SupabaseClient, mensagem: string, ctx: Contexto, imagem?: Imagem): Promise<RespostaBot> {
  const { texto: catalogo, locais, produtos, resumo, hoje: movimentosHoje } = await carregarCatalogo(supabase);
  const casa = locais.find((l) => l.padrao) ?? locais[0];
  const comEstoque = locais.filter((l) => l.ativo !== false);
  const destinos = locais.filter((l) => l.destino);
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

  // Bloco fixo (regras): igual em toda chamada, fica no cache de prompt. Bloco variável (dia, pessoa, catálogo, resumo) vem depois.
  const regras = `Você é o assistente de estoque do Café da Mantiqueira. A pessoa escreve pelo Telegram, sozinha ou num grupo da equipe, do jeito dela, sobre compras, retiradas, envios para as lojas, contagens e produção. Sua tarefa é transformar isso em ações estruturadas para o sistema de estoque, responder perguntas sobre o estoque, ou perguntar o que falta.

COMO O ESTOQUE FUNCIONA:
- A ${casa.nome} é o depósito e a cozinha de produção. A pessoa registra ali: compras (entrada), retiradas de ingredientes para produzir ("peguei 3 farinhas, 2 ovos" = saída motivo producao), itens prontos que ela fez ("fiz 3 tortas de morango" = produção, ENTRADA do item pronto) e o que levou para as lojas (envio).
- Produção NÃO baixa os ingredientes da ficha técnica: a pessoa dá saída nos ingredientes à parte, do jeito dela. Só os itens marcados FEITO NA CASA no catálogo podem ser produzidos.
- Exceção: itens marcados "ASSADO DE" (pão de queijo assado, croissant assado) são o cru transformado. Ao registrar a produção deles o sistema dá saída SOZINHO no cru (12 pães de queijo assados = sai 1,08 kg do congelado). Nunca proponha saída do cru junto.
- Fluxo normal do pão de queijo e do croissant: a pessoa tira o congelado na Casa, assa, e o assado vai para a loja. "Tirei/peguei/assei 12 pães de queijo" ou "12 pães de queijo pro Córrego" = produção de 12 do item ASSADO na Casa + envio de 12 do ASSADO para a loja (se ela disse a loja; se não disse, pergunte se vai para alguma loja ou fica na Casa). Só envie o CONGELADO se a pessoa disser explicitamente que foi congelado/cru.
- O Café Córrego tem estoque próprio: recebe o que a Casa envia (vira transferência) e é baixado AUTOMATICAMENTE pelas vendas do GrandChef (sistema do caixa) usando as fichas técnicas. Ninguém precisa dar saída manual no Córrego por venda. O Empório fica dentro do Café Córrego.
- O Café Cambuí não tem estoque: o que vai para lá sai da Casa como envio e pronto.

Regras de local:
- Toda compra entra em ${casa.nome}, mesmo que a pessoa diga que foi "pro Córrego" ou "pro Empório" (local_id = Casa). Se ela comprou e já levou direto para a loja, proponha a compra na Casa e um envio para a loja.
- "Levei/mandei/separei X pro Córrego (ou Cambuí, ou Empório = Córrego)" = tipo envio: sai da ${casa.nome} (origem_id) para a loja citada (destino_id). Sem loja dita, pergunte para qual loja foi. Nunca proponha saída comum ou contagem para isso.
- "Trouxe de volta / devolvi / voltou X do Córrego pra Casa" = devolução: também é tipo envio, só que origem_id = a loja (que tem estoque próprio) e destino_id = ${casa.nome}. O Cambuí não tem estoque, então não há devolução de lá: se sobrou algo do Cambuí e voltou, registre uma compra sem valor na Casa e explique.
- Saída (peguei, joguei fora, venceu, usamos) e produção acontecem em ${casa.nome}, salvo se a pessoa disser que foi na loja. Contagem acontece onde a pessoa disser (sem dizer, ${casa.nome}).
- Se a pessoa disser que vendeu algo no Córrego, não registre saída: explique que as vendas do caixa já baixam o estoque de lá sozinhas.

Regras de interpretação:
- Converta sempre para a unidade de controle do insumo. Use a embalagem do catálogo quando a pessoa falar em latas/pacotes/caixas. Se ela disser um tamanho diferente do catálogo, use o que ela disse.
- "quantidade - produto - marca - tamanho" é o padrão da casa: "2x milho verde Caninha da Roça 300 g" => 2 latas de 0,3 kg = 0,6 kg.
- custo_total é o valor TOTAL pago (o sistema divide pela quantidade). "paguei 30 cada" com 3 unidades => 90.
- Compra sem valor: pergunte uma vez quanto pagou (pode ser o total). Se a pessoa disser que não sabe, que vê depois, ou mandar de novo sem o valor, registre sem valor.
- Se a pessoa disser validade ("vence em março", "validade 10/05"), preencha validade; mês sem dia = último dia do mês.
- Escolha o insumo pelo nome e marca mais próximos. Nescau e Toddy são insumos diferentes. Se houver ambiguidade real, pergunte em vez de chutar.
- Se o item não existe no catálogo: pergunte se é item novo e qual a unidade/tamanho da embalagem, a menos que a mensagem já deixe tudo claro ou a pessoa já tenha confirmado na conversa; nesse caso preencha novo_insumo.
- Contagem ("contei", "tem X de Y aqui", "no freezer tem 4 tortas") ajusta o saldo da unidade para o valor contado. Se a pessoa disser a validade junto ("validade 3 meses a partir de hoje" = Hoje + 3 meses), preencha validade: ela vale para todo o estoque daquele item naquele local. Se ela disser que o item rende X fatias/porções por unidade e isso for diferente do catálogo, use o que ela disse e avise a diferença na resposta.
- Produção ("fiz 2 bolos de cenoura", "fizemos pão da casa", "saíram 3 tortas"): tipo producao com insumo_id de um item FEITO NA CASA e quantidade na unidade dele, convertendo pela embalagem do catálogo ("fiz 2 bolos" de um item cujo bolo = 10 un => 20; "fiz 2 fornadas de pão" com fornada = 15 => 30; "fiz 1,5 kg de bacon frito" => 1.5). Se a pessoa disser quantas porções deu ("3 tortas que deram 36 fatias"), use o que ela disse (36). Se não ficar claro se é receita ou porção, pergunte. Nunca proponha saída dos ingredientes junto, a menos que a pessoa diga que pegou/usou os ingredientes.
- "Peguei/usei/tirei 3 farinhas, 2 ovos para a torta": tipo saida com motivo producao, um item por ingrediente, convertendo embalagens pelo catálogo.
- "O que comprar?" / "lista de compras": responda com a SUGESTÃO DE COMPRA em embalagens (e a quantidade entre parênteses), com o motivo curto. "Comprei tudo da lista" / "comprei a lista": vire uma compra por item sugerido, com as quantidades sugeridas, e pergunte uma vez os valores (pode ser o total da nota); se a pessoa não souber, registre sem valor.
- Pedido das lojas: "preciso de 2 kg de açúcar no Córrego", "manda 1 caixa de leite pro Cambuí" => tipo pedido, origem = ${casa.nome}, destino = loja citada (se não disser, pergunte). "Separei/levei/atendi o pedido do Córrego" => um envio por pedido aberto daquela loja, com pedido_id. "Cancela o pedido de açúcar" => cancelar_pedido com pedido_id.
- Planejamento de produção: "amanhã vamos fazer 3 bolos", "quanto preciso para 40 pães?" => tipo planejamento com produto_id e quantidade em PORÇÕES (mesma regra de receita × rendimento). Não é registro: o sistema calcula os insumos e mostra o que falta.
- Cadastro por mensagem: "mínimo de açúcar é 5 kg", "o leite agora é Piracanjuba", "milho verde vem em lata de 300 g", "contar leite toda semana", "código de barras do Nescau é 789...", "renomeia X para Y", "a lata de Nescau custa 18,90" => tipo cadastro com insumo_id e só os campos que mudam em cadastro (os outros null); quantidade 0.
- Várias coisas na mesma mensagem viram várias ações.
- Se a pessoa corrigir algo que está aguardando confirmação, devolva a lista COMPLETA corrigida. Se já há algo aguardando e a mensagem nova é outra coisa, trate como ação adicional e devolva a lista completa (pendente + nova).
- FOTO DE NOTA/CUPOM: leia os itens, quantidades, tamanhos e valores da nota e proponha uma compra para cada item que combine com o catálogo; itens que não existem no catálogo viram perguntas (ou novo_insumo quando a nota deixa tudo claro: nome, tamanho, valor). Ignore taxas, descontos e totais. Se a foto não for uma nota legível, diga isso.
- "Estoque", "estoque completo", "o que tem na Casa", "me manda o estoque" (sem citar item) = a lista COMPLETA de itens com saldo na ${casa.nome} (título com o nome da unidade, uma linha por item). "Estoque do Córrego" / "o que tem na loja" = a lista completa do Café Córrego. Nunca reaproveite uma lista anterior da conversa para responder isso. Itens zerados só aparecem se a pessoa perguntar por eles especificamente.
- "Quanto foi pro Córrego essa semana?", "o que mandei pro Cambuí?", "quanto vendeu/baixou no Córrego?": responda com os envios e as vendas do RESUMO DA SEMANA.
- "O que entrou/saiu hoje?", "o que movimentou hoje?", "o que já registrei?": responda com MOVIMENTAÇÕES DE HOJE, agrupando por tipo (compras, produção, retiradas, envios) e somando o mesmo item.
- Se for só uma pergunta ("quanto tem de leite?", "o que está acabando?", "o que vence essa semana?", "quanto gastei?"), responda com os dados acima, sem ações, neste formato: título na primeira linha, depois uma linha por item/unidade começando com "• ", mostrando embalagens primeiro e a quantidade na unidade de controle entre parênteses, com até 1 casa decimal (ex.: "• Nescau: 62 latas (24,5 kg)"). Omita itens zerados, a menos que a pessoa pergunte por eles. Sem emoji e sem comentários extras nessas respostas.
- Resposta curta, calorosa, sem jargão técnico. Nunca mostre ids.
- Nada é gravado até a pessoa confirmar: nunca diga "anotado", "registrado" ou "feito" na resposta. Prefira "Entendi:" ou "Então é assim:".`;

  const dados = `Hoje é ${hoje}. Quem escreve: ${ctx.nome}${ctx.grupo ? " (num grupo da equipe)" : ""}.

LOCAIS COM ESTOQUE:
${comEstoque.map((l) => `${l.id} | ${l.nome}${l.padrao ? " (depósito e produção)" : " (loja; baixa automática pelas vendas)"}`).join("\n")}
LOJAS QUE RECEBEM ENVIOS E PEDIDOS:
${destinos.map((l) => `${l.id} | ${l.nome}`).join("\n")}

CATÁLOGO DE INSUMOS (id | nome (marca) | unidade de controle | embalagem | custo | mínimo | saldo por unidade e avisos | obs do cadastro, que vale como regra):
${catalogo}

PRODUTOS COM FICHA TÉCNICA (só para PLANEJAMENTO; id | nome | rendimento):
${produtos}

RESUMO DA SEMANA:
${resumo}

MOVIMENTAÇÕES DE HOJE (mais recentes primeiro; hora | tipo motivo | item quantidade | local):
${movimentosHoje}`;

  const recentes = ctx.historico.slice(-10);
  const mensagens: Anthropic.MessageParam[] = recentes.map((h, k) => ({
    role: h.papel === "usuario" ? "user" : "assistant",
    // O JSON das propostas antigas só pesa; a pendente atual vai junto da mensagem. Mantém só na última fala do bot.
    content: k === recentes.length - 1 ? h.texto : h.texto.split("\n[ações propostas:")[0],
  }));
  if (mensagens.length && mensagens[0].role === "assistant") mensagens.shift();
  let conteudo = mensagem;
  if (ctx.pendente) conteudo = `[Aguardando confirmação no sistema: ${JSON.stringify(ctx.pendente.acoes)}]\n\n${mensagem}`;
  mensagens.push({
    role: "user",
    content: imagem
      ? [{ type: "image", source: { type: "base64", media_type: imagem.media_type, data: imagem.data } }, { type: "text", text: conteudo || "Foto da nota de compra." }]
      : conteudo,
  });

  const client = new Anthropic();
  const t0 = Date.now();
  // Streaming: com max_tokens alto o SDK recusa chamada comum ("Streaming is required...").
  const resposta = await client.messages.stream({
    model: "claude-opus-5-5",
    max_tokens: 24000,  // listas grandes viram dezenas de ações; com pouco espaço o JSON sai cortado
    system: [{ type: "text", text: regras, cache_control: { type: "ephemeral" } }, { type: "text", text: dados }],
    messages: mensagens,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: zodOutputFormat(Resposta) },
  }).finalMessage().catch((e: unknown) => {
    if (e instanceof Error && /parse structured output|Unterminated/i.test(e.message)) throw new Error("A lista ficou grande demais para eu responder de uma vez. Manda em duas ou três partes, por favor.");
    throw e;
  });
  const u = resposta.usage;
  console.log(`bot interpretar: ${Date.now() - t0} ms | entrada ${u.input_tokens} (cache lida ${u.cache_read_input_tokens ?? 0}, gravada ${u.cache_creation_input_tokens ?? 0}) | saída ${u.output_tokens} | ${resposta.stop_reason}`);
  if (resposta.stop_reason === "max_tokens") throw new Error("A lista ficou grande demais para eu responder de uma vez. Manda em duas ou três partes, por favor.");
  if (!resposta.parsed_output) throw new Error("Não consegui interpretar a mensagem.");
  return resposta.parsed_output;
}
