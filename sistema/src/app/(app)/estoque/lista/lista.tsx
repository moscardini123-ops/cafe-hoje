"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAviso } from "@/components/aviso";
import { EditorInsumo } from "@/components/editor-insumo";
import { Icone } from "@/components/icone";
import { nomeSugerido, quantidadeNaUnidade, separarLinha, sugerir, type LinhaLista } from "@/lib/lista";
import { numeroBR, qtd, type Unidade } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

type Modo = "inventario" | "compra";
type Linha = LinhaLista & { insumoId: string | null; quantidade: string; preco: string; validade: string; feito?: boolean; erro?: string };

const EXEMPLO = "4x Nutella 650g\n2x Farinha de milho marca Kiflor 1kg\n26x Leite condensado marca Célio 395g\n1x Milho verde lata marca Caninha da Roça 300g";

/** Cola o bloco de notas, o sistema separa quantidade, produto, marca e tamanho, sugere o insumo e lança. */
export function LancarPorLista() {
  const { supabase, itens, codigos, gestor, carregando, recarregar, localId, localNome, consolidado } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [texto, setTexto] = useState("");
  const [modo, setModo] = useState<Modo>("inventario");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [criando, setCriando] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [nota, setNota] = useState("");

  const porId = useMemo(() => new Map(itens.map((i) => [i.id, i])), [itens]);

  function analisar() {
    const ls: Linha[] = [];
    for (const raw of texto.split(/\r?\n/)) {
      if (/^\s*(=+|-+|#+)/.test(raw) || !raw.trim()) continue;
      const l = separarLinha(raw);
      if (!l) continue;
      // 1) código de barras/marca+tamanho conhecidos → insumo certo; 2) nome parecido
      const porCodigo = codigos.find((c) => c.marca && l.marca && c.marca.toLowerCase() === l.marca.toLowerCase() && c.embalagem_qtd && l.tamanho && Math.abs(Number(c.embalagem_qtd) - converterTamanho(l, porId.get(c.insumo_id)?.unidade)) < 1e-6);
      const ins = porCodigo ? porId.get(porCodigo.insumo_id) ?? null : sugerir(l, itens);
      const q = ins ? quantidadeNaUnidade(l, ins.unidade) : null;
      ls.push({ ...l, insumoId: ins?.id ?? null, quantidade: q == null ? "" : String(+q.toFixed(3)).replace(".", ","), preco: "", validade: "" });
    }
    setLinhas(ls);
    if (!ls.length) avisar("Não achei linhas no formato 'quantidade x produto marca tamanho'.", true);
  }

  function converterTamanho(l: LinhaLista, u?: Unidade) {
    if (!u || !l.tamanho || !l.tamanhoUnidade) return NaN;
    const q = quantidadeNaUnidade({ ...l, vezes: 1 }, u);
    return q ?? NaN;
  }

  function trocarInsumo(k: number, id: string) {
    setLinhas((ls) => ls!.map((l, j) => {
      if (j !== k) return l;
      const ins = porId.get(id);
      const q = ins ? quantidadeNaUnidade(l, ins.unidade) : null;
      return { ...l, insumoId: id || null, quantidade: q == null ? l.quantidade : String(+q.toFixed(3)).replace(".", ","), erro: undefined };
    }));
  }

  async function confirmar() {
    if (!linhas) return;
    const prontas = linhas.filter((l) => !l.feito && l.insumoId && numeroBR(l.quantidade) > 0);
    if (!prontas.length) return avisar("Nenhuma linha pronta: cada uma precisa de insumo e quantidade.", true);
    setEnviando(true);
    let ok = 0;
    for (const l of prontas) {
      const ins = porId.get(l.insumoId!)!;
      const q = numeroBR(l.quantidade);
      let custo = ins.ultimo_custo ?? 0;
      const tamanhoEmUnidade = l.tamanho && l.tamanhoUnidade ? quantidadeNaUnidade({ ...l, vezes: 1 }, ins.unidade) : null;
      if (l.preco) {
        const p = numeroBR(l.preco);
        // inventário: preço de 1 embalagem da linha; compra: total da linha
        if (!isNaN(p) && p > 0) custo = modo === "compra" ? p / q : tamanhoEmUnidade ? p / tamanhoEmUnidade : p;
      }
      // guarda a embalagem no insumo se ele ainda não tinha
      if (tamanhoEmUnidade && !ins.embalagem_qtd && !["un", "pct", "cx"].includes(ins.unidade)) {
        const palavra = (l.texto.match(/\b(lata|pote|garrafa|caixa|pacote|saco|balde|vidro|sachê|tablete)\b/i)?.[1] ?? "embalagem").toLowerCase();
        await supabase.from("insumos").update({ embalagem_qtd: tamanhoEmUnidade, embalagem_nome: palavra }).eq("id", ins.id);
      }
      if (custo > 0 && !(ins.ultimo_custo && ins.ultimo_custo > 0)) await supabase.rpc("definir_preco", { p_insumo: ins.id, p_preco: Number(custo.toFixed(4)) });
      const { error } = await supabase.rpc("registrar_entrada", {
        p_insumo: ins.id, p_quantidade: q, p_custo_unitario: Number(custo.toFixed(4)), p_validade: l.validade || null, p_fornecedor: null,
        p_nota: (modo === "inventario" ? "Inventário inicial: " : (nota ? nota + ": " : "Compra: ")) + l.texto, p_nota_foto: null,
        p_observacao: modo === "inventario" ? "inventário inicial" : "", p_motivo: modo === "inventario" ? "ajuste_entrada" : "compra", p_local: localId,
      });
      setLinhas((ls) => ls!.map((x) => (x === l ? { ...x, feito: !error, erro: error?.message } : x)));
      if (!error) ok++;
    }
    setEnviando(false);
    recarregar();
    avisar(ok === prontas.length ? `${ok} ${ok === 1 ? "linha lançada" : "linhas lançadas"} em ${localNome}.` : `${ok} de ${prontas.length} lançadas; veja as marcadas em vermelho.`, ok !== prontas.length);
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (consolidado) return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-4 text-sm">
      <p className="font-medium">Escolha uma unidade no topo da tela</p>
      <p className="text-muted">A visão &ldquo;Todas as unidades&rdquo; é só para consultar. Para lançar, selecione Casa, Córrego ou Cambuí.</p>
    </div>
  );
  if (!gestor) return <p className="text-muted">Só administradores e gerentes lançam por lista.</p>;

  const pendentes = linhas?.filter((l) => !l.feito) ?? [];
  const semInsumo = pendentes.filter((l) => !l.insumoId).length;

  return (
    <div className="max-w-3xl pb-24">
      <header className="mb-3 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div>
          <h1 className="text-xl font-semibold">Lançar por lista{localNome ? <span className="text-muted"> · {localNome}</span> : ""}</h1>
          <p className="text-xs text-muted">Cole o bloco de notas: uma linha por item, no formato <b>quantidade × produto, marca, tamanho</b>.</p>
        </div>
      </header>
      {Aviso}

      {!linhas && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex rounded-xl border border-border bg-background p-0.5 text-sm">
            {([["inventario", "Inventário (o que tem na prateleira)"], ["compra", "Compra (chegou mercadoria)"]] as [Modo, string][]).map(([m, r]) => (
              <button key={m} className={`min-h-9 flex-1 rounded-lg px-3 ${modo === m ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setModo(m)}>{r}</button>
            ))}
          </div>
          {modo === "compra" && <input className="campo" placeholder="Nota ou fornecedor (opcional), ex.: NF 1842 Atacadão" value={nota} onChange={(e) => setNota(e.target.value)} />}
          <textarea className="campo min-h-[220px] font-mono text-sm" placeholder={EXEMPLO} value={texto} onChange={(e) => setTexto(e.target.value)} />
          <div className="flex items-center gap-2">
            <button className="botao-primario" onClick={analisar} disabled={!texto.trim()}>Analisar lista</button>
            <button className="botao-secundario text-xs" onClick={() => setTexto(EXEMPLO)}>ver exemplo</button>
          </div>
        </div>
      )}

      {linhas && (
        <>
          <p className="mb-2 text-sm text-muted">
            {linhas.length} linhas · {semInsumo > 0 ? <span className="text-danger">{semInsumo} sem insumo definido</span> : "todas com insumo"}. Confira a coluna do meio: é o item do estoque que vai receber a quantidade.
          </p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {linhas.map((l, k) => {
              const ins = l.insumoId ? porId.get(l.insumoId) : undefined;
              return (
                <li key={k} className={`p-3 ${l.feito ? "bg-success/5 opacity-70" : l.erro ? "bg-danger/5" : !l.insumoId ? "bg-accent/10" : ""}`}>
                  <p className="font-mono text-xs text-muted">{l.texto}</p>
                  <div className="mt-1 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                    <div className="flex items-center gap-1">
                      <select className="campo !min-h-9 min-w-0 flex-1" value={l.insumoId ?? ""} disabled={l.feito} onChange={(e) => trocarInsumo(k, e.target.value)}>
                        <option value="">— escolher insumo —</option>
                        {itens.filter((i) => i.ativo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((i) => <option key={i.id} value={i.id}>{i.nome}{i.marca ? ` · ${i.marca}` : ""} ({i.unidade})</option>)}
                      </select>
                      {!l.feito && <button className="botao-secundario !min-h-9 !px-2 text-xs" title="Criar insumo novo com este nome" onClick={() => setCriando(k)}><Icone nome="mais" className="h-4 w-4" />novo</button>}
                    </div>
                    <label className="flex items-center gap-1 text-sm">
                      <input className="campo !w-24 !min-h-9 text-right" inputMode="decimal" value={l.quantidade} disabled={l.feito} onChange={(e) => setLinhas((ls) => ls!.map((x, j) => (j === k ? { ...x, quantidade: e.target.value } : x)))} />
                      <span className="w-8 text-xs text-muted">{ins?.unidade ?? ""}</span>
                    </label>
                    <label className="flex items-center gap-1 text-sm">
                      <span className="text-xs text-muted">R$</span>
                      <input className="campo !w-24 !min-h-9 text-right" inputMode="decimal" placeholder={modo === "compra" ? "total da linha" : l.tamanho && l.tamanhoUnidade ? `cada ${l.tamanho}${l.tamanhoUnidade}` : `por ${ins?.unidade ?? "un"}`} value={l.preco} disabled={l.feito} onChange={(e) => setLinhas((ls) => ls!.map((x, j) => (j === k ? { ...x, preco: e.target.value } : x)))} />
                    </label>
                  </div>
                  {ins && l.tamanho && l.tamanhoUnidade && (
                    <p className="mt-1 text-xs text-muted">{l.vezes} × {l.tamanho}{l.tamanhoUnidade}{l.marca ? ` · ${l.marca}` : ""} → {qtd(numeroBR(l.quantidade) || 0, ins.unidade)} de {ins.nome}</p>
                  )}
                  {l.erro && <p className="mt-1 text-xs text-danger">{l.erro}</p>}
                  {l.feito && <p className="mt-1 text-xs text-success">lançado</p>}
                </li>
              );
            })}
          </ul>
          <div className="fixed inset-x-0 bottom-14 z-10 border-t border-border bg-card px-4 py-3 md:bottom-0">
            <div className="mx-auto flex max-w-3xl items-center gap-2 text-sm">
              <span className="mr-auto"><b>{pendentes.filter((l) => l.insumoId && numeroBR(l.quantidade) > 0).length}</b> prontas para lançar em {localNome}</span>
              <button className="botao-secundario" onClick={() => setLinhas(null)} disabled={enviando}>Voltar ao texto</button>
              <button className="botao-primario" onClick={confirmar} disabled={enviando || pendentes.length === 0}>{enviando ? "Lançando…" : modo === "inventario" ? "Lançar inventário" : "Lançar compra"}</button>
            </div>
          </div>
        </>
      )}

      {criando !== null && linhas && (
        <EditorInsumo
          insumo={null}
          simples
          nomeInicial={nomeSugerido(linhas[criando])}
          embalagemInicial={linhas[criando].tamanho && linhas[criando].tamanhoUnidade ? { nome: (linhas[criando].texto.match(/\b(lata|pote|garrafa|caixa|pacote|saco|balde|vidro|sachê|tablete)\b/i)?.[1] ?? "").toLowerCase(), tamanho: linhas[criando].tamanho!, unidade: linhas[criando].tamanhoUnidade! as Unidade } : undefined}
          categorias={[...new Set(itens.map((i) => i.categoria))].sort()}
          localizacoes={[...new Set(itens.map((i) => i.localizacao).filter(Boolean))].sort()}
          aoFechar={() => setCriando(null)}
          aoSalvo={async (id) => {
            const k = criando; setCriando(null);
            await recarregar();
            // marca a linha com o insumo novo (a lista de itens chega no próximo render)
            setTimeout(() => trocarInsumo(k, id), 400);
          }}
          avisar={avisar}
        />
      )}
    </div>
  );
}
