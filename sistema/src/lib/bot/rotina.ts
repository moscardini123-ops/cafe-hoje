import { criarClienteAdmin } from "@/lib/supabase/admin";
import { MOTIVOS, qtd, type Motivo } from "@/lib/tipos";
import { carregarLocais } from "./interpretar";
import { cabecalho, enviarMensagem, esc } from "./telegram";

interface Linha {
  id: string; nome: string; marca: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string; estoque_minimo: number; contar_semanal: boolean;
  local_id: string; local_nome: string; saldo: number; valor_estoque: number; proximo_vencimento: string | null; qtd_vencida: number; qtd_vencendo_7d: number; abaixo_minimo: boolean;
}
interface Destinatario { chat_id: number; nome_telegram: string | null; perfil_id: string | null; local_padrao: string | null; avisos: boolean; lembrete_contagem: boolean; grupo?: boolean }
export interface FalhaEnvio { chat_id: number; nome: string; erro: string }

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const hojeBR = () => new Date().toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).replace(".", "");
const emb = (q: number, l: Linha) => (l.embalagem_qtd && l.embalagem_qtd > 0 && !(l.embalagem_qtd === 1 && ["un", "pct", "cx"].includes(l.unidade))
  ? `${Number((q / l.embalagem_qtd).toFixed(1)).toLocaleString("pt-BR")} ${l.embalagem_nome || "emb."}${q / l.embalagem_qtd !== 1 ? "s" : ""} (${qtd(q, l.unidade)})`
  : qtd(q, l.unidade));

export function ehDomingo() {
  return new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Sao_Paulo" }) === "Sun";
}

export function ehSegunda() {
  return new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Sao_Paulo" }) === "Mon";
}

/** Pessoas liberadas (chat privado) + grupos da equipe. */
async function carregarDestinatarios(supabase: ReturnType<typeof criarClienteAdmin>): Promise<Destinatario[]> {
  const [{ data: dest }, { data: grupos }] = await Promise.all([
    supabase.from("telegram_usuarios").select("chat_id, nome_telegram, perfil_id, local_padrao, avisos, lembrete_contagem").not("perfil_id", "is", null),
    supabase.from("telegram_conversas").select("chat_id, titulo, local_padrao, avisos, lembrete_contagem").neq("tipo", "private"),
  ]);
  return [
    ...((dest ?? []) as Destinatario[]),
    ...((grupos ?? []) as { chat_id: number; titulo: string; local_padrao: string | null; avisos: boolean; lembrete_contagem: boolean }[])
      .map((g) => ({ chat_id: g.chat_id, nome_telegram: g.titulo || "grupo", perfil_id: null, local_padrao: g.local_padrao, avisos: g.avisos, lembrete_contagem: g.lembrete_contagem, grupo: true })),
  ];
}

/** Fechamento do dia (21h): tudo que entrou e saiu hoje, para quem recebe avisos. */
export async function rodarFechamento() {
  const supabase = criarClienteAdmin();
  const [destinatarios, locais] = await Promise.all([carregarDestinatarios(supabase), carregarLocais(supabase)]);
  const texto = await textoFechamento(supabase, locais);
  let enviados = 0;
  const falhas: FalhaEnvio[] = [];
  for (const d of destinatarios.filter((d) => d.avisos)) {
    try {
      await enviarMensagem(d.chat_id, texto);
      enviados++;
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      falhas.push({ chat_id: d.chat_id, nome: d.nome_telegram || String(d.chat_id), erro });
      console.error(`Telegram: não enviou fechamento para ${d.chat_id}: ${erro}`);
    }
  }
  return { enviados, falhas };
}

/** Início da janela do fechamento: ontem às 21h em São Paulo (= 0h UTC de hoje), para um fechamento emendar no anterior. */
function inicioJanelaFechamento() {
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return `${hoje}T00:00:00.000Z`;
}

/** As movimentações desde ontem às 21h, agrupadas por tipo e por item. Também responde "fechamento" no bot. */
export async function textoFechamento(supabase: ReturnType<typeof criarClienteAdmin>, locais: { id: string; nome: string; padrao?: boolean }[]) {
  type M = { tipo: string; motivo: string; quantidade: number; custo_unitario: number; local_id: string; local_contraparte: string | null; insumo_id: string; insumos: { nome: string; unidade: string } | null };
  const { data } = await supabase.from("movimentos").select("tipo, motivo, quantidade, custo_unitario, local_id, local_contraparte, insumo_id, insumos(nome, unidade)").gte("criado_em", inicioJanelaFechamento());
  const m = (data ?? []) as unknown as M[];
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const nomeLocal = (id: string | null) => (locais.find((l) => l.id === id)?.nome ?? "?").replace(" (depósito e produção)", "").replace("Café ", "");
  type G = { nome: string; unidade: string; q: number; v: number; chave2: string | null };
  const agrupar = (f: (x: M) => boolean, chave2: (x: M) => string | null = () => null) => {
    const map = new Map<string, G>();
    for (const x of m.filter(f)) {
      const k = `${x.insumo_id}|${chave2(x) ?? ""}`;
      const g = map.get(k) ?? { nome: x.insumos?.nome ?? "?", unidade: x.insumos?.unidade ?? "", q: 0, v: 0, chave2: chave2(x) };
      g.q += Number(x.quantidade); g.v += Number(x.quantidade) * Number(x.custo_unitario);
      map.set(k, g);
    }
    return [...map.values()].sort((a, b) => b.v - a.v);
  };
  const q = (g: G) => qtd(Math.round(g.q * 1000) / 1000, g.unidade);
  const lista = (itens: G[], linha: (g: G) => string, max = 15) =>
    itens.slice(0, max).map(linha).join("\n") + (itens.length > max ? `\n• … e mais ${itens.length - max} itens` : "");
  const total = (itens: G[]) => itens.reduce((s, g) => s + g.v, 0);

  const compras = agrupar((x) => x.tipo === "entrada" && x.motivo === "compra");
  const producao = agrupar((x) => x.tipo === "entrada" && x.motivo === "producao");
  const retiradas = agrupar((x) => x.tipo === "saida" && x.motivo === "producao");
  const casaId = (locais.find((l) => l.padrao) ?? locais[0])?.id;
  const envios = agrupar((x) => x.tipo === "saida" && (x.motivo === "envio" || x.motivo === "transferencia_saida") && x.local_contraparte !== casaId, (x) => x.local_contraparte);
  const devolucoes = agrupar((x) => x.tipo === "saida" && x.motivo === "transferencia_saida" && x.local_contraparte === casaId, (x) => x.local_id);
  const vendas = agrupar((x) => x.tipo === "saida" && x.motivo === "venda", (x) => x.local_id);
  const perdas = agrupar((x) => x.tipo === "saida" && ["desperdicio", "consumo_equipe", "cortesia", "degustacao", "outro"].includes(x.motivo), (x) => x.motivo);
  const ajustes = agrupar((x) => x.motivo === "ajuste_entrada" || x.motivo === "ajuste_saida", (x) => x.motivo);
  const estornos = agrupar((x) => x.motivo === "devolucao");

  const blocos: string[] = [];
  if (compras.length) blocos.push(`🛒 <b>Compras</b> (${brl(total(compras))})\n${lista(compras, (g) => `• ${esc(g.nome)}: ${q(g)} (${brl(g.v)})`)}`);
  if (producao.length) blocos.push(`👩‍🍳 <b>Produção</b> (itens prontos)\n${lista(producao, (g) => `• ${esc(g.nome)}: ${q(g)}`)}`);
  if (retiradas.length) blocos.push(`🥣 <b>Retirado para produzir</b> (${brl(total(retiradas))})\n${lista(retiradas, (g) => `• ${esc(g.nome)}: ${q(g)}`)}`);
  if (envios.length) blocos.push(`🚚 <b>Envios para as lojas</b> (${brl(total(envios))})\n${lista(envios, (g) => `• ${esc(g.nome)}: ${q(g)} → ${esc(nomeLocal(g.chave2))}`)}`);
  if (devolucoes.length) blocos.push(`↩️ <b>Voltou para a Casa</b> (${brl(total(devolucoes))})\n${lista(devolucoes, (g) => `• ${esc(g.nome)}: ${q(g)} ← ${esc(nomeLocal(g.chave2))}`)}`);
  if (vendas.length) {
    const porLoja = new Map<string, { n: number; v: number }>();
    for (const g of vendas) { const p = porLoja.get(g.chave2 ?? "") ?? { n: 0, v: 0 }; p.n++; p.v += g.v; porLoja.set(g.chave2 ?? "", p); }
    blocos.push(`🧾 <b>Vendas baixadas pelo GrandChef</b>\n${[...porLoja.entries()].map(([loc, p]) => `• ${esc(nomeLocal(loc))}: ${p.n} itens, ${brl(p.v)} em custo`).join("\n")}`);
  }
  if (perdas.length) blocos.push(`🗑 <b>Perdas e outras saídas</b> (${brl(total(perdas))})\n${lista(perdas, (g) => `• ${esc(g.nome)}: ${q(g)} (${esc(MOTIVOS[g.chave2 as Motivo]?.rotulo ?? g.chave2 ?? "")})`)}`);
  if (ajustes.length) blocos.push(`📋 <b>Contagens</b>\n${lista(ajustes, (g) => `• ${esc(g.nome)}: ${g.chave2 === "ajuste_entrada" ? "sobrou" : "faltou"} ${q(g)}`)}`);
  if (estornos.length) blocos.push(`↩️ <b>Estornos</b>\n${lista(estornos, (g) => `• ${esc(g.nome)}: ${q(g)}`)}`);
  const titulo = cabecalho("📒", "Movimentações do dia", hojeBR());
  if (!blocos.length) return `${titulo}Nenhuma movimentação desde ontem às 21h.`;
  return `${titulo}${m.length} lançamentos desde ontem às 21h.\n\n${blocos.join("\n\n")}`;
}

/** Rotina diária: avisos de estoque para quem pediu e, na segunda, lembrete de contagem. */
export async function rodarRotina(opts: { forcarLembrete?: boolean; soAvisos?: boolean; soLembrete?: boolean; soSemanal?: boolean; forcarSemanal?: boolean; forcarAvisos?: boolean } = {}) {
  const supabase = criarClienteAdmin();
  const ontem = new Date(Date.now() - 86400e3).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const [{ data: dest }, { data: grupos }, { data: linhas }, locais, { count: notas }, { data: vendasOntem }] = await Promise.all([
    supabase.from("telegram_usuarios").select("chat_id, nome_telegram, perfil_id, local_padrao, avisos, lembrete_contagem").not("perfil_id", "is", null),
    supabase.from("telegram_conversas").select("chat_id, titulo, local_padrao, avisos, lembrete_contagem").neq("tipo", "private"),
    supabase.from("v_estoque_local").select("id, nome, marca, unidade, embalagem_qtd, embalagem_nome, estoque_minimo, contar_semanal, local_id, local_nome, saldo, valor_estoque, proximo_vencimento, qtd_vencida, qtd_vencendo_7d, abaixo_minimo").eq("ativo", true).order("nome"),
    carregarLocais(supabase),
    supabase.from("notas_pendentes").select("id", { count: "exact", head: true }).is("processada_em", null),
    supabase.from("vendas_gc_dias").select("dia, pedidos, faturamento, resultado").eq("dia", ontem).maybeSingle(),
  ]);
  // Pessoas liberadas (chat privado) + grupos da equipe que pediram avisos.
  const destinatarios: Destinatario[] = [
    ...((dest ?? []) as Destinatario[]),
    ...((grupos ?? []) as { chat_id: number; titulo: string; local_padrao: string | null; avisos: boolean; lembrete_contagem: boolean }[])
      .map((g) => ({ chat_id: g.chat_id, nome_telegram: g.titulo || "grupo", perfil_id: null, local_padrao: g.local_padrao, avisos: g.avisos, lembrete_contagem: g.lembrete_contagem, grupo: true })),
  ];
  const todas = (linhas ?? []) as Linha[];
  const casa = (locais.find((l) => l.padrao) ?? locais[0])?.id;
  let avisosEnviados = 0, lembretesEnviados = 0, semanaisEnviados = 0, semAvisos = false;
  const falhas: FalhaEnvio[] = [];
  /** Envia sem derrubar a rotina: o Telegram recusa quando a pessoa nunca abriu o bot no privado. */
  const enviar = async (d: Destinatario, texto: string) => {
    try {
      await enviarMensagem(d.chat_id, texto);
      return true;
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      if (!falhas.some((f) => f.chat_id === d.chat_id)) falhas.push({ chat_id: d.chat_id, nome: d.nome_telegram || String(d.chat_id), erro });
      console.error(`Telegram: não enviou para ${d.chat_id}: ${erro}`);
      return false;
    }
  };

  // ---- Resumo da semana (domingo) ----
  if (!opts.soAvisos && !opts.soLembrete && (opts.forcarSemanal || ehDomingo())) {
    const texto = await resumoSemanal(supabase, locais);
    for (const d of destinatarios.filter((d) => d.avisos)) {
      if (await enviar(d, texto)) semanaisEnviados++;
    }
  }

  // ---- Avisos ----
  if (!opts.soLembrete && !opts.soSemanal) {
    const vencidos = todas.filter((l) => Number(l.qtd_vencida) > 0);
    const vencendo = todas.filter((l) => Number(l.qtd_vencida) === 0 && Number(l.qtd_vencendo_7d) > 0);
    // mínimo é por insumo (somando unidades): compara o total com o mínimo
    const porInsumo = new Map<string, Linha[]>();
    for (const l of todas) porInsumo.set(l.id, [...(porInsumo.get(l.id) ?? []), l]);
    const abaixo = [...porInsumo.values()].filter((ls) => Number(ls[0].estoque_minimo) > 0 && ls.reduce((s, l) => s + Number(l.saldo), 0) < Number(ls[0].estoque_minimo));
    const blocos: string[] = [];
    if (vencidos.length) blocos.push(`⛔ <b>Vencidos</b>\n${vencidos.map((l) => `• ${esc(l.nome)} em ${esc(l.local_nome)}: ${emb(Number(l.qtd_vencida), l)}`).join("\n")}`);
    if (vencendo.length) blocos.push(`⏳ <b>Vencem em 7 dias</b>\n${vencendo.map((l) => `• ${esc(l.nome)} em ${esc(l.local_nome)}: ${emb(Number(l.qtd_vencendo_7d), l)}${l.proximo_vencimento ? `, dia ${dataBR(l.proximo_vencimento)}` : ""}`).join("\n")}`);
    if (abaixo.length) blocos.push(`📉 <b>Abaixo do mínimo</b>\n${abaixo.map((ls) => `• ${esc(ls[0].nome)}: ${emb(ls.reduce((s, l) => s + Number(l.saldo), 0), ls[0])} (mínimo ${qtd(Number(ls[0].estoque_minimo), ls[0].unidade)})`).join("\n")}`);
    if ((notas ?? 0) > 0) blocos.push(`🧾 <b>${notas} nota${notas === 1 ? "" : "s"}</b> na Caixa de notas esperando lançamento.`);
    const gc = vendasOntem as { dia: string; pedidos: number; faturamento: number; resultado: ResultadoGc } | null;
    if (gc) blocos.push(blocoVendas(gc));
    if (!blocos.length) semAvisos = true;
    if (blocos.length || opts.forcarAvisos) {
      const texto = blocos.length
        ? `${cabecalho("📣", "Resumo do estoque", hojeBR())}Bom dia! Isto pede atenção hoje:\n\n${blocos.join("\n\n")}`
        : `${cabecalho("✅", "Tudo em ordem", hojeBR())}Nada vencido, nada vencendo nos próximos 7 dias e nada abaixo do mínimo. 👍`;
      for (const d of destinatarios.filter((d) => d.avisos)) {
        if (await enviar(d, texto)) avisosEnviados++;
      }
    }
  }

  // ---- Lembrete de contagem (segunda-feira) ----
  if (!opts.soAvisos && !opts.soSemanal && (opts.forcarLembrete || ehSegunda())) {
    for (const d of destinatarios.filter((d) => d.lembrete_contagem)) {
      const local = d.local_padrao ?? casa;
      const nomeLocal = locais.find((l) => l.id === local)?.nome ?? "";
      const doLocal = todas.filter((l) => l.local_id === local);
      let itens = doLocal.filter((l) => l.contar_semanal);
      if (!itens.length) itens = [...doLocal].filter((l) => Number(l.saldo) > 0).sort((a, b) => Number(b.valor_estoque) - Number(a.valor_estoque)).slice(0, 8);
      if (!itens.length) continue;
      const lista = itens.map((l) => `• ${esc(l.nome)}${l.marca ? ` ${esc(l.marca)}` : ""}${l.embalagem_qtd && l.embalagem_nome ? ` (${esc(l.embalagem_nome)}s)` : ` (${l.unidade})`}`).join("\n");
      if (await enviar(d, `${cabecalho("📋", "Hora da contagem", nomeLocal)}Bom dia! Hoje é dia de contar os itens mais importantes de <b>${esc(nomeLocal)}</b>:\n\n${lista}\n\nÉ só me responder, por exemplo: "Contei: Nescau 12 latas, café 3 kg". Pode ser por áudio.`)) lembretesEnviados++;
    }
  }
  return {
    avisosEnviados, lembretesEnviados, semanaisEnviados, semAvisos, falhas,
    destinatarios: destinatarios.length,
    comAvisos: destinatarios.some((d) => d.avisos),
    comLembrete: destinatarios.some((d) => d.lembrete_contagem),
  };
}

interface ResultadoGc { itens?: number; porcoes?: number; faltas?: { insumo: string; unidade: string; quantidade: number; faltou: number }[]; sem_mapa?: { descricao: string; quantidade: number }[]; erros?: { descricao: string; erro: string }[] }

/** Vendas de ontem no GrandChef e o que elas baixaram do estoque do Café Córrego. */
function blocoVendas(gc: { dia: string; pedidos: number; faturamento: number; resultado: ResultadoGc }) {
  const r = gc.resultado ?? {};
  const linhas = [`🧾 <b>Vendas de ontem no Córrego</b> (${dataBR(gc.dia)}, ${gc.pedidos} pedidos)`,
    `• ${r.itens ?? 0} produtos vendidos baixaram do estoque do Córrego automaticamente.`];
  if (r.faltas?.length) linhas.push(`• Sem saldo lá para: ${r.faltas.map((f) => `${esc(f.insumo)} (faltou ${qtd(Number(f.faltou), f.unidade)})`).join(", ")}. Confira se foi enviado da Casa ou se a ficha está certa.`);
  if (r.sem_mapa?.length) linhas.push(`• Sem de/para no sistema: ${r.sem_mapa.map((x) => esc(x.descricao)).join(", ")}. Ajuste em Estoque › Vendas GrandChef.`);
  if (r.erros?.length) linhas.push(`• Deram erro: ${r.erros.map((x) => `${esc(x.descricao)} (${esc(x.erro)})`).join(", ")}.`);
  return linhas.join("\n");
}

/** A semana do estoque em números: compras, desperdício, produção, envios para as lojas, diferenças de contagem, itens que mais saíram. */
async function resumoSemanal(supabase: ReturnType<typeof criarClienteAdmin>, locais: { id: string; nome: string; padrao?: boolean }[]) {
  const desde = new Date(Date.now() - 7 * 86400e3).toISOString();
  const periodo = `${dataBR(desde).slice(0, 5)} a ${dataBR(new Date().toISOString()).slice(0, 5)}`;
  const { data } = await supabase.from("movimentos").select("tipo, motivo, quantidade, custo_unitario, local_id, local_contraparte, insumo_id, lote_id, insumos(nome, unidade)").gte("criado_em", desde);
  type M = { tipo: string; motivo: string; quantidade: number; custo_unitario: number; local_id: string; local_contraparte: string | null; insumo_id: string; lote_id: string | null; sem_lote?: boolean; insumos: { nome: string; unidade: string } | null };
  const m = ((data ?? []) as unknown as M[]).map((x) => ({ ...x, sem_lote: x.tipo === "saida" && !x.lote_id }));
  const casaId = (locais.find((l) => l.padrao) ?? locais[0])?.id;
  const envio = (x: M) => (x.motivo === "envio" || x.motivo === "transferencia_saida") && x.local_contraparte !== casaId;
  const valor = (f: (x: M) => boolean) => m.filter(f).reduce((s, x) => s + Number(x.quantidade) * Number(x.custo_unitario), 0);
  const conta = (f: (x: M) => boolean) => m.filter(f).length;
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const porLocal = (f: (x: M) => boolean) => locais.map((l) => ({ l, v: valor((x) => f(x) && x.local_id === l.id) })).filter((x) => x.v > 0).map((x) => `${esc(x.l.nome)} ${brl(x.v)}`).join(", ");

  const saidas = new Map<string, { nome: string; unidade: string; q: number; v: number }>();
  for (const x of m) {
    if (x.tipo !== "saida" || ["transferencia_saida", "ajuste_saida", "envio", "venda"].includes(x.motivo)) continue;
    const s = saidas.get(x.insumo_id) ?? { nome: x.insumos?.nome ?? "?", unidade: x.insumos?.unidade ?? "", q: 0, v: 0 };
    s.q += Number(x.quantidade); s.v += Number(x.quantidade) * Number(x.custo_unitario);
    saidas.set(x.insumo_id, s);
  }
  const top = [...saidas.values()].sort((a, b) => b.v - a.v).slice(0, 5);
  const sobras = conta((x) => x.motivo === "ajuste_entrada"); const faltas = conta((x) => x.motivo === "ajuste_saida");
  const blocos = [
    cabecalho("📅", "A semana do estoque", periodo).trimEnd(),
    `🛒 Compras: ${brl(valor((x) => x.motivo === "compra"))} em ${conta((x) => x.motivo === "compra")} lançamentos${porLocal((x) => x.motivo === "compra") ? ` (${porLocal((x) => x.motivo === "compra")})` : ""}`,
    `👩‍🍳 Produção: ${brl(valor((x) => x.tipo === "entrada" && x.motivo === "producao"))} em itens prontos; ingredientes retirados ${brl(valor((x) => x.tipo === "saida" && x.motivo === "producao"))}`,
    `🗑 Desperdício: ${brl(valor((x) => x.motivo === "desperdicio"))}${valor((x) => x.motivo === "consumo_equipe") > 0 ? ` · equipe ${brl(valor((x) => x.motivo === "consumo_equipe"))}` : ""}`,
    `🚚 Envios para as lojas: ${brl(valor(envio))} em ${conta(envio)} itens${locais.filter((l) => valor((x) => envio(x) && x.local_contraparte === l.id) > 0).length ? ` (${locais.filter((l) => valor((x) => envio(x) && x.local_contraparte === l.id) > 0).map((l) => `${esc(l.nome.replace("Café ", ""))} ${brl(valor((x) => envio(x) && x.local_contraparte === l.id))}`).join(", ")})` : ""}`,
    `🧾 Vendas (GrandChef → Córrego): ${brl(valor((x) => x.motivo === "venda"))} em custo, ${conta((x) => x.motivo === "venda")} baixas${conta((x) => x.motivo === "venda" && !!x.sem_lote) ? ` · ${conta((x) => x.motivo === "venda" && !!x.sem_lote)} sem saldo` : ""}`,
    `📋 Contagens: ${sobras + faltas} ajustes (${faltas} faltas = ${brl(valor((x) => x.motivo === "ajuste_saida"))}, ${sobras} sobras = ${brl(valor((x) => x.motivo === "ajuste_entrada"))})`,
    top.length ? `🔥 Mais consumidos:\n${top.map((t) => `• ${esc(t.nome)}: ${qtd(Math.round(t.q * 100) / 100, t.unidade)} (${brl(t.v)})`).join("\n")}` : "",
  ].filter(Boolean);
  return blocos.join("\n");
}
