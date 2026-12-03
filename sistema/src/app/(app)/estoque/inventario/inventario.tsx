"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { EditorInsumo } from "@/components/editor-insumo";
import { LeitorCodigo } from "@/components/leitor-codigo";
import { brl, numeroBR, qtd, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

type Linha = { quantidade: string; custo: string; validade: string; gravado?: boolean; erro?: string };
const CHAVE_BASE = "inventario-rascunho";

/** Inventário inicial: para cada insumo, quantidade na prateleira, custo e validade.
 *  Cada linha vira um lote (entrada com motivo "ajuste_entrada" e nota "Inventário inicial"). */
export function Inventario() {
  const { supabase, itens, codigos, carregando, recarregar, gestor, localId, localNome, consolidado } = useEstoque();
  const [criando, setCriando] = useState<{ categoria?: string; codigo?: string } | null>(null);
  const [editando, setEditando] = useState<ItemEstoque | null>(null);
  const [lendo, setLendo] = useState(false);
  const [destaque, setDestaque] = useState<string | null>(null);
  const [ordem, setOrdem] = useState<"nome" | "pendentes" | "quantidade" | "preco">("nome");
  const TODOS = "__todos__";
  const { avisar, Aviso } = useAviso();
  const [linhas, setLinhas] = useState<Record<string, Linha>>({});
  const [gravando, setGravando] = useState(false);
  const [categoriaEscolhida, setCategoriaAberta] = useState<string | null>(null);

  // Rascunho por unidade; sobrevive a recarregar a página no meio da contagem (só neste aparelho).
  const CHAVE = `${CHAVE_BASE}-${localId ?? ""}`;
  useEffect(() => {
    if (!localId) return;
    const t = setTimeout(() => {
      try {
        const r = localStorage.getItem(`${CHAVE_BASE}-${localId}`);
        setLinhas(r ? JSON.parse(r) : {});
      } catch { setLinhas({}); }
    }, 0);
    return () => clearTimeout(t);
  }, [localId]);
  useEffect(() => {
    if (!localId) return;
    try { localStorage.setItem(CHAVE, JSON.stringify(linhas)); } catch {}
  }, [linhas, CHAVE, localId]);

  const ativos = useMemo(() => itens.filter((i) => i.ativo), [itens]);
  const categorias = useMemo(() => [...new Set(ativos.map((i) => i.categoria))], [ativos]);
  const categoriaAberta = categoriaEscolhida ?? TODOS;
  const ordenar = (lista: ItemEstoque[]) => {
    const v = (i: ItemEstoque) => numeroBR(linha(i).quantidade);
    const c = (i: ItemEstoque) => numeroBR(linha(i).custo);
    return [...lista].sort((a, b) => {
      if (ordem === "pendentes") { const pa = contados.includes(a) ? 1 : 0, pb = contados.includes(b) ? 1 : 0; if (pa !== pb) return pa - pb; }
      if (ordem === "quantidade") { const qa = isNaN(v(a)) ? -1 : v(a), qb = isNaN(v(b)) ? -1 : v(b); if (qa !== qb) return qb - qa; }
      if (ordem === "preco") { const ca = isNaN(c(a)) ? -1 : c(a), cb = isNaN(c(b)) ? -1 : c(b); if (ca !== cb) return cb - ca; }
      return a.nome.localeCompare(b.nome, "pt-BR");
    });
  };
  const visiveis = ordenar(categoriaAberta === TODOS ? ativos : ativos.filter((i) => i.categoria === categoriaAberta));

  const linha = (i: ItemEstoque): Linha => linhas[i.id] ?? { quantidade: "", custo: i.ultimo_custo ? i.ultimo_custo.toFixed(2).replace(".", ",") : "", validade: "" };
  const set = (id: string, campo: keyof Linha, v: string) => setLinhas((l) => ({ ...l, [id]: { ...(l[id] ?? { quantidade: "", custo: "", validade: "" }), [campo]: v, gravado: false, erro: undefined } }));

  const pendentes = ativos.filter((i) => { const l = linha(i); const q = numeroBR(l.quantidade); return !l.gravado && !isNaN(q) && q > 0; });
  const contados = ativos.filter((i) => { const l = linha(i); return l.gravado || (l.quantidade !== "" && !isNaN(numeroBR(l.quantidade))); });
  const valorPendente = pendentes.reduce((s, i) => { const l = linha(i); return s + (numeroBR(l.quantidade) || 0) * (numeroBR(l.custo) || 0); }, 0);

  async function gravarTudo() {
    const semCusto = pendentes.filter((i) => !(numeroBR(linha(i).custo) > 0));
    if (semCusto.length && !confirm(`${semCusto.length} ${semCusto.length === 1 ? "item está" : "itens estão"} sem preço (${semCusto.slice(0, 3).map((i) => i.nome).join(", ")}${semCusto.length > 3 ? "…" : ""}). Sem preço, o valor em estoque e o custo das saídas ficam zerados. Gravar mesmo assim?`)) return;
    setGravando(true);
    let ok = 0;
    for (const i of pendentes) {
      const l = linha(i);
      const { error } = await supabase.rpc("registrar_entrada", {
        p_insumo: i.id,
        p_quantidade: numeroBR(l.quantidade),
        p_custo_unitario: Number((numeroBR(l.custo) || 0).toFixed(4)),
        p_validade: l.validade || null,
        p_fornecedor: null,
        p_nota: "Inventário inicial",
        p_nota_foto: null,
        p_observacao: "inventário inicial",
        p_motivo: "ajuste_entrada",
        p_local: localId,
      });
      setLinhas((x) => ({ ...x, [i.id]: { ...l, gravado: !error, erro: error?.message } }));
      if (!error) ok++;
    }
    setGravando(false);
    recarregar();
    avisar(ok === pendentes.length ? `Inventário gravado: ${ok} ${ok === 1 ? "item" : "itens"}.` : `${ok} de ${pendentes.length} gravados. Veja os itens marcados em vermelho.`, ok !== pendentes.length);
  }

  function limparRascunho() {
    if (!confirm("Apagar o que foi digitado e ainda não gravado?")) return;
    setLinhas({});
  }

  function focar(id: string) {
    const i = ativos.find((x) => x.id === id);
    if (!i) return;
    setCategoriaAberta(i.categoria);
    setDestaque(id);
    setTimeout(() => document.getElementById(`q-${id}`)?.focus(), 50);
  }

  function lido(codigo: string) {
    setLendo(false);
    const achado = ativos.find((i) => i.codigos.includes(codigo));
    if (achado) focar(achado.id);
    else if (gestor) setCriando({ categoria: categoriaAberta && categoriaAberta !== TODOS ? categoriaAberta : undefined, codigo });
    else avisar(`Código ${codigo} não cadastrado. Peça a um gestor para criar o insumo.`, true);
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (consolidado) return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-4 text-sm">
      <p className="font-medium">Escolha uma unidade no topo da tela</p>
      <p className="text-muted">A visão &ldquo;Todas as unidades&rdquo; é só para consultar. Para lançar, selecione a Casa (ou o Café Córrego, para o Empório).</p>
    </div>
  );
  if (lendo) return <LeitorCodigo aoLer={lido} aoFechar={() => setLendo(false)} />;

  return (
    <div className="max-w-3xl pb-28">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div className="mr-auto">
          <h1 className="text-xl font-semibold">Inventário inicial{localNome ? <span className="text-muted"> · {localNome}</span> : ""}</h1>
          <p className="text-xs text-muted">Digite o que tem, o preço que pagou e, se souber, a validade. As abas por lugar são opcionais.</p>
        </div>
        <button className="botao-secundario" onClick={() => setLendo(true)}><Icone nome="camera" className="h-4 w-4" />Bipar</button>
        {gestor && <button className="botao-primario" onClick={() => setCriando({ categoria: categoriaAberta && categoriaAberta !== TODOS ? categoriaAberta : undefined })}><Icone nome="mais" className="h-4 w-4" />Novo insumo</button>}
      </header>
      {Aviso}

      <div className="mb-3 rounded-xl border border-border bg-card p-3 text-sm">
        <p><b>Como contar:</b> pacote fechado conta inteiro; pacote aberto conta a fração (meio = 0,5). Granel: pese. Item que não tem, deixe em branco ou escreva 0.</p>
        <p className="mt-1 text-muted">O preço é por {"unidade de controle"} (por kg, por litro, por unidade). Se não lembrar, use o da última nota; dá para corrigir na próxima compra.</p>
      </div>

      <div className="mb-2 flex gap-1 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${categoriaAberta === TODOS ? "bg-primary text-primary-foreground" : "border border-border bg-card"}`} onClick={() => setCategoriaAberta(TODOS)}>
          Todos <span className="opacity-70">{contados.length}/{ativos.length}</span>
        </button>
        {categorias.map((c) => {
          const its = ativos.filter((i) => i.categoria === c);
          const feitos = its.filter((i) => contados.includes(i)).length;
          return (
            <button key={c} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${categoriaAberta === c ? "bg-primary text-primary-foreground" : "border border-border bg-card"}`} onClick={() => setCategoriaAberta(c)}>
              {c} <span className="opacity-70">{feitos}/{its.length}</span>
            </button>
          );
        })}
      </div>

      <div className="mb-3 flex items-center gap-2 text-sm">
        <span className="text-muted">Ordem:</span>
        <select className="campo !w-auto !min-h-9 !py-1" value={ordem} onChange={(e) => setOrdem(e.target.value as typeof ordem)}>
          <option value="nome">Nome (A–Z)</option>
          <option value="pendentes">Ainda não contados primeiro</option>
          <option value="quantidade">Quantidade (maior primeiro)</option>
          <option value="preco">Preço (maior primeiro)</option>
        </select>
      </div>

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {visiveis.map((i) => {
          const l = linha(i);
          return (
            <li key={i.id} className={`p-3 ${l.gravado ? "bg-success/5" : l.erro ? "bg-danger/5" : destaque === i.id ? "bg-primary/5" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="flex min-w-0 items-center gap-1 font-medium">
                  <span className="truncate">{i.nome}{i.marca ? <span className="text-muted"> · {i.marca}</span> : ""}</span> <span className="text-xs text-muted">({i.unidade}{categoriaAberta === TODOS ? ` · ${i.categoria}` : ""})</span>
                  {gestor && <button type="button" className="rounded-md p-1 text-muted hover:text-primary" onClick={() => setEditando(i)} aria-label={`Editar ${i.nome}`} title="Editar insumo"><Icone nome="cadastro" className="h-4 w-4" /></button>}
                </p>
                {l.gravado && <span className="etiqueta bg-success/10 text-success">gravado</span>}
                {i.saldo > 0 && !l.gravado && <span className="etiqueta bg-accent/30">já tem {qtd(i.saldo, i.unidade)} no sistema</span>}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <label className="text-xs text-muted">Quantidade
                  <input id={`q-${i.id}`} className="campo mt-0.5 text-base" inputMode="decimal" placeholder="0" value={l.quantidade} disabled={l.gravado} onChange={(e) => set(i.id, "quantidade", e.target.value)} />
                </label>
                <label className="text-xs text-muted">Preço por {i.unidade}
                  <input id={`c-${i.id}`} className="campo mt-0.5 text-base" inputMode="decimal" placeholder="R$" value={l.custo} disabled={l.gravado} onChange={(e) => set(i.id, "custo", e.target.value)} />
                </label>
                <label className="text-xs text-muted">Validade
                  <input id={`v-${i.id}`} className="campo mt-0.5 text-base" type="date" value={l.validade} disabled={l.gravado} onChange={(e) => set(i.id, "validade", e.target.value)} />
                </label>
              </div>
              {l.erro && <p className="mt-1 text-xs text-danger">{l.erro}</p>}
            </li>
          );
        })}
      </ul>
      {gestor && (
        <button className="mt-2 text-sm text-primary hover:underline" onClick={() => setCriando({ categoria: categoriaAberta && categoriaAberta !== TODOS ? categoriaAberta : undefined })}>
          + Tem algo que não está na lista? Criar insumo{categoriaAberta && categoriaAberta !== TODOS ? ` em “${categoriaAberta}”` : ""}
        </button>
      )}

      {criando && (
        <EditorInsumo
          insumo={null}
          simples
          categorias={categorias}
          localizacoes={[...new Set(itens.map((i) => i.localizacao).filter(Boolean))].sort()}
          categoriaInicial={criando.categoria}
          codigoInicial={criando.codigo}
          aoFechar={() => setCriando(null)}
          aoSalvo={async (id) => { setCriando(null); await recarregar(); avisar("Criado. Agora digite quanto tem hoje e o preço."); setTimeout(() => focar(id), 300); }}
          avisar={avisar}
        />
      )}
      {editando && (
        <EditorInsumo
          insumo={editando}
          categorias={categorias}
          localizacoes={[...new Set(itens.map((i) => i.localizacao).filter(Boolean))].sort()}
          codigosExistentes={codigos.filter((c) => c.insumo_id === editando.id)}
          aoFechar={() => setEditando(null)}
          aoSalvo={async () => { setEditando(null); await recarregar(); }}
          avisar={avisar}
        />
      )}

      <div className="fixed inset-x-0 bottom-14 md:bottom-0 z-10 border-t border-border bg-card px-4 py-3">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 text-sm">
          <span className="mr-auto">
            <b>{pendentes.length}</b> {pendentes.length === 1 ? "item" : "itens"} a gravar · {brl(valorPendente)} · {contados.length}/{ativos.length} contados
          </span>
          <button className="botao-secundario !py-1.5 text-xs" onClick={limparRascunho} disabled={gravando}>limpar</button>
          <button className="botao-primario" onClick={gravarTudo} disabled={gravando || pendentes.length === 0}>{gravando ? "Gravando…" : "Gravar inventário"}</button>
        </div>
      </div>
    </div>
  );
}
