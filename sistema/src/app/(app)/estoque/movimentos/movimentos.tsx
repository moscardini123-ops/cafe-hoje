"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Icone } from "@/components/icone";
import { brl, dataBR, MOTIVOS, qtd, type Motivo, type Movimento } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

type Periodo = 7 | 30 | 90;

export function Movimentos() {
  const { supabase, itens, carregando, localId, localNome } = useEstoque();
  const [periodo, setPeriodo] = useState<Periodo>(7);
  const [motivo, setMotivo] = useState<Motivo | "todos">("todos");
  const [movs, setMovs] = useState<Movimento[]>([]);
  const [nomes, setNomes] = useState<Record<string, string>>({});

  useEffect(() => {
    let vivo = true;
    const desde = new Date(Date.now() - periodo * 864e5).toISOString();
    Promise.all([
      supabase.from("movimentos").select("*").eq("local_id", localId ?? "").gte("criado_em", desde).order("criado_em", { ascending: false }).limit(500),
      supabase.from("perfis").select("id, nome"),
    ]).then(([m, p]) => {
      if (!vivo) return;
      setMovs(((m.data ?? []) as Movimento[]).map((x) => ({ ...x, quantidade: Number(x.quantidade), custo_unitario: Number(x.custo_unitario) })));
      setNomes(Object.fromEntries(((p.data ?? []) as { id: string; nome: string }[]).map((x) => [x.id, x.nome])));
    });
    return () => { vivo = false; };
  }, [supabase, periodo, localId]);

  const insumo = (id: string) => itens.find((i) => i.id === id);

  const resumo = useMemo(() => {
    const r = new Map<Motivo, { qtdItens: number; valor: number }>();
    for (const m of movs) {
      const a = r.get(m.motivo) ?? { qtdItens: 0, valor: 0 };
      a.qtdItens += 1; a.valor += m.quantidade * m.custo_unitario;
      r.set(m.motivo, a);
    }
    return [...r.entries()].sort((a, b) => b[1].valor - a[1].valor);
  }, [movs]);

  const porInsumo = useMemo(() => {
    const r = new Map<string, number>();
    for (const m of movs) if (m.tipo === "saida" && m.motivo !== "ajuste_saida" && m.motivo !== "transferencia_saida") r.set(m.insumo_id, (r.get(m.insumo_id) ?? 0) + m.quantidade * m.custo_unitario);
    return [...r.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [movs]);

  const lista = movs.filter((m) => motivo === "todos" || m.motivo === motivo);

  if (carregando) return <p className="text-muted">Carregando…</p>;

  return (
    <div className="max-w-3xl">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div className="mr-auto"><h1 className="text-xl font-semibold">Histórico e consumo</h1>{localNome && <p className="text-xs text-muted">Unidade: {localNome}</p>}</div>
        <div className="flex rounded-lg border border-border bg-card p-0.5 text-sm">
          {([7, 30, 90] as Periodo[]).map((p) => (
            <button key={p} className={`rounded-md px-3 py-1 ${periodo === p ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setPeriodo(p)}>{p} dias</button>
          ))}
        </div>
      </header>

      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-3">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Por motivo (a preço de custo)</h2>
          {resumo.length === 0 ? <p className="text-sm text-muted">Sem movimentos no período.</p> : (
            <ul className="space-y-1 text-sm">
              {resumo.map(([m, a]) => (
                <li key={m} className="flex items-center justify-between">
                  <button className={`text-left hover:underline ${motivo === m ? "font-semibold" : ""}`} onClick={() => setMotivo(motivo === m ? "todos" : m)}>
                    <span className="inline-flex items-center gap-1.5"><Icone nome={MOTIVOS[m].icone} className="h-4 w-4 text-muted" />{MOTIVOS[m].rotulo} <span className="text-xs text-muted">({a.qtdItens})</span></span>
                  </button>
                  <span className={m === "desperdicio" ? "text-danger font-medium" : ""}>{brl(a.valor)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-xl border border-border bg-card p-3">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Insumos mais consumidos</h2>
          {porInsumo.length === 0 ? <p className="text-sm text-muted">Sem saídas no período.</p> : (
            <ul className="space-y-1 text-sm">
              {porInsumo.map(([id, v]) => (
                <li key={id} className="flex items-center justify-between">
                  <Link href={`/estoque/${id}`} className="hover:underline">{insumo(id)?.nome ?? "?"}</Link>
                  <span>{brl(v)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <h2 className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
        Movimentos {motivo !== "todos" && <button className="etiqueta bg-primary/10 text-primary" onClick={() => setMotivo("todos")}>{MOTIVOS[motivo].rotulo} ✕</button>}
      </h2>
      {lista.length === 0 ? <p className="text-sm text-muted">Nada registrado.</p> : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
          {lista.map((m) => {
            const i = insumo(m.insumo_id);
            return (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${m.tipo === "entrada" ? "bg-success/10 text-success" : m.motivo === "desperdicio" ? "bg-danger/10 text-danger" : "bg-border/60 text-muted"}`}><Icone nome={MOTIVOS[m.motivo].icone} className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p><Link href={`/estoque/${m.insumo_id}`} className="font-medium hover:underline">{i?.nome ?? "?"}</Link> · {MOTIVOS[m.motivo].rotulo}{m.observacao ? <span className="text-muted"> · {m.observacao}</span> : ""}</p>
                  <p className="text-xs text-muted">{dataBR(m.criado_em, true)}{m.criado_por && nomes[m.criado_por] ? ` · ${nomes[m.criado_por]}` : ""}</p>
                </div>
                <div className="text-right">
                  <p className={`font-medium ${m.tipo === "entrada" ? "text-success" : "text-danger"}`}>{m.tipo === "entrada" ? "+" : "−"}{qtd(m.quantidade, i?.unidade)}</p>
                  <p className="text-xs text-muted">{brl(m.quantidade * m.custo_unitario)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
