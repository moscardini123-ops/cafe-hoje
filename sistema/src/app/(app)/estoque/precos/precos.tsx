"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { brl, embalagemTexto, numeroBR, tamanhoBonito, UNIDADES, type ItemEstoque, type Unidade } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

/** Preço de compra por unidade de controle. Os itens sem preço vêm primeiro. */
export function Precos() {
  const { supabase, itens, gestor, carregando, recarregar } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [busca, setBusca] = useState("");
  const [soSem, setSoSem] = useState(true);
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [salvos, setSalvos] = useState<Record<string, boolean>>({});
  const [emb, setEmb] = useState<Record<string, { nome: string; tam: string; un: Unidade }>>({});

  /** Quantas unidades de controle tem a embalagem digitada/conhecida (null = por unidade de controle direto). */
  function fatorEmbalagem(i: ItemEstoque): number | null {
    const e = emb[i.id];
    if (e && e.tam) {
      const t = numeroBR(e.tam);
      if (isNaN(t) || t <= 0) return null;
      if (e.un === i.unidade) return t;
      if (i.unidade === "kg" && e.un === "g") return t / 1000;
      if (i.unidade === "l" && e.un === "ml") return t / 1000;
      return null;
    }
    return embalagemTexto(i) ? i.embalagem_qtd : null;
  }

  async function salvarEmbalagem(i: ItemEstoque) {
    const e = emb[i.id];
    if (!e || !e.tam) return;
    const f = fatorEmbalagem(i);
    if (!f) return avisar(`Tamanho inválido em ${i.nome}: use ${i.unidade === "kg" ? "g ou kg" : i.unidade === "l" ? "ml ou l" : i.unidade}.`, true);
    const { error } = await supabase.from("insumos").update({ embalagem_qtd: f, embalagem_nome: e.nome.trim() || "embalagem" }).eq("id", i.id);
    if (error) avisar(error.message, true); else recarregar();
  }

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return itens
      .filter((i) => i.ativo && (!t || i.nome.toLowerCase().includes(t) || i.marca.toLowerCase().includes(t)) && (!soSem || !(i.ultimo_custo && i.ultimo_custo > 0)))
      .sort((a, b) => (Number(!!(a.ultimo_custo && a.ultimo_custo > 0)) - Number(!!(b.ultimo_custo && b.ultimo_custo > 0))) || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [itens, busca, soSem]);
  const semPreco = itens.filter((i) => i.ativo && !(i.ultimo_custo && i.ultimo_custo > 0)).length;

  async function salvar(i: ItemEstoque) {
    const v = rascunho[i.id];
    if (v === undefined || v === "") return;
    const n = numeroBR(v);
    if (isNaN(n) || n < 0) return avisar(`Preço inválido em ${i.nome}.`, true);
    const fator = fatorEmbalagem(i) ?? 1;   // preço da embalagem → preço por unidade de controle
    const { error } = await supabase.rpc("definir_preco", { p_insumo: i.id, p_preco: Number((n / fator).toFixed(4)) });
    if (error) return avisar(error.message, true);
    setSalvos((s) => ({ ...s, [i.id]: true }));
    setRascunho((r) => { const c = { ...r }; delete c[i.id]; return c; });
    recarregar();
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (!gestor) return <p className="text-muted">Só administradores e gerentes alteram preços.</p>;

  return (
    <div className="max-w-2xl">
      <header className="mb-3 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div>
          <h1 className="text-xl font-semibold">Preços de compra</h1>
          <p className="text-xs text-muted">Digite o preço <b>da embalagem que você compra</b> (a lata, a caixa, o pacote). O sistema converte para kg ou litro sozinho. Vale para todas as unidades e corrige os lotes do inventário sem custo.</p>
        </div>
      </header>
      {Aviso}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Icone nome="busca" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input className="campo !pl-9" placeholder="Buscar…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <button className={`rounded-full border px-3 py-1.5 text-sm ${soSem ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted"}`} onClick={() => setSoSem(!soSem)} aria-pressed={soSem}>
          {soSem ? `só sem preço · ${semPreco}` : "todos"}
        </button>
      </div>

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {lista.length === 0 && <li className="px-3 py-3 text-sm text-muted">{soSem ? "Todos os itens têm preço." : "Nada encontrado."}</li>}
        {lista.map((i) => {
          const tem = !!(i.ultimo_custo && i.ultimo_custo > 0);
          const porPeca = ["un", "pct", "cx"].includes(i.unidade);
          const embTxt = embalagemTexto(i);
          const precisaEmb = !porPeca && !embTxt;
          const fator = fatorEmbalagem(i);
          const rotuloPreco = porPeca ? `por ${i.unidade}` : embTxt ? `a ${embTxt}` : fator ? `a ${emb[i.id]?.nome || "embalagem"}` : `por ${i.unidade}`;
          return (
            <li key={i.id} className={`px-3 py-2 ${salvos[i.id] ? "bg-success/5" : ""}`}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{i.nome}{i.marca ? <span className="font-normal text-muted"> · {i.marca}</span> : ""}</p>
                  <p className="text-xs text-muted">
                    {tem ? (embTxt ? `hoje: ${brl(i.ultimo_custo! * i.embalagem_qtd!)} a ${embTxt} (${brl(i.ultimo_custo!)}/${i.unidade})` : `hoje: ${brl(i.ultimo_custo!)} por ${i.unidade}`) : <span className="text-danger">sem preço</span>}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-muted">R$</span>
                  <input
                    id={`preco-${i.id}`}
                    className="campo !w-24 !min-h-9 text-right"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={rascunho[i.id] ?? ""}
                    disabled={precisaEmb && !fator}
                    onChange={(e) => setRascunho((r) => ({ ...r, [i.id]: e.target.value }))}
                    onBlur={() => salvar(i)}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                </div>
              </div>
              <p className="mt-0.5 text-right text-[11px] text-muted">preço {rotuloPreco}</p>
              {precisaEmb && (
                <div className="mt-1 flex flex-wrap items-center gap-1 rounded-lg bg-accent/15 px-2 py-1.5 text-xs">
                  <span className="text-muted">Como você compra?</span>
                  <input className="campo !w-20 !min-h-8 !py-0.5 text-xs" placeholder="lata" value={emb[i.id]?.nome ?? ""} onChange={(e) => setEmb((x) => ({ ...x, [i.id]: { nome: e.target.value, tam: x[i.id]?.tam ?? "", un: x[i.id]?.un ?? (i.unidade === "kg" ? "g" : i.unidade === "l" ? "ml" : i.unidade) } }))} />
                  <span className="text-muted">de</span>
                  <input className="campo !w-16 !min-h-8 !py-0.5 text-xs" inputMode="decimal" placeholder="300" value={emb[i.id]?.tam ?? ""} onChange={(e) => setEmb((x) => ({ ...x, [i.id]: { nome: x[i.id]?.nome ?? "", tam: e.target.value, un: x[i.id]?.un ?? (i.unidade === "kg" ? "g" : i.unidade === "l" ? "ml" : i.unidade) } }))} onBlur={() => salvarEmbalagem(i)} />
                  <select className="campo !w-auto !min-h-8 !py-0.5 text-xs" value={emb[i.id]?.un ?? (i.unidade === "kg" ? "g" : i.unidade === "l" ? "ml" : i.unidade)} onChange={(e) => setEmb((x) => ({ ...x, [i.id]: { nome: x[i.id]?.nome ?? "", tam: x[i.id]?.tam ?? "", un: e.target.value as Unidade } }))}>
                    {(i.unidade === "kg" ? ["g", "kg"] : i.unidade === "l" ? ["ml", "l"] : [i.unidade]).map((u) => <option key={u} value={u}>{UNIDADES[u as Unidade]}</option>)}
                  </select>
                  {fator && <span className="text-muted">= {tamanhoBonito(fator, i.unidade)}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">Digite e passe para o próximo: salva sozinho. Quando o item ainda não tem embalagem cadastrada, diga primeiro como você compra (lata de 300 g) e depois o preço dela.</p>
    </div>
  );
}
