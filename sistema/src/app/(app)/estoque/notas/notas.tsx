"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { dataBR } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

interface Nota { id: string; local_id: string; foto: string; observacao: string; enviada_por: string | null; enviada_em: string; processada_em: string | null }

const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Quem recebe a compra só fotografa a nota. Quem cuida do estoque lança depois, de onde estiver. */
export function CaixaDeNotas() {
  const { supabase, gestor, carregando, localId, localNome, consolidado } = useEstoque();
  const { avisar, Aviso } = useAviso();
  const [notas, setNotas] = useState<Nota[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [verProcessadas, setVerProcessadas] = useState(false);

  const carregar = useCallback(async () => {
    let q = supabase.from("notas_pendentes").select("*").order("enviada_em", { ascending: false }).limit(60);
    if (!consolidado && localId) q = q.eq("local_id", localId);
    const [{ data }, { data: p }] = await Promise.all([q, supabase.from("perfis").select("id, nome")]);
    const lista = (data ?? []) as Nota[];
    setNotas(lista);
    setNomes(Object.fromEntries(((p ?? []) as { id: string; nome: string }[]).map((x) => [x.id, x.nome])));
    const pendentes = lista.filter((n) => !urls[n.id]);
    if (pendentes.length) {
      const { data: assinadas } = await supabase.storage.from("notas").createSignedUrls(pendentes.map((n) => n.foto), 3600);
      if (assinadas) setUrls((u) => ({ ...u, ...Object.fromEntries(pendentes.map((n, k) => [n.id, assinadas[k]?.signedUrl ?? ""])) }));
    }
  }, [supabase, localId, consolidado, urls]);

  useEffect(() => {
    let vivo = true;
    (async () => { if (vivo) await carregar(); })();
    const canal = supabase.channel("notas-pendentes").on("postgres_changes", { event: "*", schema: "public", table: "notas_pendentes" }, () => carregar()).subscribe();
    return () => { vivo = false; supabase.removeChannel(canal); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, localId, consolidado]);

  async function enviar(arquivo: File) {
    if (!localId) return avisar("Escolha a unidade no topo antes de enviar.", true);
    setEnviando(true);
    try {
      const ext = (arquivo.name.split(".").pop() || "jpg").toLowerCase();
      const caminho = `${hojeISO()}/caixa-${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from("notas").upload(caminho, arquivo, { contentType: arquivo.type || undefined });
      if (up.error) throw new Error(up.error.message);
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase.from("notas_pendentes").insert({ local_id: localId, foto: caminho, observacao: obs.trim(), enviada_por: auth.user?.id ?? null });
      if (error) throw new Error(error.message);
      setObs("");
      avisar("Nota enviada. Pode guardar a compra.");
      carregar();
    } catch (e) {
      avisar(e instanceof Error ? e.message : String(e), true);
    } finally { setEnviando(false); }
  }

  async function marcar(n: Nota, processada: boolean) {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("notas_pendentes").update({ processada_em: processada ? new Date().toISOString() : null, processada_por: processada ? auth.user?.id ?? null : null }).eq("id", n.id);
    if (error) avisar(error.message, true); else carregar();
  }

  if (carregando) return <p className="text-muted">Carregando…</p>;

  const abertas = notas.filter((n) => !n.processada_em);
  const fechadas = notas.filter((n) => n.processada_em);

  return (
    <div className="max-w-2xl">
      {Aviso}
      <header className="mb-3 flex items-center gap-2">
        <Link href="/estoque" className="botao-secundario !px-2" aria-label="Voltar"><Icone nome="voltar" /></Link>
        <div>
          <h1 className="text-xl font-semibold">Caixa de notas{localNome ? <span className="text-muted"> · {localNome}</span> : ""}</h1>
          <p className="text-xs text-muted">Chegou compra? Tire a foto da nota e pronto. Quem cuida do estoque lança depois, de onde estiver.</p>
        </div>
      </header>

      {!consolidado && (
        <div className="mb-4 rounded-2xl border border-border bg-card p-4">
          <input className="campo mb-2" placeholder="Observação (opcional): de onde veio, o que é" value={obs} onChange={(e) => setObs(e.target.value)} />
          <label className={`flex min-h-[72px] cursor-pointer items-center justify-center gap-3 rounded-xl bg-primary text-lg font-semibold text-primary-foreground ${enviando ? "opacity-60" : ""}`}>
            <input type="file" accept="image/*,application/pdf" capture="environment" className="hidden" disabled={enviando} onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ""; }} />
            <Icone nome="camera" className="h-7 w-7" />{enviando ? "Enviando…" : "Fotografar nota"}
          </label>
        </div>
      )}

      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Para lançar ({abertas.length})</h2>
      {abertas.length === 0 ? <p className="mb-4 text-sm text-muted">Nenhuma nota esperando.</p> : (
        <ul className="mb-4 grid gap-2 sm:grid-cols-2">
          {abertas.map((n) => (
            <li key={n.id} className="overflow-hidden rounded-xl border border-border bg-card">
              {urls[n.id] ? (
                <a href={urls[n.id]} target="_blank" rel="noreferrer" className="block aspect-[4/3] bg-background">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urls[n.id]} alt="Nota" className="h-full w-full object-cover" />
                </a>
              ) : <div className="aspect-[4/3] animate-pulse bg-background" />}
              <div className="p-3 text-sm">
                <p className="text-xs text-muted">{dataBR(n.enviada_em, true)}{n.enviada_por && nomes[n.enviada_por] ? ` · ${nomes[n.enviada_por]}` : ""}</p>
                {n.observacao && <p className="mt-0.5">{n.observacao}</p>}
                {gestor && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Link href={`/estoque/entrada?nota=${n.id}`} className="botao-primario !min-h-9 text-xs"><Icone nome="entrada" className="h-4 w-4" />Lançar entrada</Link>
                    <Link href={`/estoque/lista?nota=${n.id}`} className="botao-secundario !min-h-9 text-xs">Lançar por lista</Link>
                    <button className="botao-secundario !min-h-9 text-xs" onClick={() => marcar(n, true)}>Concluída</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {fechadas.length > 0 && (
        <>
          <button className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted underline" onClick={() => setVerProcessadas(!verProcessadas)}>
            {verProcessadas ? "Ocultar" : "Mostrar"} lançadas ({fechadas.length})
          </button>
          {verProcessadas && (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
              {fechadas.map((n) => (
                <li key={n.id} className="flex items-center gap-2 px-3 py-2">
                  <a href={urls[n.id]} target="_blank" rel="noreferrer" className="text-primary underline">foto</a>
                  <span className="min-w-0 flex-1 truncate text-muted">{dataBR(n.enviada_em, true)}{n.observacao ? ` · ${n.observacao}` : ""}</span>
                  {gestor && <button className="text-xs text-muted hover:underline" onClick={() => marcar(n, false)}>reabrir</button>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
