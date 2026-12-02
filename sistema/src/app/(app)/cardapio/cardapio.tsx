"use client";

import { useMemo, useState } from "react";
import { Icone } from "@/components/icone";
import { brl, DESTINOS, type Categoria, type Produto } from "@/lib/tipos";
import { useCardapio } from "./use-cardapio";
import { EditorProduto } from "./editor-produto";
import { PainelCategorias } from "./painel-categorias";

export function Cardapio() {
  const { supabase, dados, gestor, carregando, erro, recarregar } = useCardapio();
  const [categoriaSel, setCategoriaSel] = useState<string | "todas">("todas");
  const [busca, setBusca] = useState("");
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [editando, setEditando] = useState<Produto | "novo" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const produtos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return dados.produtos.filter(
      (p) =>
        (categoriaSel === "todas" || p.categoria_id === categoriaSel) &&
        (mostrarInativos || p.ativo) &&
        (!termo || p.nome.toLowerCase().includes(termo) || p.descricao.toLowerCase().includes(termo)),
    );
  }, [dados.produtos, categoriaSel, busca, mostrarInativos]);

  const porCategoria = useMemo(() => {
    const mapa = new Map<string, Produto[]>();
    for (const p of produtos) mapa.set(p.categoria_id, [...(mapa.get(p.categoria_id) ?? []), p]);
    return mapa;
  }, [produtos]);

  const categoriasVisiveis = dados.categorias.filter(
    (c) => (categoriaSel === "todas" ? porCategoria.has(c.id) : c.id === categoriaSel),
  );

  function avisar(msg: string) {
    setAviso(msg);
    setTimeout(() => setAviso(null), 4000);
  }

  async function alternarAtivo(p: Produto) {
    const { error } = await supabase.from("produtos").update({ ativo: !p.ativo }).eq("id", p.id);
    if (error) avisar(error.message);
    else recarregar();
  }

  if (carregando) return <p className="text-muted">Carregando cardápio…</p>;

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-4">
      <header className="flex items-center gap-2 lg:hidden">
        <h1 className="mr-auto text-xl font-semibold">Cardápio</h1>
        {gestor && (
          <button className="botao-primario" onClick={() => setEditando("novo")} disabled={dados.categorias.length === 0}>
            <Icone nome="mais" className="h-4 w-4" />Produto
          </button>
        )}
      </header>
      <PainelCategorias
        supabase={supabase}
        categorias={dados.categorias}
        produtos={dados.produtos}
        selecionada={categoriaSel}
        aoSelecionar={setCategoriaSel}
        gestor={gestor}
        aoMudar={recarregar}
        avisar={avisar}
      />

      <section className="flex-1 min-w-0">
        <header className="mb-3 flex flex-wrap items-center gap-2">
          <h1 className="mr-auto hidden text-xl font-semibold lg:block">Cardápio</h1>
          <label className="relative min-w-0 flex-1 lg:max-w-xs lg:flex-none">
            <Icone nome="busca" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input className="campo !pl-9" placeholder="Buscar produto…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </label>
          <button
            className={`rounded-full border px-3 py-1.5 text-xs ${mostrarInativos ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted"}`}
            onClick={() => setMostrarInativos(!mostrarInativos)}
            aria-pressed={mostrarInativos}
          >
            {mostrarInativos ? "com inativos" : "só ativos"}
          </button>
          {gestor && (
            <button className="botao-primario hidden lg:inline-flex" onClick={() => setEditando("novo")} disabled={dados.categorias.length === 0}>
              <Icone nome="mais" className="h-4 w-4" />Produto
            </button>
          )}
        </header>

        {erro && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{erro}</p>}
        {aviso && <p className="mb-3 rounded-lg bg-primary/10 px-3 py-2 text-sm">{aviso}</p>}
        {!gestor && (
          <p className="mb-3 rounded-lg bg-border/50 px-3 py-2 text-xs text-muted">
            Você está vendo o cardápio em modo leitura. Só administradores e gerentes alteram produtos.
          </p>
        )}

        {dados.categorias.length === 0 && (
          <p className="text-muted">Nenhuma categoria ainda. Crie a primeira em &ldquo;gerenciar categorias&rdquo;.</p>
        )}
        {produtos.length === 0 && dados.categorias.length > 0 && (
          <p className="text-muted">Nenhum produto encontrado.</p>
        )}

        {categoriasVisiveis.map((c) => (
          <div key={c.id} className="mb-5">
            <h2 className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
              {c.nome}
              {!c.ativo && <span className="etiqueta bg-border text-muted">categoria inativa</span>}
            </h2>
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {(porCategoria.get(c.id) ?? []).map((p) => (
                <CartaoProduto
                  key={p.id}
                  produto={p}
                  temOpcoes={dados.grupos.some((g) => g.produto_id === p.id)}
                  gestor={gestor}
                  aoEditar={() => setEditando(p)}
                  aoAlternar={() => alternarAtivo(p)}
                />
              ))}
            </ul>
          </div>
        ))}
      </section>

      {editando && (
        <EditorProduto
          supabase={supabase}
          produto={editando === "novo" ? null : editando}
          categorias={dados.categorias}
          categoriaInicial={categoriaSel === "todas" ? undefined : categoriaSel}
          grupos={dados.grupos}
          opcoes={dados.opcoes}
          aoFechar={() => setEditando(null)}
          aoMudar={recarregar}
          avisar={avisar}
        />
      )}
    </div>
  );
}

function CartaoProduto({
  produto: p,
  temOpcoes,
  gestor,
  aoEditar,
  aoAlternar,
}: {
  produto: Produto;
  temOpcoes: boolean;
  gestor: boolean;
  aoEditar: () => void;
  aoAlternar: () => void;
}) {
  return (
    <li className={p.ativo ? "" : "opacity-60"}>
      <div className="flex min-h-14 items-center gap-2 px-3 py-2">
        <button className="min-w-0 flex-1 text-left" onClick={aoEditar} disabled={!gestor}>
          <p className="truncate font-medium">{p.nome}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span>{DESTINOS[p.destino]}</span>
            {temOpcoes && <span className="etiqueta bg-accent/30 text-foreground">com opções</span>}
            {p.preparo && <span className="etiqueta bg-border text-muted">preparo da casa</span>}
            {!p.ativo && <span className="etiqueta bg-border text-muted">inativo</span>}
            {p.descricao && <span className="hidden truncate sm:inline">· {p.descricao}</span>}
          </p>
        </button>
        <p className="whitespace-nowrap font-semibold tabular-nums">{brl(p.preco)}</p>
        {gestor && (
          <button className="rounded-md p-1 text-muted hover:text-primary" onClick={aoAlternar} title={p.ativo ? "Tirar do cardápio" : "Voltar ao cardápio"} aria-label={p.ativo ? "Tirar do cardápio" : "Voltar ao cardápio"}>
            <Icone nome={p.ativo ? "ok" : "fechar"} className="h-5 w-5" />
          </button>
        )}
        {gestor && <button className="text-muted" onClick={aoEditar} aria-label="Editar"><Icone nome="seguir" className="h-4 w-4" /></button>}
      </div>
    </li>
  );
}

export type { Categoria };
