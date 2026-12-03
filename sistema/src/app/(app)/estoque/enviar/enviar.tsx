"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { SeletorInsumo } from "@/components/seletor-insumo";
import { numeroBR, qtd, type ItemEstoque, type Local } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

type Linha = { insumo: ItemEstoque; quantidade: number };

/** Envia itens da Casa para uma loja: sai do estoque da Casa (lote a lote, FIFO) com o destino anotado. A loja não tem estoque próprio. */
export function Enviar() {
  const { supabase, itens, codigos, carregando, recarregar, localId, localNome, consolidado } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [locais, setLocais] = useState<Local[]>([]);
  const [destino, setDestino] = useState("");
  const [insumo, setInsumo] = useState<ItemEstoque | null>(null);
  const [quantidade, setQuantidade] = useState("");
  const [lista, setLista] = useState<Linha[]>([]);
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<string[] | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase.from("locais").select("*").eq("destino", true).order("ordem");
      if (vivo) setLocais((data ?? []) as Local[]);
    })();
    return () => { vivo = false; };
  }, [supabase]);

  const outros = locais.filter((l) => l.id !== localId);
  const destinoNome = locais.find((l) => l.id === destino)?.nome ?? "";

  function adicionar() {
    const q = numeroBR(quantidade);
    if (!insumo) return avisar("Escolha o insumo.", true);
    if (isNaN(q) || q <= 0) return avisar("Informe a quantidade.", true);
    if (q > insumo.saldo) avisar(`Atenção: em ${localNome} há só ${qtd(insumo.saldo, insumo.unidade)} de ${insumo.nome}. O que faltar fica registrado como envio sem lote.`, true);
    setLista((l) => {
      const i = l.findIndex((x) => x.insumo.id === insumo.id);
      if (i >= 0) { const c = [...l]; c[i] = { ...c[i], quantidade: c[i].quantidade + q }; return c; }
      return [...l, { insumo, quantidade: q }];
    });
    setInsumo(null); setQuantidade("");
  }

  async function confirmar() {
    if (!destino) return avisar("Escolha para onde vai.", true);
    if (lista.length === 0) return avisar("Adicione pelo menos um item.", true);
    setEnviando(true);
    const linhas: string[] = [];
    for (const l of lista) {
      const { data, error } = await supabase.rpc("enviar", { p_insumo: l.insumo.id, p_quantidade: l.quantidade, p_destino: destino, p_observacao: obs, p_origem: localId });
      if (error) linhas.push(`✗ ${l.insumo.nome}: ${error.message}`);
      else {
        const faltou = Number(data ?? 0);
        linhas.push(faltou > 0 ? `✓ ${l.insumo.nome}: ${qtd(l.quantidade, l.insumo.unidade)} (o estoque só tinha ${qtd(l.quantidade - faltou, l.insumo.unidade)}; o resto saiu sem lote)` : `✓ ${l.insumo.nome}: ${qtd(l.quantidade, l.insumo.unidade)}`);
      }
    }
    setEnviando(false);
    setResultado(linhas);
    setLista([]);
    recarregar();
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (consolidado) return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-4 text-sm">
      <p className="font-medium">Escolha uma unidade no topo da tela</p>
      <p className="text-muted">A visão &ldquo;Todas as unidades&rdquo; é só para consultar. Para enviar, selecione a Casa.</p>
    </div>
  );

  return (
    <div className="max-w-lg pb-24">
      <header className="mb-3 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div>
          <h1 className="text-xl font-semibold">Enviar para a loja</h1>
          <p className="text-xs text-muted">Sai de <b>{localNome}</b> e fica anotado para qual loja foi. A loja não tem estoque próprio: o que vai, já conta como consumido.</p>
        </div>
      </header>
      {Aviso}

      {resultado && (
        <div className="mb-3 rounded-xl border border-success/40 bg-success/5 p-3 text-sm">
          <p className="mb-1 font-medium">Envio para {destinoNome} registrado</p>
          <ul className="space-y-0.5">{resultado.map((r, i) => <li key={i}>{r}</li>)}</ul>
          <button className="mt-2 text-xs text-primary underline" onClick={() => setResultado(null)}>fazer outra</button>
        </div>
      )}

      <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Para qual loja</span>
          <div className="grid grid-cols-2 gap-2">
            {outros.map((l) => (
              <button key={l.id} type="button" onClick={() => setDestino(l.id)} className={`rounded-xl border px-3 py-3 text-sm font-medium ${destino === l.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-background"}`}>{l.nome}</button>
            ))}
          </div>
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Item</span>
          <SeletorInsumo itens={itens} codigos={codigos} valor={insumo} aoEscolher={(i, cod) => { setInsumo(i); if (i && cod?.embalagem_qtd) setQuantidade(String(cod.embalagem_qtd).replace(".", ",")); }} />
        </label>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); adicionar(); }}>
          <input className="campo text-lg" inputMode="decimal" placeholder={insumo ? `quantidade (${insumo.unidade})` : "quantidade"} value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
          <button className="botao-secundario" disabled={!insumo || !(numeroBR(quantidade) > 0)}><Icone nome="mais" className="h-4 w-4" />Adicionar</button>
        </form>

        {lista.length > 0 && (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {lista.map((l) => (
              <li key={l.insumo.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{l.insumo.nome}</span>
                <span className="font-medium tabular-nums">{qtd(l.quantidade, l.insumo.unidade)}</span>
                <button className="rounded-md p-1 text-muted hover:text-danger" onClick={() => setLista((x) => x.filter((y) => y.insumo.id !== l.insumo.id))} aria-label="Remover"><Icone nome="fechar" className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}

        <label className="block space-y-1">
          <span className="text-sm font-medium">Observação <span className="text-muted">(opcional)</span></span>
          <input className="campo" placeholder="ex.: reposição de sexta" value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>
      </div>

      <div className="fixed inset-x-0 bottom-14 z-10 border-t border-border bg-card px-4 py-3 md:bottom-0">
        <div className="mx-auto flex max-w-lg items-center gap-3 text-sm">
          <span className="mr-auto"><b>{lista.length}</b> {lista.length === 1 ? "item" : "itens"}{destinoNome ? ` → ${destinoNome}` : ""}</span>
          <button className="botao-primario" onClick={confirmar} disabled={enviando || lista.length === 0 || !destino}>{enviando ? "Enviando…" : "Confirmar envio"}</button>
        </div>
      </div>
    </div>
  );
}
