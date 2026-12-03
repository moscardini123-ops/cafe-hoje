"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { dataBR, type Contagem } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

export function Contagens() {
  const { supabase, itens, carregando, localId, localNome, consolidado } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const router = useRouter();
  const [lista, setLista] = useState<Contagem[]>([]);
  const [escolhendo, setEscolhendo] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [abrindo, setAbrindo] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!localId) return;
      const { data } = await supabase.from("contagens").select("*").eq("local_id", localId).order("iniciada_em", { ascending: false }).limit(30);
      if (vivo) setLista((data ?? []) as Contagem[]);
    })();
    return () => { vivo = false; };
  }, [supabase, localId]);

  const semanais = itens.filter((i) => i.ativo && i.contar_semanal);
  const aberta = lista.find((c) => !c.finalizada_em);

  async function abrir(ids: string[] | null) {
    setAbrindo(true);
    const { data, error } = await supabase.rpc("abrir_contagem", { p_insumos: ids, p_observacao: ids ? "contagem escolhida" : "contagem semanal", p_local: localId });
    setAbrindo(false);
    if (error) return avisar(error.message, true);
    router.push(`/estoque/contagem/${data}`);
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (consolidado) return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-4 text-sm">
      <p className="font-medium">Escolha uma unidade no topo da tela</p>
      <p className="text-muted">A visão &ldquo;Todas as unidades&rdquo; é só para consultar. Para lançar, selecione a Casa (ou o Café Córrego, para o Empório).</p>
    </div>
  );

  return (
    <div className="max-w-2xl">
      <header className="mb-4 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div><h1 className="text-xl font-semibold">Contagem de estoque</h1>{localNome && <p className="text-xs text-muted">Unidade: {localNome}</p>}</div>
      </header>
      <p className="mb-3 text-sm text-muted">Conte o que tem na prateleira e compare com o sistema. Toda diferença fica registrada como ajuste.</p>
      <p className="mb-3 rounded-lg bg-accent/20 px-3 py-2 text-sm">Primeira vez usando o sistema? Faça antes o <Link href="/estoque/inventario" className="font-medium underline">inventário inicial</Link>, que registra quantidade, preço e validade de tudo. A contagem serve para as conferências semanais depois disso.</p>
      {Aviso}

      {aberta ? (
        <div className="mb-4 rounded-xl border border-primary bg-primary/5 p-3">
          <p className="font-medium">Há uma contagem em andamento desde {dataBR(aberta.iniciada_em, true)}.</p>
          <Link href={`/estoque/contagem/${aberta.id}`} className="botao-primario mt-2">Continuar contagem</Link>
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap gap-2">
          <button className="botao-primario" onClick={() => abrir(null)} disabled={abrindo || semanais.length === 0}>
            Contagem semanal ({semanais.length} {semanais.length === 1 ? "item" : "itens"})
          </button>
          <button className="botao-secundario" onClick={() => setEscolhendo(!escolhendo)}>Escolher itens…</button>
        </div>
      )}
      {semanais.length === 0 && !aberta && (
        <p className="mb-3 text-xs text-muted">Nenhum insumo marcado como &ldquo;contagem semanal&rdquo;. Marque os itens caros no cadastro de insumos.</p>
      )}

      {escolhendo && !aberta && (
        <div className="mb-4 rounded-xl border border-border bg-card p-3">
          <ul className="grid gap-1 sm:grid-cols-2">
            {itens.filter((i) => i.ativo).map((i) => (
              <li key={i.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={selecionados.has(i.id)} onChange={(e) => {
                    const s = new Set(selecionados); if (e.target.checked) s.add(i.id); else s.delete(i.id); setSelecionados(s);
                  }} />
                  {i.nome}
                </label>
              </li>
            ))}
          </ul>
          <button className="botao-primario mt-3" disabled={selecionados.size === 0 || abrindo} onClick={() => abrir([...selecionados])}>
            Iniciar contagem de {selecionados.size} {selecionados.size === 1 ? "item" : "itens"}
          </button>
        </div>
      )}

      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Contagens anteriores</h2>
      {lista.filter((c) => c.finalizada_em).length === 0 ? <p className="text-sm text-muted">Nenhuma contagem finalizada.</p> : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
          {lista.filter((c) => c.finalizada_em).map((c) => (
            <li key={c.id}>
              <Link href={`/estoque/contagem/${c.id}`} className="flex items-center justify-between px-3 py-2 hover:bg-background">
                <span>{dataBR(c.iniciada_em, true)}{c.observacao ? ` · ${c.observacao}` : ""}</span>
                <span className="text-xs text-muted">ver</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
