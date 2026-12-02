"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { qtd, type ItemEstoque } from "@/lib/tipos";

/** Campo de busca que escolhe um insumo pelo nome (ou código de barras). */
export function SeletorInsumo({
  itens, valor, aoEscolher, autoFocus,
}: { itens: ItemEstoque[]; valor: ItemEstoque | null; aoEscolher: (i: ItemEstoque | null) => void; autoFocus?: boolean }) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return itens
      .filter((i) => i.ativo && (!t || i.nome.toLowerCase().includes(t) || i.categoria.toLowerCase().includes(t) || i.codigo_barras === t))
      .slice(0, 30);
  }, [itens, busca]);

  useEffect(() => {
    const fora = (e: MouseEvent) => !caixa.current?.contains(e.target as Node) && setAberto(false);
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, []);

  if (valor) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-primary bg-primary/5 px-3 py-2">
        <div>
          <p className="font-medium">{valor.nome}</p>
          <p className="text-xs text-muted">{valor.categoria} · em estoque: {qtd(valor.saldo, valor.unidade)}</p>
        </div>
        <button type="button" className="text-sm text-primary hover:underline" onClick={() => { aoEscolher(null); setBusca(""); }}>trocar</button>
      </div>
    );
  }

  return (
    <div ref={caixa} className="relative">
      <input
        className="campo"
        placeholder="Digite o nome do insumo…"
        value={busca}
        autoFocus={autoFocus}
        onFocus={() => setAberto(true)}
        onChange={(e) => { setBusca(e.target.value); setAberto(true); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && lista.length > 0) { e.preventDefault(); aoEscolher(lista[0]); }
        }}
      />
      {aberto && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
          {lista.length === 0 && <li className="px-3 py-2 text-sm text-muted">Nenhum insumo encontrado.</li>}
          {lista.map((i) => (
            <li key={i.id}>
              <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-background" onClick={() => aoEscolher(i)}>
                <span>{i.nome} <span className="text-xs text-muted">· {i.categoria}</span></span>
                <span className={`text-xs ${i.abaixo_minimo ? "text-danger" : "text-muted"}`}>{qtd(i.saldo, i.unidade)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
