"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { brl, dataBR, diasAte, qtd, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "./use-estoque";

type Filtro = "todos" | "alertas" | "semanal";

export function Estoque() {
  const { itens, carregando, erro, gestor } = useEstoque();
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");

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

  const porCategoria = useMemo(() => {
    const m = new Map<string, ItemEstoque[]>();
    for (const i of lista) m.set(i.categoria, [...(m.get(i.categoria) ?? []), i]);
    return [...m.entries()];
  }, [lista]);

  if (carregando) return <p className="text-muted">Carregando estoque…</p>;

  return (
    <div className="max-w-5xl">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold">Estoque</h1>
        <Link href="/estoque/entrada" className="botao-primario">+ Entrada</Link>
        <Link href="/estoque/saida" className="botao-secundario">− Saída</Link>
        <Link href="/estoque/contagem" className="botao-secundario">Contagem</Link>
      </header>

      {erro && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</p>}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Indicador rotulo="Valor em estoque" valor={brl(valorTotal)} />
        <Indicador rotulo="Abaixo do mínimo" valor={String(ativos.filter((i) => i.abaixo_minimo).length)} alerta={ativos.some((i) => i.abaixo_minimo)} />
        <Indicador rotulo="Vencendo em 7 dias" valor={String(ativos.filter((i) => i.qtd_vencendo_7d > 0 || i.qtd_vencida > 0).length)} alerta={ativos.some((i) => i.qtd_vencendo_7d > 0 || i.qtd_vencida > 0)} />
        <Indicador rotulo="Desperdício (7 dias)" valor={brl(desperdicioSemana)} alerta={desperdicioSemana > 0} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className="campo !w-56" placeholder="Buscar insumo…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="flex rounded-lg border border-border bg-card p-0.5 text-sm">
          {([["todos", "Todos"], ["alertas", `Alertas (${alertas.length})`], ["semanal", "Contagem semanal"]] as [Filtro, string][]).map(([f, r]) => (
            <button key={f} className={`rounded-md px-3 py-1 ${filtro === f ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setFiltro(f)}>{r}</button>
          ))}
        </div>
        <div className="ml-auto flex gap-3 text-sm">
          <Link href="/estoque/movimentos" className="text-primary hover:underline">Histórico</Link>
          <Link href="/estoque/inventario" className="text-primary hover:underline">Inventário inicial</Link>
          <Link href="/como-funciona" className="text-primary hover:underline">Como funciona</Link>
          {gestor && <Link href="/estoque/insumos" className="text-primary hover:underline">Cadastro de insumos</Link>}
        </div>
      </div>

      {ativos.length === 0 && <p className="text-muted">Nenhum insumo cadastrado. {gestor && <Link href="/estoque/insumos" className="text-primary underline">Cadastre o primeiro</Link>}.</p>}
      {lista.length === 0 && ativos.length > 0 && <p className="text-muted">Nada encontrado com esse filtro.</p>}

      {porCategoria.map(([cat, its]) => (
        <section key={cat} className="mb-5">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{cat}</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {its.map((i) => <LinhaInsumo key={i.id} item={i} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Indicador({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? "border-danger/40 bg-danger/5" : "border-border bg-card"}`}>
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-semibold ${alerta ? "text-danger" : ""}`}>{valor}</p>
    </div>
  );
}

function LinhaInsumo({ item: i }: { item: ItemEstoque }) {
  const dias = diasAte(i.proximo_vencimento);
  return (
    <li>
      <Link href={`/estoque/${i.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-background">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{i.nome}</p>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {i.abaixo_minimo && <span className="etiqueta bg-danger/10 text-danger">abaixo do mínimo ({qtd(i.estoque_minimo, i.unidade)})</span>}
            {i.qtd_vencida > 0 && <span className="etiqueta bg-danger/10 text-danger">vencido: {qtd(i.qtd_vencida, i.unidade)}</span>}
            {i.qtd_vencida === 0 && i.qtd_vencendo_7d > 0 && dias !== null && (
              <span className="etiqueta bg-accent/30">vence em {dias} dia{dias === 1 ? "" : "s"} ({dataBR(i.proximo_vencimento)})</span>
            )}
            {i.dias_cobertura !== null && i.dias_cobertura <= 7 && !i.abaixo_minimo && <span className="etiqueta bg-accent/30">dura ~{i.dias_cobertura} dias</span>}
            {i.contar_semanal && <span className="etiqueta bg-border text-muted">contagem semanal</span>}
          </div>
        </div>
        <div className="text-right">
          <p className={`font-semibold ${i.abaixo_minimo ? "text-danger" : ""}`}>{qtd(i.saldo, i.unidade)}</p>
          <p className="text-xs text-muted">{i.custo_medio > 0 ? `${brl(i.custo_medio)}/${i.unidade} · ${brl(i.valor_estoque)}` : "sem custo"}</p>
        </div>
      </Link>
    </li>
  );
}
