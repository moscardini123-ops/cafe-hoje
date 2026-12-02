"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { EditorInsumo } from "@/components/editor-insumo";
import { LeitorCodigo } from "@/components/leitor-codigo";
import { SeletorInsumo } from "@/components/seletor-insumo";
import { brl, dataBR, numeroBR, qtd, type Contagem, type ContagemItem, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "../../use-estoque";

export function FolhaContagem({ id }: { id: string }) {
  const { supabase, itens, codigos, carregando, gestor, recarregar } = useEstoque();
  const [adicionando, setAdicionando] = useState(false);
  const [criando, setCriando] = useState<{ nome: string; codigo?: string } | null>(null);
  const [lendo, setLendo] = useState(false);
  const [verSistema, setVerSistema] = useState(false); // contagem cega por padrão
  const { avisar, Aviso } = useAviso();
  const router = useRouter();
  const [contagem, setContagem] = useState<Contagem | null>(null);
  const [linhas, setLinhas] = useState<ContagemItem[]>([]);
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [fechando, setFechando] = useState(false);

  const buscar = useCallback(async () => {
    const [c, l] = await Promise.all([
      supabase.from("contagens").select("*").eq("id", id).maybeSingle(),
      supabase.from("contagem_itens").select("*").eq("contagem_id", id),
    ]);
    const its = ((l.data ?? []) as ContagemItem[]).map((x) => ({ ...x, quantidade_sistema: Number(x.quantidade_sistema), quantidade_contada: x.quantidade_contada == null ? null : Number(x.quantidade_contada) }));
    return { contagem: (c.data as Contagem | null) ?? null, itens: its };
  }, [supabase, id]);

  const aplicar = useCallback((r: Awaited<ReturnType<typeof buscar>>) => {
    setContagem(r.contagem);
    setLinhas(r.itens);
    setRascunho(Object.fromEntries(r.itens.map((x) => [x.insumo_id, x.quantidade_contada == null ? "" : String(x.quantidade_contada).replace(".", ",")])));
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const r = await buscar();
      if (vivo) aplicar(r);
    })();
    return () => { vivo = false; };
  }, [buscar, aplicar]);

  const carregar = useCallback(async () => aplicar(await buscar()), [buscar, aplicar]);

  const nomeDe = (iid: string) => itens.find((i) => i.id === iid);
  const ordenadas = [...linhas].sort((a, b) => (nomeDe(a.insumo_id)?.nome ?? "").localeCompare(nomeDe(b.insumo_id)?.nome ?? ""));
  const fechada = !!contagem?.finalizada_em;

  async function gravar(insumoId: string) {
    const v = rascunho[insumoId];
    const n = v === "" ? null : numeroBR(v);
    if (n !== null && (isNaN(n) || n < 0)) return avisar("Quantidade inválida.", true);
    const { error } = await supabase.from("contagem_itens").update({ quantidade_contada: n }).eq("contagem_id", id).eq("insumo_id", insumoId);
    if (error) avisar(error.message, true);
    else setLinhas((ls) => ls.map((l) => (l.insumo_id === insumoId ? { ...l, quantidade_contada: n } : l)));
  }

  async function fechar() {
    const pendentes = linhas.filter((l) => l.quantidade_contada == null).length;
    if (pendentes > 0 && !confirm(`${pendentes} ${pendentes === 1 ? "item ainda não foi contado" : "itens ainda não foram contados"} e ficarão de fora. Fechar mesmo assim?`)) return;
    setFechando(true);
    const { error } = await supabase.rpc("fechar_contagem", { p_contagem: id });
    setFechando(false);
    if (error) return avisar(error.message, true);
    avisar("Contagem fechada. As diferenças viraram ajustes no estoque.");
    carregar();
  }

  async function cancelar() {
    if (!confirm("Cancelar esta contagem? Nada será ajustado.")) return;
    const { error } = await supabase.from("contagens").delete().eq("id", id);
    if (error) return avisar(error.message, true);
    router.push("/estoque/contagem");
  }

  async function adicionarItem(i: ItemEstoque | null) {
    if (!i) return;
    if (linhas.some((l) => l.insumo_id === i.id)) { avisar(`${i.nome} já está nesta contagem.`); return; }
    const { error } = await supabase.from("contagem_itens").insert({ contagem_id: id, insumo_id: i.id, quantidade_sistema: i.saldo });
    if (error) return avisar(error.message, true);
    setAdicionando(false);
    await carregar();
    setTimeout(() => document.getElementById(`cont-${i.id}`)?.focus(), 50);
  }

  function lido(codigo: string) {
    setLendo(false);
    const achado = itens.find((i) => i.codigos.includes(codigo));
    if (!achado) {
      if (gestor) setCriando({ nome: "", codigo });
      else avisar(`Código ${codigo} não cadastrado.`, true);
      return;
    }
    if (linhas.some((l) => l.insumo_id === achado.id)) document.getElementById(`cont-${achado.id}`)?.focus();
    else adicionarItem(achado);
  }

  if (carregando || !contagem) return <p className="text-muted">Carregando…</p>;
  if (lendo) return <LeitorCodigo aoLer={lido} aoFechar={() => setLendo(false)} />;

  const totalDif = linhas.reduce((s, l) => {
    const i = nomeDe(l.insumo_id);
    return l.quantidade_contada == null || !i ? s : s + (l.quantidade_contada - l.quantidade_sistema) * i.custo_medio;
  }, 0);

  return (
    <div className="max-w-2xl pb-24">
      <header className="mb-3 flex items-center gap-2">
        <Link href="/estoque/contagem" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">{fechada ? "Contagem fechada" : "Contagem"}</h1>
          <p className="truncate text-xs text-muted">{dataBR(contagem.iniciada_em, true)}{contagem.observacao ? ` · ${contagem.observacao}` : ""}</p>
        </div>
      </header>
      {!fechada && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button className="botao-secundario" onClick={() => setLendo(true)}><Icone nome="camera" className="h-4 w-4" />Bipar</button>
          <button className="botao-secundario" onClick={() => setAdicionando(!adicionando)}><Icone nome="mais" className="h-4 w-4" />Item</button>
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={verSistema} onChange={(e) => setVerSistema(e.target.checked)} />mostrar saldo do sistema</label>
          <button className="botao-perigo !min-h-8 !px-2 text-xs" onClick={cancelar}>Cancelar contagem</button>
        </div>
      )}
      {!fechada && !verSistema && (
        <p className="mb-3 text-xs text-muted">Conte primeiro, digite depois. O saldo do sistema só aparece depois que você digitar, para a contagem ser honesta.</p>
      )}
      {adicionando && !fechada && (
        <div className="mb-3 rounded-xl border border-border bg-card p-3">
          <p className="mb-1 text-sm font-medium">Adicionar item à contagem</p>
          <SeletorInsumo itens={itens.filter((i) => !linhas.some((l) => l.insumo_id === i.id))} codigos={codigos} valor={null} aoEscolher={(i) => adicionarItem(i)} autoFocus aoCriar={gestor ? (nome, codigo) => setCriando({ nome, codigo }) : undefined} />
        </div>
      )}
      {criando && (
        <EditorInsumo
          insumo={null}
          simples
          nomeInicial={criando.nome}
          codigoInicial={criando.codigo}
          categorias={[...new Set(itens.map((i) => i.categoria))].sort()}
          localizacoes={[...new Set(itens.map((i) => i.localizacao).filter(Boolean))].sort()}
          aoFechar={() => setCriando(null)}
          aoSalvo={async (novoId) => {
            setCriando(null);
            await recarregar();
            const { data } = await supabase.from("v_estoque").select("*").eq("id", novoId).single();
            if (data) adicionarItem({ ...(data as ItemEstoque), saldo: 0 });
          }}
          avisar={avisar}
        />
      )}
      {Aviso}

      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {ordenadas.map((l) => {
          const i = nomeDe(l.insumo_id);
          if (!i) return null;
          const dif = l.quantidade_contada == null ? null : l.quantidade_contada - l.quantidade_sistema;
          return (
            <li key={l.insumo_id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.nome}{i.marca ? <span className="font-normal text-muted"> · {i.marca}</span> : ""}</p>
                <p className="text-xs text-muted">
                  {fechada || verSistema || l.quantidade_contada != null ? `sistema: ${qtd(l.quantidade_sistema, i.unidade)}` : `em ${i.unidade}`}
                  {i.localizacao ? ` · ${i.localizacao}` : ""}
                </p>
              </div>
              {fechada ? (
                <p className="text-right text-sm">
                  {l.quantidade_contada == null ? <span className="text-muted">não contado</span> : <>
                    contado {qtd(l.quantidade_contada, i.unidade)}
                    {dif !== 0 && <span className={`block text-xs ${dif! < 0 ? "text-danger" : "text-success"}`}>{dif! > 0 ? "+" : ""}{qtd(dif!, i.unidade)} · {brl(dif! * i.custo_medio)}</span>}
                  </>}
                </p>
              ) : (
                <div className="text-right">
                  <input
                    id={`cont-${l.insumo_id}`}
                    className="campo !w-28 text-right text-lg"
                    inputMode="decimal"
                    placeholder={i.unidade}
                    value={rascunho[l.insumo_id] ?? ""}
                    onChange={(e) => setRascunho((r) => ({ ...r, [l.insumo_id]: e.target.value }))}
                    onBlur={() => gravar(l.insumo_id)}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  />
                  {dif !== null && dif !== 0 && <p className={`text-xs ${dif < 0 ? "text-danger" : "text-success"}`}>{dif > 0 ? "+" : ""}{qtd(dif, i.unidade)}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {fechada ? (
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="text-muted">Diferença total a preço de custo:</span>
          <span className={`font-semibold ${totalDif < 0 ? "text-danger" : totalDif > 0 ? "text-success" : ""}`}>{brl(totalDif)}</span>
        </div>
      ) : (
        <div className="fixed inset-x-0 bottom-14 z-10 border-t border-border bg-card px-4 py-3 md:bottom-0">
          <div className="mx-auto flex max-w-2xl items-center gap-3 text-sm">
            <span className="mr-auto"><b>{linhas.filter((l) => l.quantidade_contada != null).length}</b>/{linhas.length} contados · diferença <b className={totalDif < 0 ? "text-danger" : totalDif > 0 ? "text-success" : ""}>{brl(totalDif)}</b></span>
            <button className="botao-primario" onClick={fechar} disabled={fechando}>{fechando ? "Fechando…" : "Fechar contagem"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
