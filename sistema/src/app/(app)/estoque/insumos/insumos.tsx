"use client";

import Link from "next/link";
import { useState } from "react";
import { useAviso } from "@/components/aviso";
import { numeroBR, qtd, UNIDADES, type Fornecedor, type Insumo, type ItemEstoque, type Unidade } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

const VAZIO = { nome: "", categoria: "Geral", unidade: "un" as Unidade, estoque_minimo: "", contar_semanal: false, validade_padrao_dias: "", codigo_barras: "", observacao: "" };

export function Insumos() {
  const { supabase, itens, fornecedores, gestor, carregando, recarregar } = useEstoque();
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
        <Link href="/estoque" className="botao-secundario !px-2 !py-1">←</Link>
        <h1 className="mr-auto text-xl font-semibold">Cadastro de insumos</h1>
        <label className="flex items-center gap-1 text-sm text-muted"><input type="checkbox" checked={mostrarInativos} onChange={(e) => setMostrarInativos(e.target.checked)} /> mostrar inativos</label>
        <button className="botao-primario" onClick={() => setEditando("novo")}>+ Insumo</button>
      </header>
      {Aviso}

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {itens.filter((i) => mostrarInativos || i.ativo).map((i) => (
          <li key={i.id} className={`flex items-center gap-3 px-3 py-2 ${i.ativo ? "" : "opacity-60"}`}>
            <button className="min-w-0 flex-1 text-left" onClick={() => setEditando(i)}>
              <p className="font-medium">{i.nome} {i.contar_semanal && <span className="etiqueta bg-border text-muted">semanal</span>}</p>
              <p className="text-xs text-muted">{i.categoria} · {UNIDADES[i.unidade]} · mínimo {qtd(i.estoque_minimo, i.unidade)}{i.validade_padrao_dias ? ` · validade ~${i.validade_padrao_dias} dias` : ""}</p>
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
          supabaseInsert={(d) => supabase.from("insumos").insert(d)}
          supabaseUpdate={(id, d) => supabase.from("insumos").update(d).eq("id", id)}
          insumo={editando === "novo" ? null : editando}
          categorias={categorias}
          aoFechar={() => setEditando(null)}
          aoSalvo={() => { setEditando(null); recarregar(); }}
          avisar={avisar}
        />
      )}
    </div>
  );
}

type Dados = Omit<Insumo, "id" | "ativo" | "ultimo_custo">;

function EditorInsumo({ insumo, categorias, aoFechar, aoSalvo, avisar, supabaseInsert, supabaseUpdate }: {
  insumo: Insumo | null; categorias: string[]; aoFechar: () => void; aoSalvo: () => void; avisar: (m: string, e?: boolean) => void;
  supabaseInsert: (d: Dados) => PromiseLike<{ error: { message: string } | null }>;
  supabaseUpdate: (id: string, d: Dados) => PromiseLike<{ error: { message: string } | null }>;
}) {
  const [f, setF] = useState(
    insumo
      ? { nome: insumo.nome, categoria: insumo.categoria, unidade: insumo.unidade, estoque_minimo: String(insumo.estoque_minimo).replace(".", ","), contar_semanal: insumo.contar_semanal, validade_padrao_dias: insumo.validade_padrao_dias ? String(insumo.validade_padrao_dias) : "", codigo_barras: insumo.codigo_barras ?? "", observacao: insumo.observacao }
      : VAZIO,
  );
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  async function salvar() {
    if (!f.nome.trim()) return avisar("Dê um nome ao insumo.", true);
    const minimo = f.estoque_minimo ? numeroBR(f.estoque_minimo) : 0;
    if (isNaN(minimo) || minimo < 0) return avisar("Estoque mínimo inválido.", true);
    const dados: Dados = {
      nome: f.nome.trim(), categoria: f.categoria.trim() || "Geral", unidade: f.unidade, estoque_minimo: minimo,
      contar_semanal: f.contar_semanal, validade_padrao_dias: f.validade_padrao_dias ? parseInt(f.validade_padrao_dias, 10) || null : null,
      codigo_barras: f.codigo_barras.trim() || null, observacao: f.observacao.trim(),
    };
    setSalvando(true);
    const { error } = insumo ? await supabaseUpdate(insumo.id, dados) : await supabaseInsert(dados);
    setSalvando(false);
    if (error) return avisar(error.message, true);
    aoSalvo();
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 sm:items-center" onClick={aoFechar}>
      <div className="w-full max-w-lg rounded-t-2xl bg-card p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{insumo ? "Editar insumo" : "Novo insumo"}</h2>
          <button className="botao-secundario !px-2 !py-1" onClick={aoFechar}>✕</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2"><span className="text-sm font-medium">Nome</span>
            <input className="campo" value={f.nome} onChange={(e) => set("nome", e.target.value)} autoFocus={!insumo} /></label>
          <label className="space-y-1"><span className="text-sm font-medium">Categoria</span>
            <input className="campo" list="categorias-insumo" value={f.categoria} onChange={(e) => set("categoria", e.target.value)} />
            <datalist id="categorias-insumo">{categorias.map((c) => <option key={c} value={c} />)}</datalist></label>
          <label className="space-y-1"><span className="text-sm font-medium">Unidade de controle</span>
            <select className="campo" value={f.unidade} onChange={(e) => set("unidade", e.target.value)}>
              {(Object.keys(UNIDADES) as Unidade[]).map((u) => <option key={u} value={u}>{UNIDADES[u]}</option>)}
            </select></label>
          <label className="space-y-1"><span className="text-sm font-medium">Estoque mínimo <span className="text-muted">({f.unidade})</span></span>
            <input className="campo" inputMode="decimal" value={f.estoque_minimo} onChange={(e) => set("estoque_minimo", e.target.value)} />
            <span className="block text-xs text-muted">Abaixo disso entra na lista de compra.</span></label>
          <label className="space-y-1"><span className="text-sm font-medium">Validade padrão <span className="text-muted">(dias)</span></span>
            <input className="campo" inputMode="numeric" value={f.validade_padrao_dias} onChange={(e) => set("validade_padrao_dias", e.target.value)} />
            <span className="block text-xs text-muted">Só sugere a data na entrada.</span></label>
          <label className="space-y-1"><span className="text-sm font-medium">Código de barras <span className="text-muted">(opcional)</span></span>
            <input className="campo" value={f.codigo_barras} onChange={(e) => set("codigo_barras", e.target.value)} /></label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={f.contar_semanal} onChange={(e) => set("contar_semanal", e.target.checked)} />
            Item caro: entra na contagem semanal
          </label>
          <label className="space-y-1 sm:col-span-2"><span className="text-sm font-medium">Observação</span>
            <input className="campo" value={f.observacao} onChange={(e) => set("observacao", e.target.value)} /></label>
        </div>
        <div className="mt-4 flex gap-2">
          <button className="botao-primario" onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
          <button className="botao-secundario" onClick={aoFechar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}
