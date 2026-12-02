"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { brl, numeroBR, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

/** Preço de compra por unidade de controle. Os itens sem preço vêm primeiro. */
export function Precos() {
  const { supabase, itens, gestor, carregando, recarregar } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [busca, setBusca] = useState("");
  const [soSem, setSoSem] = useState(true);
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [salvos, setSalvos] = useState<Record<string, boolean>>({});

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
    const { error } = await supabase.rpc("definir_preco", { p_insumo: i.id, p_preco: Number(n.toFixed(4)) });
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
          <p className="text-xs text-muted">Quanto você paga por unidade de controle (por kg, por litro, por unidade). Vale para todas as unidades e corrige os lotes do inventário que estavam sem custo.</p>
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
          return (
            <li key={i.id} className={`flex items-center gap-2 px-3 py-2 ${salvos[i.id] ? "bg-success/5" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{i.nome}{i.marca ? <span className="font-normal text-muted"> · {i.marca}</span> : ""}</p>
                <p className="text-xs text-muted">{tem ? `hoje: ${brl(i.ultimo_custo!)} por ${i.unidade}` : <span className="text-danger">sem preço</span>}{i.saldo > 0 ? ` · ${i.saldo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${i.unidade} em estoque aqui` : ""}</p>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted">R$</span>
                <input
                  id={`preco-${i.id}`}
                  className="campo !w-24 !min-h-9 text-right"
                  inputMode="decimal"
                  placeholder={tem ? i.ultimo_custo!.toFixed(2).replace(".", ",") : "0,00"}
                  value={rascunho[i.id] ?? ""}
                  onChange={(e) => setRascunho((r) => ({ ...r, [i.id]: e.target.value }))}
                  onBlur={() => salvar(i)}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                />
                <span className="w-8 text-xs text-muted">/{i.unidade}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">Digite e passe para o próximo: salva sozinho. Para pacote fechado, divida o preço do pacote pelo conteúdo (lata de 395 g a R$ 6,00 = R$ 15,19 por kg).</p>
    </div>
  );
}
