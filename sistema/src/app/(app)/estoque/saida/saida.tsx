"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { SeletorInsumo } from "@/components/seletor-insumo";
import { EditorInsumo } from "@/components/editor-insumo";
import { MOTIVOS, MOTIVOS_SAIDA, numeroBR, qtd, type ItemEstoque, type MotivoSaida } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

export function Saida() {
  const { supabase, itens, codigos, carregando, gestor, recarregar, localId, localNome, consolidado } = useEstoque();
  const [criando, setCriando] = useState<{ nome: string; codigo?: string } | null>(null);
  const { avisar, Aviso } = useAviso();
  const router = useRouter();
  const [insumo, setInsumo] = useState<ItemEstoque | null>(null);
  const [quantidade, setQuantidade] = useState("");
  const [motivo, setMotivo] = useState<MotivoSaida>("producao");
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [ultimos, setUltimos] = useState<string[]>([]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const q = numeroBR(quantidade);
    if (!insumo) return avisar("Escolha o insumo.", true);
    if (isNaN(q) || q <= 0) return avisar("Informe a quantidade.", true);
    if (motivo === "outro" && !obs.trim()) return avisar("Para \"Outro\", escreva o motivo.", true);
    setSalvando(true);
    const { data, error } = await supabase.rpc("registrar_saida", { p_insumo: insumo.id, p_quantidade: q, p_motivo: motivo, p_observacao: obs, p_local: localId });
    setSalvando(false);
    if (error) return avisar(error.message, true);
    const faltou = Number(data ?? 0);
    const texto = `${qtd(q, insumo.unidade)} de ${insumo.nome} (${MOTIVOS[motivo].rotulo.toLowerCase()})`;
    setUltimos((u) => [texto, ...u].slice(0, 5));
    if (faltou > 0) avisar(`Registrado, mas o sistema só tinha ${qtd(q - faltou, insumo.unidade)}. Faltaram ${qtd(faltou, insumo.unidade)}: vale conferir o estoque desse item.`, true);
    else avisar("Saída registrada.");
    setInsumo(null); setQuantidade(""); setObs("");
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;
  if (consolidado) return (
    <div className="max-w-lg rounded-2xl border border-border bg-card p-4 text-sm">
      <p className="font-medium">Escolha uma unidade no topo da tela</p>
      <p className="text-muted">A visão &ldquo;Todas as unidades&rdquo; é só para consultar. Para lançar, selecione a Casa (ou o Café Córrego, para o Empório).</p>
    </div>
  );

  return (
    <div className="max-w-lg">
      <header className="mb-4 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div><h1 className="text-xl font-semibold">Saída do estoque</h1>{localNome && <p className="text-xs text-muted">Unidade: {localNome}</p>}</div>
      </header>
      <p className="mb-3 text-sm text-muted">Tudo que sai sem ser venda precisa de motivo. É aqui que o dinheiro costuma sumir.</p>
      {Aviso}
      <form onSubmit={salvar} className="space-y-4 rounded-2xl border border-border bg-card p-4">
        <div className="grid grid-cols-3 gap-2">
          {MOTIVOS_SAIDA.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMotivo(m)}
              className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center text-sm leading-tight ${motivo === m ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-background"}`}
            >
              <Icone nome={MOTIVOS[m].icone} className="h-6 w-6" />
              {MOTIVOS[m].rotulo}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Insumo</span>
          <SeletorInsumo itens={itens} codigos={codigos} valor={insumo} aoEscolher={(i) => setInsumo(i)} aoCriar={gestor ? (nome, codigo) => setCriando({ nome, codigo }) : undefined} />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Quantidade {insumo && <span className="text-muted">({insumo.unidade})</span>}</span>
          <input className="campo text-lg" inputMode="decimal" placeholder="0" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
          <span className="flex flex-wrap gap-1 pt-1">
            {["0,5", "1", "2", "5", "10"].map((v) => (
              <button key={v} type="button" className="rounded-full border border-border px-3 py-1 text-xs hover:bg-background" onClick={() => setQuantidade(v)}>{v}{insumo ? ` ${insumo.unidade}` : ""}</button>
            ))}
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Observação {motivo !== "outro" && <span className="text-muted">(opcional)</span>}</span>
          <input className="campo" placeholder={motivo === "desperdicio" ? "ex.: venceu, caiu, errou o pedido" : ""} value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>

        <div className="flex items-center gap-2">
          <button className="botao-primario flex-1 !py-3 text-base" disabled={salvando}>{salvando ? "Registrando…" : "Registrar saída"}</button>
          <button type="button" className="botao-secundario" onClick={() => router.push("/estoque")}>Concluir</button>
        </div>
      </form>

      {ultimos.length > 0 && (
        <div className="mt-4 rounded-xl border border-border bg-card p-3 text-sm">
          <p className="mb-1 font-medium">Registrado agora</p>
          <ul className="space-y-0.5 text-muted">{ultimos.map((u, i) => <li key={i}>{u}</li>)}</ul>
        </div>
      )}

      {criando !== null && (
        <EditorInsumo
          insumo={null}
          simples
          nomeInicial={criando.nome}
          codigoInicial={criando.codigo}
          categorias={[...new Set(itens.map((i) => i.categoria))].sort()}
          localizacoes={[...new Set(itens.map((i) => i.localizacao).filter(Boolean))].sort()}
          aoFechar={() => setCriando(null)}
          aoSalvo={async (id) => { setCriando(null); await recarregar(); const { data } = await supabase.from("v_estoque").select("*").eq("id", id).single(); if (data) setInsumo({ ...(data as ItemEstoque), saldo: 0, custo_medio: 0 } as ItemEstoque); }}
          avisar={avisar}
        />
      )}
    </div>
  );
}
