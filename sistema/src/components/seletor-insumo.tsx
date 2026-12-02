"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { qtd, type CodigoBarras, type ItemEstoque } from "@/lib/tipos";
import { LeitorCodigo } from "@/components/leitor-codigo";
import { Icone } from "@/components/icone";

/** Campo de busca que escolhe um insumo pelo nome (ou código de barras). */
export function SeletorInsumo({
  itens, valor, aoEscolher, autoFocus, aoCriar, codigos = [],
}: {
  itens: ItemEstoque[]; valor: ItemEstoque | null;
  aoEscolher: (i: ItemEstoque | null, codigo?: CodigoBarras) => void;
  autoFocus?: boolean; aoCriar?: (nome: string, codigo?: string) => void; codigos?: CodigoBarras[];
}) {
  const [lendo, setLendo] = useState(false);
  const [naoAchou, setNaoAchou] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return itens
      .filter((i) => i.ativo && (!t || i.nome.toLowerCase().includes(t) || i.marca.toLowerCase().includes(t) || i.categoria.toLowerCase().includes(t) || i.codigos.includes(t)))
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
          <p className="text-xs text-muted">{valor.marca ? valor.marca + " · " : ""}{valor.categoria} · em estoque: {qtd(valor.saldo, valor.unidade)}</p>
        </div>
        <button type="button" className="text-sm text-primary hover:underline" onClick={() => { aoEscolher(null); setBusca(""); }}>trocar</button>
      </div>
    );
  }

  function lido(codigo: string) {
    setLendo(false);
    const achado = itens.find((i) => i.codigos.includes(codigo));
    if (achado) { setNaoAchou(null); aoEscolher(achado, codigos.find((c) => c.codigo === codigo)); }
    else setNaoAchou(codigo);
  }

  if (lendo) return <LeitorCodigo aoLer={lido} aoFechar={() => setLendo(false)} />;

  return (
    <div ref={caixa} className="relative">
      <div className="flex gap-1">
      <input
        className="campo"
        placeholder="Digite o nome ou bipe o código…"
        value={busca}
        autoFocus={autoFocus}
        onFocus={() => setAberto(true)}
        onChange={(e) => { setBusca(e.target.value); setAberto(true); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && lista.length > 0) { e.preventDefault(); aoEscolher(lista[0]); }
        }}
      />
      <button type="button" className="botao-secundario !px-3" onClick={() => setLendo(true)} title="Ler código de barras com a câmera" aria-label="Ler código de barras com a câmera"><Icone nome="camera" /></button>
      </div>
      {naoAchou && (
        <p className="mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-accent/20 px-3 py-2 text-sm">
          Código {naoAchou} não cadastrado.
          {aoCriar && <button type="button" className="font-medium text-primary underline" onClick={() => { setNaoAchou(null); aoCriar("", naoAchou); }}>Criar insumo com esse código</button>}
          <button type="button" className="ml-auto text-xs text-muted" onClick={() => setNaoAchou(null)}>fechar</button>
        </p>
      )}
      {aberto && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
          {lista.length === 0 && <li className="px-3 py-2 text-sm text-muted">Nenhum insumo encontrado.</li>}
          {aoCriar && busca.trim() && (
            <li>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-primary hover:bg-background" onClick={() => { setAberto(false); aoCriar(busca.trim(), undefined); }}>
                + Criar insumo &ldquo;{busca.trim()}&rdquo;
              </button>
            </li>
          )}
          {lista.map((i) => (
            <li key={i.id}>
              <button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-background" onClick={() => aoEscolher(i)}>
                <span>{i.nome} <span className="text-xs text-muted">· {i.marca ? i.marca + " · " : ""}{i.categoria}</span></span>
                <span className={`text-xs ${i.abaixo_minimo ? "text-danger" : "text-muted"}`}>{qtd(i.saldo, i.unidade)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
