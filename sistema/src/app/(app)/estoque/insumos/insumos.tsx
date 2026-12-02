"use client";

import Link from "next/link";
import { useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { EditorInsumo } from "@/components/editor-insumo";
import { qtd, UNIDADES, type Fornecedor, type Insumo, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

export function Insumos() {
  const { supabase, itens, fornecedores, codigos, gestor, carregando, recarregar } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [editando, setEditando] = useState<ItemEstoque | "novo" | null>(null);
  const [mostrarInativos, setMostrarInativos] = useState(false);
  const [novoForn, setNovoForn] = useState("");

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (!gestor) return <p className="text-muted">Só administradores e gerentes alteram o cadastro de insumos.</p>;

  const categorias = [...new Set(itens.map((i) => i.categoria))].sort();

  async function alternarAtivo(i: Insumo) {
    const { error } = await supabase.from("insumos").update({ ativo: !i.ativo }).eq("id", i.id);
    if (error) avisar(error.message, true); else recarregar();
  }
  async function criarFornecedor() {
    if (!novoForn.trim()) return;
    const { error } = await supabase.from("fornecedores").insert({ nome: novoForn.trim() });
    if (error) return avisar(error.message, true);
    setNovoForn(""); recarregar();
  }
  async function alternarFornecedor(f: Fornecedor) {
    const { error } = await supabase.from("fornecedores").update({ ativo: !f.ativo }).eq("id", f.id);
    if (error) avisar(error.message, true); else recarregar();
  }

  return (
    <div className="max-w-4xl">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <h1 className="mr-auto text-xl font-semibold">Cadastro de insumos</h1>
        <label className="flex items-center gap-1 text-sm text-muted"><input type="checkbox" checked={mostrarInativos} onChange={(e) => setMostrarInativos(e.target.checked)} /> mostrar inativos</label>
        <button className="botao-primario" onClick={() => setEditando("novo")}><Icone nome="mais" className="h-4 w-4" />Insumo</button>
      </header>
      {Aviso}

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {itens.filter((i) => mostrarInativos || i.ativo).map((i) => (
          <li key={i.id} className={`flex items-center gap-3 px-3 py-2 ${i.ativo ? "" : "opacity-60"}`}>
            <button className="min-w-0 flex-1 text-left" onClick={() => setEditando(i)}>
              <p className="font-medium">{i.nome}{i.marca ? <span className="text-muted"> · {i.marca}</span> : ""} {i.contar_semanal && <span className="etiqueta bg-border text-muted">semanal</span>}</p>
              <p className="text-xs text-muted">{i.categoria}{i.localizacao ? ` · ${i.localizacao}` : ""} · {UNIDADES[i.unidade]} · mínimo {qtd(i.estoque_minimo, i.unidade)}{i.codigos.length ? ` · ${i.codigos.length} código${i.codigos.length > 1 ? "s" : ""}` : " · sem código de barras"}</p>
            </button>
            <button className="text-xs text-muted hover:underline" onClick={() => alternarAtivo(i)}>{i.ativo ? "desativar" : "ativar"}</button>
          </li>
        ))}
      </ul>

      <section className="mt-6 max-w-md">
        <h2 className="mb-2 font-semibold">Fornecedores</h2>
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {fornecedores.map((f) => (
            <li key={f.id} className={`flex items-center justify-between px-3 py-2 text-sm ${f.ativo ? "" : "opacity-60"}`}>
              <span>{f.nome}{f.telefone ? ` · ${f.telefone}` : ""}</span>
              <button className="text-xs text-muted hover:underline" onClick={() => alternarFornecedor(f)}>{f.ativo ? "desativar" : "ativar"}</button>
            </li>
          ))}
        </ul>
        <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); criarFornecedor(); }}>
          <input className="campo" placeholder="Novo fornecedor" value={novoForn} onChange={(e) => setNovoForn(e.target.value)} />
          <button className="botao-secundario" disabled={!novoForn.trim()}>+</button>
        </form>
      </section>

      {editando && (
        <EditorInsumo
          insumo={editando === "novo" ? null : editando}
          categorias={categorias}
          localizacoes={[...new Set(itens.map((i) => i.localizacao).filter(Boolean))].sort()}
          codigosExistentes={editando === "novo" ? [] : codigos.filter((c) => c.insumo_id === editando.id)}
          aoFechar={() => setEditando(null)}
          aoSalvo={() => { setEditando(null); recarregar(); }}
          avisar={avisar}
        />
      )}
    </div>
  );
}
