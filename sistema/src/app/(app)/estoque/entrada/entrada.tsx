"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useAviso } from "@/components/aviso";
import { Icone } from "@/components/icone";
import { SeletorInsumo } from "@/components/seletor-insumo";
import { EditorInsumo } from "@/components/editor-insumo";
import { brl, embalagemTexto, numeroBR, qtd, type CodigoBarras, type ItemEstoque } from "@/lib/tipos";
import { useEstoque } from "../use-estoque";

const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = (n: number) => { const d = new Date(hojeISO() + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export function Entrada() {
  const { supabase, itens, fornecedores, codigos, carregando, gestor, recarregar, localId, localNome, consolidado } = useEstoque();
  const [embalagem, setEmbalagem] = useState<number | null>(null);
  const [criando, setCriando] = useState<{ nome: string; codigo?: string } | null>(null);
  const { avisar, Aviso } = useAviso();
  const router = useRouter();
  const [insumo, setInsumo] = useState<ItemEstoque | null>(null);
  const [quantidade, setQuantidade] = useState("");
  const [modoCusto, setModoCusto] = useState<"total" | "unitario" | "embalagem">("total");
  const [pacotes, setPacotes] = useState("");
  const [custo, setCusto] = useState("");
  const [validade, setValidade] = useState("");
  const [fornecedor, setFornecedor] = useState("");
  const [nota, setNota] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [ultimos, setUltimos] = useState<string[]>([]);
  const params = useSearchParams();
  const notaId = params.get("nota");
  const [notaPendente, setNotaPendente] = useState<{ foto: string; url: string; observacao: string } | null>(null);

  useEffect(() => {
    if (!notaId) return;
    let vivo = true;
    (async () => {
      const { data } = await supabase.from("notas_pendentes").select("foto, observacao").eq("id", notaId).maybeSingle();
      if (!data || !vivo) return;
      const d = data as { foto: string; observacao: string };
      const { data: u } = await supabase.storage.from("notas").createSignedUrl(d.foto, 3600);
      if (vivo) { setNotaPendente({ foto: d.foto, url: u?.signedUrl ?? "", observacao: d.observacao }); if (d.observacao) setNota(d.observacao); }
    })();
    return () => { vivo = false; };
  }, [supabase, notaId]);

  async function concluirNota() {
    if (notaId) {
      const { data: auth } = await supabase.auth.getUser();
      await supabase.from("notas_pendentes").update({ processada_em: new Date().toISOString(), processada_por: auth.user?.id ?? null }).eq("id", notaId);
    }
    router.push(notaId ? "/estoque/notas" : "/estoque");
  }

  const q = numeroBR(quantidade);
  const c = numeroBR(custo);
  const tamEmb = embalagem ?? (insumo?.embalagem_qtd && embalagemTexto(insumo) ? insumo.embalagem_qtd : null);
  const custoUnitario = !isNaN(q) && q > 0 && !isNaN(c) ? (modoCusto === "total" ? c / q : modoCusto === "embalagem" && tamEmb ? c / tamEmb : c) : NaN;

  function escolher(i: ItemEstoque | null, cod?: CodigoBarras) {
    setInsumo(i);
    const emb = cod?.embalagem_qtd ?? (i?.embalagem_qtd && i && embalagemTexto(i) ? i.embalagem_qtd : null);
    setEmbalagem(emb);
    setPacotes("");
    if (i && cod?.embalagem_qtd) { setQuantidade(String(cod.embalagem_qtd).replace(".", ",")); setPacotes("1"); }
    if (i) {
      if (i.validade_padrao_dias) setValidade(somaDias(i.validade_padrao_dias));
      if (i.ultimo_custo && !custo) {
        if (emb) { setModoCusto("embalagem"); setCusto((i.ultimo_custo * emb).toFixed(2).replace(".", ",")); }
        else { setModoCusto("unitario"); setCusto(i.ultimo_custo.toFixed(2).replace(".", ",")); }
      }
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!insumo) return avisar("Escolha o insumo.", true);
    if (isNaN(q) || q <= 0) return avisar("Informe a quantidade.", true);
    if (isNaN(custoUnitario)) return avisar("Informe o custo (pode ser o total da nota ou por unidade).", true);
    setSalvando(true);
    try {
      let caminhoFoto: string | null = notaPendente?.foto ?? null;
      if (foto) {
        const ext = (foto.name.split(".").pop() || "jpg").toLowerCase();
        caminhoFoto = `${hojeISO()}/${crypto.randomUUID()}.${ext}`;
        const up = await supabase.storage.from("notas").upload(caminhoFoto, foto, { contentType: foto.type || undefined });
        if (up.error) throw new Error("Não consegui enviar a foto: " + up.error.message);
      }
      const { error } = await supabase.rpc("registrar_entrada", {
        p_insumo: insumo.id,
        p_quantidade: q,
        p_custo_unitario: Number(custoUnitario.toFixed(4)),
        p_validade: validade || null,
        p_fornecedor: fornecedor || null,
        p_nota: nota,
        p_nota_foto: caminhoFoto,
        p_local: localId,
      });
      if (error) throw error;
      setUltimos((u) => [`${qtd(q, insumo.unidade)} de ${insumo.nome} por ${brl(c)}${modoCusto === "unitario" ? ` cada` : ""}`, ...u].slice(0, 5));
      avisar(`Entrada registrada: ${qtd(q, insumo.unidade)} de ${insumo.nome}.`);
      // Mantém fornecedor e nota (mesma compra), limpa o resto para o próximo item
      setInsumo(null); setEmbalagem(null); setPacotes(""); setQuantidade(""); setCusto(""); setValidade(""); setFoto(null); setModoCusto("total");
    } catch (err) {
      avisar(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSalvando(false);
    }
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
        <div><h1 className="text-xl font-semibold">Entrada no estoque</h1>{localNome && <p className="text-xs text-muted">Unidade: {localNome}</p>}</div>
      </header>
      {Aviso}
      {notaPendente && (
        <a href={notaPendente.url} target="_blank" rel="noreferrer" className="mb-3 flex items-center gap-3 rounded-xl border border-border bg-card p-2 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={notaPendente.url} alt="Nota" className="h-20 w-20 rounded-lg object-cover" />
          <span>Nota da Caixa de notas{notaPendente.observacao ? `: ${notaPendente.observacao}` : ""}. Toque para abrir grande. Cada item lançado fica com esta foto anexada. Ao terminar, toque em &ldquo;Concluir&rdquo;.</span>
        </a>
      )}
      <form onSubmit={salvar} className="space-y-4 rounded-2xl border border-border bg-card p-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Insumo</span>
          <SeletorInsumo itens={itens} codigos={codigos} valor={insumo} aoEscolher={escolher} autoFocus aoCriar={gestor ? (nome, codigo) => setCriando({ nome, codigo }) : undefined} />
        </label>

        {tamEmb && insumo && (
          <label className="block space-y-1">
            <span className="text-sm font-medium">Quantas {insumo.embalagem_nome ? insumo.embalagem_nome + "s" : "embalagens"}? <span className="text-muted">({embalagemTexto(insumo) ?? `${qtd(tamEmb, insumo.unidade)} cada`})</span></span>
            <input className="campo text-lg" inputMode="decimal" placeholder="0" value={pacotes} onChange={(e) => { setPacotes(e.target.value); const n = numeroBR(e.target.value); if (!isNaN(n)) setQuantidade(String(+(n * tamEmb).toFixed(3)).replace(".", ",")); }} />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-sm font-medium">{tamEmb ? "Total" : "Quantidade"} {insumo && <span className="text-muted">({insumo.unidade})</span>}</span>
            <input className="campo text-lg" inputMode="decimal" placeholder="0" value={quantidade} onChange={(e) => { setQuantidade(e.target.value); setPacotes(""); }} />
          </label>
          <label className="space-y-1">
            <span className="flex items-center justify-between text-sm font-medium">
              Custo
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => setModoCusto(modoCusto === "total" ? (tamEmb ? "embalagem" : "unitario") : modoCusto === "embalagem" ? "unitario" : "total")}>
                {modoCusto === "total" ? "total da nota" : modoCusto === "embalagem" ? `por ${insumo?.embalagem_nome || "embalagem"}` : `por ${insumo?.unidade ?? "unidade"}`} ⇄
              </button>
            </span>
            <input className="campo text-lg" inputMode="decimal" placeholder="R$ 0,00" value={custo} onChange={(e) => setCusto(e.target.value)} />
          </label>
        </div>
        {!isNaN(custoUnitario) && insumo && (
          <p className="text-sm text-muted">
            = {brl(custoUnitario)} por {insumo.unidade}
            {insumo.ultimo_custo ? ` (última compra: ${brl(insumo.ultimo_custo)})` : ""}
            {insumo.ultimo_custo && custoUnitario > insumo.ultimo_custo * 1.1 && <span className="ml-1 text-danger">· subiu mais de 10%</span>}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-sm font-medium">Validade <span className="text-muted">(se tiver)</span></span>
            <input className="campo" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-sm font-medium">Fornecedor</span>
            <select className="campo" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}>
              <option value="">—</option>
              {fornecedores.filter((f) => f.ativo).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-sm font-medium">Nota / observação</span>
            <input className="campo" placeholder="nº da nota, cupom…" value={nota} onChange={(e) => setNota(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-sm font-medium">Foto da nota</span>
            <input className="campo !py-1.5 text-sm" type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button className="botao-primario flex-1 !py-3 text-base" disabled={salvando}>{salvando ? "Registrando…" : "Registrar entrada"}</button>
          <button type="button" className="botao-secundario" onClick={concluirNota}>Concluir</button>
        </div>
      </form>

      {ultimos.length > 0 && (
        <div className="mt-4 rounded-xl border border-border bg-card p-3 text-sm">
          <p className="mb-1 font-medium">Registrado agora</p>
          <ul className="list-disc pl-5 text-muted">{ultimos.map((u, i) => <li key={i}>{u}</li>)}</ul>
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
          aoSalvo={async (id) => { setCriando(null); await recarregar(); const { data } = await supabase.from("v_estoque").select("*").eq("id", id).single(); if (data) escolher({ ...(data as ItemEstoque), saldo: 0, custo_medio: 0 } as ItemEstoque); }}
          avisar={avisar}
        />
      )}
    </div>
  );
}
