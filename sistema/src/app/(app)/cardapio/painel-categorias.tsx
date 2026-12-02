"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Icone } from "@/components/icone";
import type { Categoria, Produto } from "@/lib/tipos";

interface Props {
  supabase: SupabaseClient;
  categorias: Categoria[];
  produtos: Produto[];
  selecionada: string | "todas";
  aoSelecionar: (id: string | "todas") => void;
  gestor: boolean;
  aoMudar: () => void;
  avisar: (msg: string) => void;
}

/** Categorias: fichas que rolam de lado no celular, lista vertical no computador.
 *  O gerenciamento (criar, renomear, ordenar, ativar, excluir) abre numa janela à parte. */
export function PainelCategorias({ supabase, categorias, produtos, selecionada, aoSelecionar, gestor, aoMudar, avisar }: Props) {
  const [gerenciando, setGerenciando] = useState(false);
  const contagem = (id: string) => produtos.filter((p) => p.categoria_id === id && p.ativo).length;

  return (
    <>
      <aside className="lg:w-60 lg:shrink-0 lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-3">
        <div className="mb-2 hidden items-center justify-between lg:flex">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Categorias</h2>
          {gestor && <button className="text-xs text-primary hover:underline" onClick={() => setGerenciando(true)}>gerenciar</button>}
        </div>
        <div className="flex items-center gap-2 lg:block">
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0 [&::-webkit-scrollbar]:hidden">
            <Ficha id="todas" nome="Todas" n={produtos.filter((p) => p.ativo).length} ativa={selecionada === "todas"} aoClicar={aoSelecionar} />
            {categorias.map((c) => <Ficha key={c.id} id={c.id} nome={c.nome} n={contagem(c.id)} inativa={!c.ativo} ativa={selecionada === c.id} aoClicar={aoSelecionar} />)}
          </div>
          {gestor && (
            <button className="botao-secundario !min-h-9 shrink-0 !rounded-full !px-2.5 lg:hidden" onClick={() => setGerenciando(true)} aria-label="Gerenciar categorias" title="Gerenciar categorias">
              <Icone nome="cadastro" className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      {gerenciando && (
        <GerenciarCategorias
          supabase={supabase}
          categorias={categorias}
          produtos={produtos}
          aoFechar={() => setGerenciando(false)}
          aoMudar={aoMudar}
          avisar={avisar}
          aoExcluirSelecionada={(id) => selecionada === id && aoSelecionar("todas")}
        />
      )}
    </>
  );
}

function Ficha({ id, nome, n, inativa, ativa, aoClicar }: { id: string | "todas"; nome: string; n?: number; inativa?: boolean; ativa: boolean; aoClicar: (id: string | "todas") => void }) {
  return (
    <button
      className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm lg:w-full lg:justify-between lg:rounded-xl ${
        ativa ? "bg-primary text-primary-foreground" : "border border-border bg-card hover:border-primary lg:border-0 lg:bg-transparent lg:hover:bg-background"
      } ${inativa ? "line-through opacity-60" : ""}`}
      onClick={() => aoClicar(id)}
    >
      <span>{nome}</span>
      {n !== undefined && <span className="text-xs opacity-70">{n}</span>}
    </button>
  );
}

function GerenciarCategorias({ supabase, categorias, produtos, aoFechar, aoMudar, avisar, aoExcluirSelecionada }: {
  supabase: SupabaseClient; categorias: Categoria[]; produtos: Produto[]; aoFechar: () => void; aoMudar: () => void; avisar: (m: string) => void; aoExcluirSelecionada: (id: string) => void;
}) {
  const [nova, setNova] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nomeEdicao, setNomeEdicao] = useState("");

  async function criar() {
    const nome = nova.trim();
    if (!nome) return;
    const { error } = await supabase.from("categorias").insert({ nome, ordem: (categorias.at(-1)?.ordem ?? 0) + 1 });
    if (error) return avisar(error.message);
    setNova("");
    aoMudar();
  }
  async function renomear(id: string) {
    const nome = nomeEdicao.trim();
    setEditandoId(null);
    if (!nome) return;
    const { error } = await supabase.from("categorias").update({ nome }).eq("id", id);
    if (error) avisar(error.message); else aoMudar();
  }
  async function alternar(c: Categoria) {
    const { error } = await supabase.from("categorias").update({ ativo: !c.ativo }).eq("id", c.id);
    if (error) avisar(error.message); else aoMudar();
  }
  async function mover(c: Categoria, direcao: -1 | 1) {
    const i = categorias.findIndex((x) => x.id === c.id);
    const j = i + direcao;
    if (j < 0 || j >= categorias.length) return;
    const outra = categorias[j];
    const r1 = await supabase.from("categorias").update({ ordem: j }).eq("id", c.id);
    const r2 = await supabase.from("categorias").update({ ordem: i }).eq("id", outra.id);
    if (r1.error || r2.error) avisar((r1.error || r2.error)!.message); else aoMudar();
  }
  async function excluir(c: Categoria) {
    const total = produtos.filter((p) => p.categoria_id === c.id).length;
    if (total > 0) return avisar(`"${c.nome}" tem ${total} produto(s). Mova ou exclua os produtos antes.`);
    if (!confirm(`Excluir a categoria "${c.nome}"?`)) return;
    const { error } = await supabase.from("categorias").delete().eq("id", c.id);
    if (error) avisar(error.message);
    else { aoExcluirSelecionada(c.id); aoMudar(); }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 sm:items-center" onClick={aoFechar}>
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-card p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Categorias</h2>
          <button className="botao-secundario !px-2" onClick={aoFechar} aria-label="Fechar"><Icone nome="fechar" /></button>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {categorias.map((c, i) => (
            <li key={c.id} className="flex items-center gap-1 px-2 py-1.5">
              {editandoId === c.id ? (
                <form className="flex-1" onSubmit={(e) => { e.preventDefault(); renomear(c.id); }}>
                  <input className="campo !min-h-9" autoFocus value={nomeEdicao} onChange={(e) => setNomeEdicao(e.target.value)} onBlur={() => renomear(c.id)} />
                </form>
              ) : (
                <button className={`flex-1 truncate py-1 text-left ${c.ativo ? "" : "line-through opacity-60"}`} onClick={() => { setEditandoId(c.id); setNomeEdicao(c.nome); }}>
                  {c.nome} <span className="text-xs text-muted">· {produtos.filter((p) => p.categoria_id === c.id).length}</span>
                </button>
              )}
              <button className="rounded-md p-1.5 hover:bg-background disabled:opacity-30" title="Subir" onClick={() => mover(c, -1)} disabled={i === 0}>↑</button>
              <button className="rounded-md p-1.5 hover:bg-background disabled:opacity-30" title="Descer" onClick={() => mover(c, 1)} disabled={i === categorias.length - 1}>↓</button>
              <button className="rounded-md p-1.5 text-xs hover:bg-background" onClick={() => alternar(c)}>{c.ativo ? "ocultar" : "mostrar"}</button>
              <button className="rounded-md p-1.5 text-danger hover:bg-danger/10" title="Excluir" onClick={() => excluir(c)}><Icone nome="fechar" className="h-4 w-4" /></button>
            </li>
          ))}
          {categorias.length === 0 && <li className="px-3 py-2 text-sm text-muted">Nenhuma categoria ainda.</li>}
        </ul>
        <form className="mt-3 flex gap-1" onSubmit={(e) => { e.preventDefault(); criar(); }}>
          <input className="campo" placeholder="Nova categoria" value={nova} onChange={(e) => setNova(e.target.value)} />
          <button className="botao-primario" disabled={!nova.trim()}><Icone nome="mais" className="h-4 w-4" /></button>
        </form>
        <p className="mt-2 text-xs text-muted">Toque no nome para renomear. Categorias ocultas continuam no cadastro, mas somem do cardápio.</p>
      </div>
    </div>
  );
}
