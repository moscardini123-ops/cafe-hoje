"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icone } from "@/components/icone";
import { brl, dataBR, diasAte, emEmbalagens, embalagemTexto, MOTIVOS, qtd, type Lote, type Movimento } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

export function DetalheInsumo({ id }: { id: string }) {
  const { supabase, itens, fornecedores, carregando, localId, localNome } = useEstoque();
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [movs, setMovs] = useState<Movimento[]>([]);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const item = itens.find((i) => i.id === id);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [l, m, p] = await Promise.all([
        supabase.from("lotes").select("*").eq("insumo_id", id).eq("local_id", localId ?? "").gt("quantidade_atual", 0).order("validade", { ascending: true, nullsFirst: false }).order("recebido_em"),
        supabase.from("movimentos").select("*").eq("insumo_id", id).eq("local_id", localId ?? "").order("criado_em", { ascending: false }).limit(50),
        supabase.from("perfis").select("id, nome"),
      ]);
      if (!vivo) return;
      setLotes(((l.data ?? []) as Lote[]).map((x) => ({ ...x, quantidade_atual: Number(x.quantidade_atual), quantidade_inicial: Number(x.quantidade_inicial), custo_unitario: Number(x.custo_unitario) })));
      setMovs(((m.data ?? []) as Movimento[]).map((x) => ({ ...x, quantidade: Number(x.quantidade), custo_unitario: Number(x.custo_unitario) })));
      setNomes(Object.fromEntries(((p.data ?? []) as { id: string; nome: string }[]).map((x) => [x.id, x.nome])));
    })();
    return () => { vivo = false; };
  }, [supabase, id, itens, localId]);

  async function abrirFoto(caminho: string) {
    const { data, error } = await supabase.storage.from("notas").createSignedUrl(caminho, 300);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
    else alert(error?.message ?? "Não consegui abrir a foto.");
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (!item) return <p className="text-muted">Insumo não encontrado. <Link href="/estoque" className="text-primary underline">Voltar</Link></p>;

  const fornNome = (fid: string | null) => fornecedores.find((f) => f.id === fid)?.nome ?? "";

  return (
    <div className="max-w-3xl">
      <header className="mb-4 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div className="mr-auto">
          <h1 className="text-xl font-semibold">{item.nome}</h1>
          <p className="text-xs text-muted">{item.categoria} · controle em {item.unidade}{localNome ? ` · ${localNome}` : ""}</p>
        </div>
        <Link href="/estoque/entrada" className="botao-primario"><Icone nome="entrada" className="h-4 w-4" />Entrada</Link>
        <Link href="/estoque/saida" className="botao-secundario"><Icone nome="saida" className="h-4 w-4" />Saída</Link>
      </header>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Dado rotulo="Em estoque" valor={emEmbalagens(item.saldo, item) ?? qtd(item.saldo, item.unidade)} alerta={item.abaixo_minimo} sub={`${emEmbalagens(item.saldo, item) ? qtd(item.saldo, item.unidade) + " · " : ""}mínimo ${qtd(item.estoque_minimo, item.unidade)}`} />
        <Dado rotulo={embalagemTexto(item) ? `Custo da ${embalagemTexto(item)}` : "Custo médio"} valor={item.custo_medio > 0 ? brl(item.custo_medio * (embalagemTexto(item) ? item.embalagem_qtd! : 1)) : "—"} sub={item.custo_medio > 0 && embalagemTexto(item) ? `${brl(item.custo_medio)} por ${item.unidade}` : item.ultimo_custo ? `última compra ${brl(item.ultimo_custo)}` : ""} />
        <Dado rotulo="Valor parado" valor={brl(item.valor_estoque)} />
        <Dado rotulo="Consumo (28 dias)" valor={item.consumo_diario > 0 ? `${qtd(item.consumo_diario, item.unidade)}/dia` : "—"} sub={item.dias_cobertura !== null ? `dura ~${item.dias_cobertura} dias` : "sem histórico"} />
      </div>

      <section className="mb-5">
        <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Lotes em estoque (o primeiro sai primeiro)</h2>
        {lotes.length === 0 ? <p className="text-sm text-muted">Nenhum lote com saldo.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
            {lotes.map((l, i) => {
              const d = diasAte(l.validade);
              return (
                <li key={l.id} className="flex items-center gap-3 px-3 py-2">
                  <span className={`etiqueta ${i === 0 ? "bg-primary text-primary-foreground" : "bg-border text-muted"}`}>{i === 0 ? "usar 1º" : `${i + 1}º`}</span>
                  <div className="min-w-0 flex-1">
                    <p>{qtd(l.quantidade_atual, item.unidade)} <span className="text-muted">de {qtd(l.quantidade_inicial, item.unidade)}</span> · {brl(l.custo_unitario)}/{item.unidade}</p>
                    <p className="text-xs text-muted">
                      entrada {dataBR(l.recebido_em)}{fornNome(l.fornecedor_id) ? ` · ${fornNome(l.fornecedor_id)}` : ""}{l.nota ? ` · ${l.nota}` : ""}
                      {l.nota_foto && <button className="ml-1 text-primary hover:underline" onClick={() => abrirFoto(l.nota_foto!)}>ver nota</button>}
                    </p>
                  </div>
                  {l.validade && (
                    <span className={`etiqueta ${d !== null && d < 0 ? "bg-danger/10 text-danger" : d !== null && d <= 7 ? "bg-accent/30" : "bg-border text-muted"}`}>
                      {d !== null && d < 0 ? `venceu ${dataBR(l.validade)}` : `vence ${dataBR(l.validade)}`}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Últimos movimentos</h2>
        {movs.length === 0 ? <p className="text-sm text-muted">Nenhum movimento ainda.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
            {movs.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${m.tipo === "entrada" ? "bg-success/10 text-success" : m.motivo === "desperdicio" ? "bg-danger/10 text-danger" : "bg-border/60 text-muted"}`}><Icone nome={MOTIVOS[m.motivo].icone} className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p>{MOTIVOS[m.motivo].rotulo}{m.observacao ? <span className="text-muted"> · {m.observacao}</span> : ""}</p>
                  <p className="text-xs text-muted">{dataBR(m.criado_em, true)}{m.criado_por && nomes[m.criado_por] ? ` · ${nomes[m.criado_por]}` : ""}</p>
                </div>
                <p className={`font-medium ${m.tipo === "entrada" ? "text-success" : "text-danger"}`}>{m.tipo === "entrada" ? "+" : "−"}{qtd(m.quantidade, item.unidade)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Dado({ rotulo, valor, sub, alerta }: { rotulo: string; valor: string; sub?: string; alerta?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? "border-danger/40 bg-danger/5" : "border-border bg-card"}`}>
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-semibold ${alerta ? "text-danger" : ""}`}>{valor}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}
