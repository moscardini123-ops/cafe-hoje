"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icone } from "@/components/icone";
import { brl, dataBR, diasAte, emEmbalagens, qtd, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "./use-estoque";

type Filtro = "todos" | "alertas" | "semanal";

export function Estoque() {
  const { itens, carregando, erro, gestor, localNome, consolidado, resumoUnidades, setLocalId } = useEstoque();
  const [busca, setBusca] = useState("");
  const params = useSearchParams();
  const [filtro, setFiltro] = useState<Filtro>((params.get("filtro") as Filtro) || "todos");
  const [ordem, setOrdem] = useState<"lugar" | "nome" | "saldo" | "valor" | "vencimento">("nome");

  const ativos = useMemo(() => itens.filter((i) => i.ativo), [itens]);
  const alertas = useMemo(() => ativos.filter((i) => i.abaixo_minimo || i.qtd_vencida > 0 || i.qtd_vencendo_7d > 0), [ativos]);
  const valorTotal = ativos.reduce((s, i) => s + i.valor_estoque, 0);
  const desperdicioSemana = ativos.reduce((s, i) => s + i.desperdicio_7d * i.custo_medio, 0);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return ativos.filter(
      (i) =>
        (filtro === "todos" || (filtro === "alertas" && alertas.includes(i)) || (filtro === "semanal" && i.contar_semanal)) &&
        (!t || i.nome.toLowerCase().includes(t) || i.categoria.toLowerCase().includes(t)),
    );
  }, [ativos, alertas, busca, filtro]);

  const ordenada = useMemo(() => {
    const l = [...lista];
    if (ordem === "nome") l.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    if (ordem === "saldo") l.sort((a, b) => b.saldo - a.saldo);
    if (ordem === "valor") l.sort((a, b) => b.valor_estoque - a.valor_estoque);
    if (ordem === "vencimento") l.sort((a, b) => (a.proximo_vencimento ?? "9999").localeCompare(b.proximo_vencimento ?? "9999"));
    return l;
  }, [lista, ordem]);

  const porCategoria = useMemo(() => {
    if (ordem !== "lugar") return [["", ordenada]] as [string, ItemEstoque[]][];
    const m = new Map<string, ItemEstoque[]>();
    for (const i of ordenada) m.set(i.categoria, [...(m.get(i.categoria) ?? []), i]);
    return [...m.entries()];
  }, [ordenada, ordem]);

  if (carregando) return <p className="text-muted">Carregando estoque…</p>;

  return (
    <div className="max-w-5xl">
      <header className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <h1 className="text-xl font-semibold sm:mr-auto">Estoque{localNome ? <span className="text-base font-normal text-muted"> · {localNome}</span> : ""}</h1>
        {!consolidado && (
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Link href="/estoque/entrada" className="botao-primario"><Icone nome="entrada" className="h-4 w-4" />Entrada</Link>
            <Link href="/estoque/saida" className="botao-secundario"><Icone nome="saida" className="h-4 w-4" />Saída</Link>
            <Link href="/estoque/enviar" className="botao-secundario"><Icone nome="transferir" className="h-4 w-4" />Enviar para loja</Link>
            <Link href="/estoque/contagem" className="botao-secundario"><Icone nome="contagem" className="h-4 w-4" />Contagem</Link>
            <Link href="/estoque/vendas" className="botao-secundario"><Icone nome="vendas" className="h-4 w-4" />Vendas GrandChef</Link>
          </div>
        )}
      </header>

      {consolidado && (
        <div className="mb-4 grid gap-2 sm:grid-cols-3">
          {resumoUnidades.map((u) => (
            <button key={u.id} className="rounded-xl border border-border bg-card p-3 text-left hover:border-primary" onClick={() => setLocalId(u.id)} title="Abrir esta unidade">
              <p className="flex items-center justify-between text-sm font-semibold">{u.nome} <Icone nome="seguir" className="h-4 w-4 text-muted" /></p>
              <p className="mt-1 text-lg font-semibold tabular-nums">{brl(u.valor)}</p>
              <p className="text-xs text-muted">{u.itens} itens{u.abaixo ? <span className="text-danger"> · {u.abaixo} abaixo do mínimo</span> : ""}{u.vencendo ? <span className="text-danger"> · {u.vencendo} vencendo</span> : ""}</p>
            </button>
          ))}
        </div>
      )}

      {erro && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</p>}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Indicador rotulo={consolidado ? "Valor total (todas)" : "Valor em estoque"} valor={brl(valorTotal)} />
        <Indicador rotulo="Abaixo do mínimo" valor={String(ativos.filter((i) => i.abaixo_minimo).length)} alerta={ativos.some((i) => i.abaixo_minimo)} />
        <Indicador rotulo="Vencendo em 7 dias" valor={String(ativos.filter((i) => i.qtd_vencendo_7d > 0 || i.qtd_vencida > 0).length)} alerta={ativos.some((i) => i.qtd_vencendo_7d > 0 || i.qtd_vencida > 0)} />
        <Indicador rotulo="Desperdício (7 dias)" valor={brl(desperdicioSemana)} alerta={desperdicioSemana > 0} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[180px] sm:max-w-xs">
          <Icone nome="busca" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input className="campo !pl-9" placeholder="Buscar insumo…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <div className="flex rounded-xl border border-border bg-card p-0.5 text-sm">
          {([["todos", "Todos"], ["alertas", `Alertas${alertas.length ? ` · ${alertas.length}` : ""}`], ["semanal", "Semanal"]] as [Filtro, string][]).map(([f, r]) => (
            <button key={f} className={`min-h-9 rounded-lg px-3 ${filtro === f ? "bg-primary text-primary-foreground" : ""} ${f === "alertas" && alertas.length && filtro !== f ? "text-danger" : ""}`} onClick={() => setFiltro(f)}>{r}</button>
          ))}
        </div>
        <select className="campo !w-auto !min-h-9 !py-1 text-sm" value={ordem} onChange={(e) => setOrdem(e.target.value as typeof ordem)} aria-label="Ordem">
          <option value="nome">Nome (A–Z)</option>
          <option value="lugar">Agrupado por lugar</option>
          <option value="saldo">Quantidade (maior)</option>
          <option value="valor">Valor em estoque (maior)</option>
          <option value="vencimento">Vence primeiro</option>
        </select>
      </div>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1 text-sm [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Atalho href="/estoque/notas" icone="camera" rotulo="Caixa de notas" />
        <Atalho href="/estoque/movimentos" icone="historico" rotulo="Histórico" />
        <Atalho href="/estoque/inventario" icone="inventario" rotulo="Inventário inicial" />
        {gestor && <Atalho href="/estoque/lista" icone="fichas" rotulo="Lançar por lista" />}
        {gestor && <Atalho href="/estoque/precos" icone="vendas" rotulo="Preços de compra" />}
        {gestor && <Atalho href="/estoque/insumos" icone="cadastro" rotulo="Cadastro de insumos" />}
        <Atalho href="/como-funciona" icone="ajuda" rotulo="Como funciona" />
      </div>

      {ativos.length === 0 && <p className="text-muted">Nenhum insumo cadastrado. {gestor && <Link href="/estoque/insumos" className="text-primary underline">Cadastre o primeiro</Link>}.</p>}
      {lista.length === 0 && ativos.length > 0 && <p className="text-muted">Nada encontrado com esse filtro.</p>}

      {porCategoria.map(([cat, its]) => (
        <section key={cat || "lista"} className="mb-5">
          {cat && <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{cat}</h2>}
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {its.map((i) => <LinhaInsumo key={i.id} item={i} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Atalho({ href, icone, rotulo }: { href: string; icone: string; rotulo: string }) {
  return (
    <Link href={href} className="flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:border-primary">
      <Icone nome={icone} className="h-4 w-4 text-muted" />{rotulo}
    </Link>
  );
}

function Indicador({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? "border-danger/40 bg-danger/5" : "border-border bg-card"}`}>
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-semibold tabular-nums ${alerta ? "text-danger" : ""}`}>{valor}</p>
    </div>
  );
}

function LinhaInsumo({ item: i }: { item: ItemEstoque }) {
  const dias = diasAte(i.proximo_vencimento);
  return (
    <li>
      <Link href={`/estoque/${i.id}`} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-background">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{i.nome}{i.marca ? <span className="font-normal text-muted"> · {i.marca}</span> : ""}</p>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {i.abaixo_minimo && <span className="etiqueta bg-danger/10 text-danger">abaixo do mínimo ({qtd(i.estoque_minimo, i.unidade)})</span>}
            {i.qtd_vencida > 0 && <span className="etiqueta bg-danger/10 text-danger">vencido: {qtd(i.qtd_vencida, i.unidade)}</span>}
            {i.qtd_vencida === 0 && i.qtd_vencendo_7d > 0 && dias !== null && (
              <span className="etiqueta bg-accent/30">vence em {dias} dia{dias === 1 ? "" : "s"} ({dataBR(i.proximo_vencimento)})</span>
            )}
            {i.dias_cobertura !== null && i.dias_cobertura <= 7 && !i.abaixo_minimo && <span className="etiqueta bg-accent/30">dura ~{i.dias_cobertura} dias</span>}
          </div>
        </div>
        <div className="text-right">
          <p className={`font-semibold tabular-nums ${i.abaixo_minimo ? "text-danger" : ""}`}>{emEmbalagens(i.saldo, i) ?? qtd(i.saldo, i.unidade)}</p>
          <p className="text-xs text-muted tabular-nums">{emEmbalagens(i.saldo, i) ? `${qtd(i.saldo, i.unidade)} · ` : ""}{i.custo_medio > 0 ? `${brl(i.valor_estoque)}` : <span className="text-danger">sem preço</span>}</p>
          {i.porUnidade && i.porUnidade.filter((u) => u.saldo > 0).length > 0 && (
            <p className="text-[11px] text-muted">{i.porUnidade.filter((u) => u.saldo > 0).map((u) => `${u.nome.replace(" (depósito e produção)", "").replace("Café ", "")}: ${emEmbalagens(u.saldo, i) ?? qtd(u.saldo, i.unidade)}`).join(" · ")}</p>
          )}
        </div>
        <Icone nome="seguir" className="h-4 w-4 shrink-0 text-muted" />
      </Link>
    </li>
  );
}
