"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { SeletorInsumo } from "@/components/seletor-insumo";
import { brl, faixaCmv, numeroBR, qtd, unidadesCompativeis, type FichaItem, type GrupoOpcoes, type ItemEstoque, type Opcao, type Produto, type Unidade } from "@/lib/tipos";
import { useEstoque } from "../../estoque/use-estoque";

export function EditorFicha({ produtoId }: { produtoId: string }) {
  const { supabase, itens: insumos, codigos, gestor, carregando } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [produto, setProduto] = useState<Produto | null>(null);
  const [rendimento, setRendimento] = useState("1");
  const [custoExtra, setCustoExtra] = useState("0");
  const [preparos, setPreparos] = useState<{ id: string; nome: string; custo_porcao: number }[]>([]);
  const [temFicha, setTemFicha] = useState(false);
  const [linhas, setLinhas] = useState<FichaItem[]>([]);
  const [grupos, setGrupos] = useState<GrupoOpcoes[]>([]);
  const [opcoes, setOpcoes] = useState<Opcao[]>([]);
  const [pronto, setPronto] = useState(false);

  const carregar = useCallback(async () => {
    const [p, f, li, g, pr] = await Promise.all([
      supabase.from("produtos").select("*").eq("id", produtoId).maybeSingle(),
      supabase.from("fichas").select("*").eq("produto_id", produtoId).maybeSingle(),
      supabase.from("v_ficha_itens").select("*").eq("produto_id", produtoId).order("ordem").order("insumo_nome"),
      supabase.from("grupos_opcoes").select("*").eq("produto_id", produtoId).order("ordem"),
      supabase.from("v_fichas_custo").select("produto_id, nome, custo_porcao, tem_ficha").eq("ativo", true).neq("produto_id", produtoId).order("nome"),
    ]);
    setPreparos(((pr.data ?? []) as { produto_id: string; nome: string; custo_porcao: number; tem_ficha: boolean }[]).filter((x) => x.tem_ficha).map((x) => ({ id: x.produto_id, nome: x.nome, custo_porcao: Number(x.custo_porcao) })));
    const prod = p.data as Produto | null;
    setProduto(prod ? { ...prod, preco: Number(prod.preco) } : null);
    setTemFicha(!!f.data);
    if (f.data) {
      const fd = f.data as { rendimento: number; custo_extra: number };
      setRendimento(String(Number(fd.rendimento)).replace(".", ","));
      setCustoExtra(Number(fd.custo_extra ?? 0).toFixed(2).replace(".", ","));
    }
    setLinhas(((li.data ?? []) as FichaItem[]).map((x) => ({ ...x, quantidade: Number(x.quantidade), quantidade_base: Number(x.quantidade_base), custo_medio: Number(x.custo_medio), custo: Number(x.custo) })));
    const gs = (g.data ?? []) as GrupoOpcoes[];
    setGrupos(gs);
    if (gs.length) {
      const o = await supabase.from("opcoes").select("*").in("grupo_id", gs.map((x) => x.id)).order("ordem");
      setOpcoes(((o.data ?? []) as Opcao[]).map((x) => ({ ...x, preco_extra: Number(x.preco_extra) })));
    } else setOpcoes([]);
    setPronto(true);
  }, [supabase, produtoId]);

  useEffect(() => {
    let vivo = true;
    (async () => { if (vivo) await carregar(); })();
    return () => { vivo = false; };
  }, [carregar]);

  const base = linhas.filter((l) => l.opcao_id === null);
  const rend = Math.max(numeroBR(rendimento) || 1, 0.001);
  const custoReceita = base.reduce((s, l) => s + l.custo, 0);
  const custoPorcao = custoReceita / rend;
  const extra = Math.max(numeroBR(custoExtra) || 0, 0);
  const custoCheio = custoPorcao + extra / rend;
  const preco = produto?.preco ?? 0;
  const cmv = preco > 0 ? (100 * custoPorcao) / preco : null;
  const faixa = faixaCmv(cmv);

  async function garantirFicha() {
    if (temFicha) return true;
    const { error } = await supabase.from("fichas").insert({ produto_id: produtoId, rendimento: rend });
    if (error) { avisar(error.message, true); return false; }
    setTemFicha(true);
    return true;
  }

  async function adicionar(opcaoId: string | null, insumo: ItemEstoque, quantidade: number, unidade: Unidade) {
    if (!(await garantirFicha())) return;
    const { error } = await supabase.from("ficha_itens").insert({ produto_id: produtoId, opcao_id: opcaoId, insumo_id: insumo.id, quantidade, unidade, quantidade_base: 0, ordem: linhas.length + 1 });
    if (error) return avisar(error.message, true);
    carregar();
  }
  async function adicionarPreparo(opcaoId: string | null, subId: string, quantidade: number) {
    if (!(await garantirFicha())) return;
    const { error } = await supabase.from("ficha_itens").insert({ produto_id: produtoId, opcao_id: opcaoId, sub_produto_id: subId, quantidade, unidade: "un", quantidade_base: quantidade, ordem: linhas.length + 1 });
    if (error) return avisar(error.message, true);
    carregar();
  }
  async function salvarCustoExtra() {
    const v = numeroBR(custoExtra);
    if (isNaN(v) || v < 0) return avisar("Valor inválido.", true);
    if (!(await garantirFicha())) return;
    const { error } = await supabase.from("fichas").update({ custo_extra: v }).eq("produto_id", produtoId);
    if (error) avisar(error.message, true);
  }
  async function atualizar(id: string, campos: { quantidade?: number; unidade?: Unidade }) {
    const { error } = await supabase.from("ficha_itens").update(campos).eq("id", id);
    if (error) avisar(error.message, true); else carregar();
  }
  async function remover(id: string) {
    const { error } = await supabase.from("ficha_itens").delete().eq("id", id);
    if (error) avisar(error.message, true); else carregar();
  }
  async function salvarRendimento() {
    const r = numeroBR(rendimento);
    if (isNaN(r) || r <= 0) return avisar("Rendimento deve ser maior que zero.", true);
    if (!(await garantirFicha())) return;
    const { error } = await supabase.from("fichas").update({ rendimento: r }).eq("produto_id", produtoId);
    if (error) avisar(error.message, true);
  }

  if (carregando || !pronto) return <p className="text-muted">Carregando…</p>;
  if (!produto) return <p className="text-muted">Produto não encontrado. <Link href="/fichas" className="text-primary underline">Voltar</Link></p>;

  return (
    <div className="max-w-3xl pb-24">
      {Aviso}
      <header className="mb-3 flex items-center gap-2">
        <Link href="/fichas" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold">{produto.nome}</h1>
          <p className="text-xs text-muted">Preço de venda {brl(preco)} · <Link href="/cardapio" className="underline">editar no cardápio</Link></p>
        </div>
      </header>

      {!gestor && <p className="mb-3 rounded-lg bg-border/50 px-3 py-2 text-xs text-muted">Só administradores e gerentes alteram fichas técnicas.</p>}

      {/* resumo de custo */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile rotulo="Insumos por porção" valor={brl(custoPorcao)} sub={extra > 0 ? `cheio ${brl(custoCheio)}` : undefined} />
        <Tile rotulo="Margem" valor={preco > 0 ? brl(preco - custoPorcao) : "—"} alerta={preco > 0 && preco - custoPorcao < 0} sub={preco > 0 ? `vende a ${brl(preco)}` : "sem preço de venda"} />
        <Tile rotulo="CMV" valor={cmv == null ? "—" : `${cmv.toFixed(0)}%`} alerta={faixa === "alto"} atencao={faixa === "atencao"} sub="meta: 25% a 35%" />
        <label className="rounded-xl border border-border bg-card p-3">
          <span className="text-xs text-muted">Rende (porções)</span>
          <input className="campo mt-1 !min-h-8 !py-1 text-base font-semibold" inputMode="decimal" value={rendimento} onChange={(e) => setRendimento(e.target.value)} onBlur={salvarRendimento} disabled={!gestor} />
        </label>
        <label className="rounded-xl border border-border bg-card p-3 sm:col-span-2">
          <span className="text-xs text-muted">Outros custos da receita (gás, energia, mão de obra, embalagem) em R$</span>
          <input className="campo mt-1 !min-h-8 !py-1 text-base" inputMode="decimal" value={custoExtra} onChange={(e) => setCustoExtra(e.target.value)} onBlur={salvarCustoExtra} disabled={!gestor} />
          <span className="block text-[11px] text-muted">Não entra no CMV; aparece como &ldquo;custo cheio&rdquo;.</span>
        </label>
      </div>

      <Secao titulo="Receita base" sub={`O que vai em 1 preparo (rende ${qtd(rend)} ${rend === 1 ? "porção" : "porções"}).`}>
        <ListaItens linhas={base} gestor={gestor} aoAtualizar={atualizar} aoRemover={remover} />
        {gestor && <NovaLinha insumos={insumos} codigos={codigos} preparos={preparos} aoAdicionar={(i, q, u) => adicionar(null, i, q, u)} aoAdicionarPreparo={(id, q) => adicionarPreparo(null, id, q)} />}
      </Secao>

      {grupos.map((g) => (
        <Secao key={g.id} titulo={g.nome} sub={g.tipo === "unica" ? "O que é somado à receita base quando essa opção é escolhida." : "O que cada adicional soma à receita base."}>
          {opcoes.filter((o) => o.grupo_id === g.id).map((o) => {
            const its = linhas.filter((l) => l.opcao_id === o.id);
            const extra = its.reduce((s, l) => s + l.custo, 0);
            return (
              <div key={o.id} className="mb-3 rounded-xl border border-border p-3">
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium">{o.nome}{o.preco_extra ? <span className="text-muted"> · cobra +{brl(o.preco_extra)}</span> : ""}</span>
                  <span className={`tabular-nums ${extra > o.preco_extra && o.preco_extra > 0 ? "text-danger" : "text-muted"}`}>custa +{brl(extra)}</span>
                </div>
                <ListaItens linhas={its} gestor={gestor} aoAtualizar={atualizar} aoRemover={remover} compacta />
                {gestor && <NovaLinha insumos={insumos} codigos={codigos} preparos={preparos} aoAdicionar={(i, q, u) => adicionar(o.id, i, q, u)} aoAdicionarPreparo={(id, q) => adicionarPreparo(o.id, id, q)} compacta />}
              </div>
            );
          })}
        </Secao>
      ))}
    </div>
  );
}

function Secao({ titulo, sub, children }: { titulo: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{titulo}</h2>
      {sub && <p className="mb-2 text-xs text-muted">{sub}</p>}
      {children}
    </section>
  );
}

function Tile({ rotulo, valor, sub, alerta, atencao }: { rotulo: string; valor: string; sub?: string; alerta?: boolean; atencao?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? "border-danger/40 bg-danger/5" : atencao ? "border-accent bg-accent/20" : "border-border bg-card"}`}>
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-semibold tabular-nums ${alerta ? "text-danger" : ""}`}>{valor}</p>
      {sub && <p className="text-[11px] text-muted">{sub}</p>}
    </div>
  );
}

function ListaItens({ linhas, gestor, aoAtualizar, aoRemover, compacta }: { linhas: FichaItem[]; gestor: boolean; aoAtualizar: (id: string, c: { quantidade?: number; unidade?: Unidade }) => void; aoRemover: (id: string) => void; compacta?: boolean }) {
  if (linhas.length === 0) return <p className={`text-sm text-muted ${compacta ? "" : "rounded-xl border border-dashed border-border p-3"}`}>{compacta ? "Nada somado." : "Ainda sem insumos. Adicione abaixo."}</p>;
  return (
    <ul className={`divide-y divide-border ${compacta ? "" : "rounded-xl border border-border bg-card"}`}>
      {linhas.map((l) => <LinhaItem key={l.id} l={l} gestor={gestor} aoAtualizar={aoAtualizar} aoRemover={aoRemover} />)}
    </ul>
  );
}

function LinhaItem({ l, gestor, aoAtualizar, aoRemover }: { l: FichaItem; gestor: boolean; aoAtualizar: (id: string, c: { quantidade?: number; unidade?: Unidade }) => void; aoRemover: (id: string) => void }) {
  const [q, setQ] = useState(String(l.quantidade).replace(".", ","));
  const unidades = unidadesCompativeis(l.insumo_unidade);
  return (
    <li className="flex items-center gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{l.insumo_nome}</p>
        <p className="text-xs text-muted">{l.eh_preparo ? <span className="etiqueta bg-accent/30 text-foreground">preparo da casa</span> : null} {l.custo_medio > 0 ? `${brl(l.custo_medio)}/${l.eh_preparo ? "porção" : l.insumo_unidade}` : <span className="text-danger">sem preço no estoque</span>}</p>
      </div>
      <input className="campo !w-20 !min-h-9 text-right" inputMode="decimal" value={q} disabled={!gestor} onChange={(e) => setQ(e.target.value)} onBlur={() => { const n = numeroBR(q); if (!isNaN(n) && n > 0 && n !== l.quantidade) aoAtualizar(l.id, { quantidade: n }); }} />
      {unidades.length > 1 ? (
        <select className="campo !w-16 !min-h-9 !px-1" value={l.unidade} disabled={!gestor} onChange={(e) => aoAtualizar(l.id, { unidade: e.target.value as Unidade })}>
          {unidades.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      ) : <span className="w-16 text-center text-sm text-muted">{l.unidade}</span>}
      <span className="w-20 text-right text-sm tabular-nums">{brl(l.custo)}</span>
      {gestor && <button className="rounded-md p-1 text-muted hover:text-danger" onClick={() => aoRemover(l.id)} aria-label="Remover"><Icone nome="fechar" className="h-4 w-4" /></button>}
    </li>
  );
}

function NovaLinha({ insumos, codigos, preparos, aoAdicionar, aoAdicionarPreparo, compacta }: { insumos: ItemEstoque[]; codigos: ReturnType<typeof useEstoque>["codigos"]; preparos: { id: string; nome: string; custo_porcao: number }[]; aoAdicionar: (i: ItemEstoque, q: number, u: Unidade) => void; aoAdicionarPreparo: (id: string, q: number) => void; compacta?: boolean }) {
  const [insumo, setInsumo] = useState<ItemEstoque | null>(null);
  const [modo, setModo] = useState<"insumo" | "preparo">("insumo");
  const [prepId, setPrepId] = useState("");
  const [prepQ, setPrepQ] = useState("1");
  const [q, setQ] = useState("");
  const [u, setU] = useState<Unidade>("g");
  const unidades = useMemo(() => (insumo ? unidadesCompativeis(insumo.unidade) : []), [insumo]);

  function confirmar() {
    const n = numeroBR(q);
    if (!insumo || isNaN(n) || n <= 0) return;
    aoAdicionar(insumo, n, u);
    setInsumo(null); setQ("");
  }

  if (modo === "preparo") {
    return (
      <div className={`mt-2 ${compacta ? "" : "rounded-xl border border-dashed border-border p-3"}`}>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const n = numeroBR(prepQ); if (prepId && n > 0) { aoAdicionarPreparo(prepId, n); setPrepId(""); setPrepQ("1"); setModo("insumo"); } }}>
          <select className="campo min-w-0 flex-1" value={prepId} onChange={(e) => setPrepId(e.target.value)}>
            <option value="">Escolha o preparo da casa…</option>
            {preparos.map((p) => <option key={p.id} value={p.id}>{p.nome} · {brl(p.custo_porcao)}/porção</option>)}
          </select>
          <input className="campo !w-24 !min-h-9 text-right" inputMode="decimal" value={prepQ} onChange={(e) => setPrepQ(e.target.value)} />
          <span className="text-sm text-muted">porções</span>
          <button className="botao-primario !min-h-9" disabled={!prepId || !(numeroBR(prepQ) > 0)}>Adicionar</button>
          <button type="button" className="botao-secundario !min-h-9" onClick={() => setModo("insumo")}>Cancelar</button>
        </form>
      </div>
    );
  }

  return (
    <div className={`mt-2 ${compacta ? "" : "rounded-xl border border-dashed border-border p-3"}`}>
      {!insumo ? (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1"><SeletorInsumo itens={insumos} codigos={codigos} valor={null} aoEscolher={(i) => { setInsumo(i); if (i) setU(unidadesCompativeis(i.unidade)[0]); }} /></div>
          {preparos.length > 0 && <button type="button" className="botao-secundario shrink-0 whitespace-nowrap text-xs" onClick={() => setModo("preparo")}>+ preparo da casa</button>}
        </div>
      ) : (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); confirmar(); }}>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{insumo.nome}</span>
          <input className="campo !w-24 !min-h-9 text-right" inputMode="decimal" placeholder="qtd" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="campo !w-16 !min-h-9 !px-1" value={u} onChange={(e) => setU(e.target.value as Unidade)}>
            {unidades.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <button className="botao-primario !min-h-9" disabled={!(numeroBR(q) > 0)}>Adicionar</button>
          <button type="button" className="botao-secundario !min-h-9" onClick={() => setInsumo(null)}>Cancelar</button>
        </form>
      )}
    </div>
  );
}
