"use client";

import { useMemo, useState } from "react";
import { criarClienteNavegador } from "@/lib/supabase/client";
import { LeitorCodigo } from "@/components/leitor-codigo";
import { Icone } from "@/components/icone";
import { numeroBR, tamanhoBonito, TIPOS_INSUMO, UNIDADES, type CodigoBarras, type Insumo, type TipoInsumo, type Unidade } from "@/lib/tipos";

type Dados = Omit<Insumo, "id" | "ativo" | "ultimo_custo">;

type Cod = { codigo: string; marca: string; embalagem: string };

interface Props {
  insumo: Insumo | null;              // null = novo
  categorias: string[];               // sugestões
  localizacoes?: string[];
  codigosExistentes?: CodigoBarras[]; // códigos já cadastrados deste insumo
  nomeInicial?: string;
  categoriaInicial?: string;
  codigoInicial?: string;
  embalagemInicial?: { nome: string; tamanho: number; unidade: Unidade }; // vindo de uma linha "lata 300 g"
  simples?: boolean;                  // modo rápido (bipe no inventário): só o essencial, resto em "mais opções"
  aoFechar: () => void;
  aoSalvo: (id: string, dados: Dados) => void;
  avisar: (m: string, erro?: boolean) => void;
}

/** Janela de criar/editar insumo. Usada no cadastro, no inventário, na contagem e nas buscas. */
export function EditorInsumo({ insumo, categorias, localizacoes = [], codigosExistentes = [], nomeInicial, categoriaInicial, codigoInicial, embalagemInicial, simples = false, aoFechar, aoSalvo, avisar }: Props) {
  const [lendo, setLendo] = useState(false);
  const [maisOpcoes, setMaisOpcoes] = useState(!simples);
  const [cods, setCods] = useState<Cod[]>(() => {
    const base = codigosExistentes.map((c) => ({ codigo: c.codigo, marca: c.marca, embalagem: c.embalagem_qtd == null ? "" : String(c.embalagem_qtd).replace(".", ",") }));
    return codigoInicial && !base.some((c) => c.codigo === codigoInicial) ? [...base, { codigo: codigoInicial, marca: "", embalagem: "" }] : base;
  });
  const [novoCod, setNovoCod] = useState("");
  const supabase = useMemo(() => criarClienteNavegador(), []);
  const [f, setF] = useState({
    nome: insumo?.nome ?? nomeInicial ?? "",
    marca: insumo?.marca ?? "",
    tipo: (insumo?.tipo ?? "producao") as TipoInsumo,
    localizacao: insumo?.localizacao ?? localizacoes[0] ?? "",
    categoria: insumo?.categoria ?? categoriaInicial ?? categorias[0] ?? "Geral",
    embNome: insumo?.embalagem_nome || embalagemInicial?.nome || "",
    embTam: insumo?.embalagem_qtd
      ? (insumo.unidade === "kg" && insumo.embalagem_qtd < 1 ? String(Math.round(insumo.embalagem_qtd * 1000)) : insumo.unidade === "l" && insumo.embalagem_qtd < 1 ? String(Math.round(insumo.embalagem_qtd * 1000)) : String(insumo.embalagem_qtd).replace(".", ","))
      : embalagemInicial ? String(embalagemInicial.tamanho).replace(".", ",") : "",
    embUn: (insumo?.embalagem_qtd
      ? (insumo.unidade === "kg" && insumo.embalagem_qtd < 1 ? "g" : insumo.unidade === "l" && insumo.embalagem_qtd < 1 ? "ml" : insumo.unidade)
      : embalagemInicial?.unidade ?? (insumo?.unidade ?? "un")) as Unidade,
    preco: "",  // preço da embalagem (ou por unidade, se contado por peça)
    unidade: (insumo?.unidade ?? "un") as Unidade,
    estoque_minimo: insumo ? String(insumo.estoque_minimo).replace(".", ",") : "",
    contar_semanal: insumo?.contar_semanal ?? false,
    validade_padrao_dias: insumo?.validade_padrao_dias ? String(insumo.validade_padrao_dias) : "",
    observacao: insumo?.observacao ?? "",
  });
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const porPeca = ["un", "pct", "cx"].includes(f.unidade);
  /** Embalagem em unidade de controle (lata de 300 g com controle em kg → 0,3). */
  function fatorEmbalagem(): number | null {
    if (porPeca) return 1;
    const t = numeroBR(f.embTam);
    if (isNaN(t) || t <= 0) return null;
    if (f.embUn === f.unidade) return t;
    if (f.unidade === "kg" && f.embUn === "g") return t / 1000;
    if (f.unidade === "l" && f.embUn === "ml") return t / 1000;
    return null;
  }
  const fator = fatorEmbalagem();
  const precoAtualEmb = insumo?.ultimo_custo ? insumo.ultimo_custo * (insumo.embalagem_qtd && !porPeca ? insumo.embalagem_qtd : 1) : null;

  async function salvar() {
    if (!f.nome.trim()) return avisar("Dê um nome ao insumo.", true);
    if (!porPeca && f.embTam && !fator) return avisar(`Tamanho da embalagem inválido: use ${f.unidade === "kg" ? "g ou kg" : f.unidade === "l" ? "ml ou l" : f.unidade}.`, true);
    const minimo = f.estoque_minimo ? numeroBR(f.estoque_minimo) : 0;
    if (isNaN(minimo) || minimo < 0) return avisar("Estoque mínimo inválido.", true);
    const dados: Dados = {
      nome: f.nome.trim(), marca: f.marca.trim(), tipo: f.tipo, localizacao: f.localizacao.trim(),
      categoria: f.categoria.trim() || "Geral", unidade: f.unidade, estoque_minimo: minimo,
      contar_semanal: f.contar_semanal, validade_padrao_dias: f.validade_padrao_dias ? parseInt(f.validade_padrao_dias, 10) || null : null,
      observacao: f.observacao.trim(),
      embalagem_qtd: porPeca ? 1 : fator, embalagem_nome: porPeca ? "" : f.embNome.trim(),
    };
    setSalvando(true);
    const r = insumo
      ? await supabase.from("insumos").update(dados).eq("id", insumo.id).select("id").single()
      : await supabase.from("insumos").insert(dados).select("id").single();
    setSalvando(false);
    const precoEmb = f.preco ? numeroBR(f.preco) : NaN;
    if (!isNaN(precoEmb) && precoEmb >= 0 && r.data) {
      await supabase.rpc("definir_preco", { p_insumo: r.data.id, p_preco: Number((precoEmb / (fator ?? 1)).toFixed(4)) });
    }
    if (r.error) {
      return avisar(
        /row-level security/i.test(r.error.message) ? "Só administradores e gerentes criam insumos. Peça para alguém com esse acesso."
          : /insumos_codigo_barras_idx|duplicate key/i.test(r.error.message) ? "Já existe um insumo com esse código de barras."
          : r.error.message,
        true,
      );
    }
    // códigos de barras: grava os novos/alterados e remove os tirados
    const id = r.data.id as string;
    const atuais = cods.filter((c) => c.codigo.trim());
    const removidos = codigosExistentes.filter((c) => !atuais.some((a) => a.codigo === c.codigo)).map((c) => c.codigo);
    if (removidos.length) await supabase.from("codigos_barras").delete().in("codigo", removidos);
    if (atuais.length) {
      const up = await supabase.from("codigos_barras").upsert(
        atuais.map((c) => ({ codigo: c.codigo.trim(), insumo_id: id, marca: c.marca.trim() || dados.marca, embalagem_qtd: c.embalagem ? numeroBR(c.embalagem) || null : null, embalagem_unidade: f.unidade })),
      );
      if (up.error) return avisar(/duplicate|unique/i.test(up.error.message) ? "Um desses códigos já pertence a outro insumo." : up.error.message, true);
    }
    aoSalvo(id, dados);
  }

  function adicionarCodigo(c: string) {
    const codigo = c.trim();
    if (!codigo) return;
    if (cods.some((x) => x.codigo === codigo)) return avisar("Esse código já está na lista.", true);
    setCods((x) => [...x, { codigo, marca: "", embalagem: "" }]);
    setNovoCod("");
  }

  if (lendo) return <LeitorCodigo aoLer={(c) => { adicionarCodigo(c); setLendo(false); }} aoFechar={() => setLendo(false)} />;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onClick={aoFechar}>
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-2xl bg-card shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div>
            <h2 className="text-lg font-semibold">{insumo ? "Editar insumo" : simples ? "Produto novo" : "Novo insumo"}</h2>
            {simples && !insumo && <p className="text-xs text-muted">Só o essencial agora. Depois de criar, você digita quanto tem na prateleira.</p>}
          </div>
          <button className="botao-secundario !px-2" onClick={aoFechar} aria-label="Fechar"><Icone nome="fechar" /></button>
        </div>
        <div className="grid flex-1 gap-3 overflow-y-auto px-5 pb-3 sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2"><span className="text-sm font-medium">Nome</span>
            <input id="ins-nome" className="campo" value={f.nome} onChange={(e) => set("nome", e.target.value)} autoFocus={!insumo} /></label>
          <label className="space-y-1"><span className="text-sm font-medium">Marca <span className="text-muted">(principal)</span></span>
            <input id="ins-marca" className="campo" placeholder="ex.: Campo Belo" value={f.marca} onChange={(e) => set("marca", e.target.value)} /></label>
          <label className="space-y-1"><span className="text-sm font-medium">Onde fica</span>
            <input id="ins-categoria" className="campo" list="categorias-insumo" placeholder="Geladeira, Freezer, Despensa…" value={f.categoria} onChange={(e) => set("categoria", e.target.value)} />
            <datalist id="categorias-insumo">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
            <span className="block text-xs text-muted">Vira a aba do inventário e o bloco da tela de Estoque. Use os lugares que já existem; só crie outro se for um lugar novo de verdade.</span></label>
          <label className="space-y-1"><span className="text-sm font-medium">Como você conta esse item?</span>
            <select id="ins-unidade" className="campo" value={f.unidade} onChange={(e) => set("unidade", e.target.value)}>
              {(Object.keys(UNIDADES) as Unidade[]).map((u) => <option key={u} value={u}>{UNIDADES[u]}</option>)}
            </select>
            <span className="block text-xs text-muted">Farinha em quilo, leite em litro, ovo em unidade, guardanapo em pacote.</span></label>
          {!porPeca && (
            <div className="space-y-1"><span className="text-sm font-medium">Como você compra?</span>
              <div className="flex items-center gap-1">
                <input id="ins-emb-nome" className="campo !w-24" placeholder="lata" value={f.embNome} onChange={(e) => set("embNome", e.target.value)} />
                <span className="text-sm text-muted">de</span>
                <input id="ins-emb-tam" className="campo !w-20" inputMode="decimal" placeholder="300" value={f.embTam} onChange={(e) => set("embTam", e.target.value)} />
                <select id="ins-emb-un" className="campo !w-auto" value={f.embUn} onChange={(e) => set("embUn", e.target.value)}>
                  {(f.unidade === "kg" ? ["g", "kg"] : f.unidade === "l" ? ["ml", "l"] : [f.unidade]).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <span className="block text-xs text-muted">{fator ? `1 ${f.embNome || "embalagem"} = ${tamanhoBonito(fator, f.unidade)}. O estoque mostra em ${f.embNome || "embalagens"} e em ${f.unidade}.` : "Ex.: lata de 300 g, caixa de 1 l, pacote de 5 kg."}</span>
            </div>
          )}
          <label className="space-y-1"><span className="text-sm font-medium">Preço de compra <span className="text-muted">(R$ {porPeca ? `por ${f.unidade}` : `a ${f.embNome || "embalagem"}`}, opcional)</span></span>
            <input id="ins-preco" className="campo" inputMode="decimal" placeholder={precoAtualEmb ? precoAtualEmb.toFixed(2).replace(".", ",") : "0,00"} value={f.preco} onChange={(e) => set("preco", e.target.value)} disabled={!porPeca && !fator} />
            <span className="block text-xs text-muted">{!porPeca && !fator ? "Defina a embalagem antes." : precoAtualEmb ? `hoje: ${precoAtualEmb.toFixed(2).replace(".", ",")}. ` : ""}A próxima compra atualiza sozinho.</span></label>
          {maisOpcoes && (<>
          <label className="space-y-1"><span className="text-sm font-medium">Tipo de item</span>
            <select id="ins-tipo" className="campo" value={f.tipo} onChange={(e) => set("tipo", e.target.value)}>
              {(Object.keys(TIPOS_INSUMO) as TipoInsumo[]).map((t) => <option key={t} value={t}>{TIPOS_INSUMO[t]}</option>)}
            </select></label>
          <label className="space-y-1"><span className="text-sm font-medium">Localização <span className="text-muted">(onde está guardado)</span></span>
            <input id="ins-local" className="campo" list="locais-insumo" placeholder="ex.: Café, Casa, Depósito" value={f.localizacao} onChange={(e) => set("localizacao", e.target.value)} />
            <datalist id="locais-insumo">{localizacoes.map((c) => <option key={c} value={c} />)}</datalist></label>
          <label className="space-y-1"><span className="text-sm font-medium">Estoque mínimo <span className="text-muted">({f.unidade}, opcional)</span></span>
            <input id="ins-minimo" className="campo" inputMode="decimal" value={f.estoque_minimo} onChange={(e) => set("estoque_minimo", e.target.value)} />
            <span className="block text-xs text-muted">Abaixo disso entra na lista de compra.</span></label>
          <label className="space-y-1"><span className="text-sm font-medium">Validade padrão <span className="text-muted">(dias, opcional)</span></span>
            <input id="ins-validade" className="campo" inputMode="numeric" value={f.validade_padrao_dias} onChange={(e) => set("validade_padrao_dias", e.target.value)} />
            <span className="block text-xs text-muted">Só sugere a data na entrada.</span></label>
          </>)}
          <div className="space-y-1 sm:col-span-2">
            <span className="text-sm font-medium">Código de barras</span>
            {cods.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {cods.map((c, k) => (
                  <li key={c.codigo} className="grid grid-cols-[1fr_auto] gap-1 p-2 sm:grid-cols-[1.2fr_1fr_1fr_auto]">
                    <span className="self-center font-mono text-sm">{c.codigo}</span>
                    <input className="campo !py-1 text-sm sm:col-start-2" placeholder="marca (opcional)" value={c.marca} onChange={(e) => setCods((x) => x.map((y, j) => (j === k ? { ...y, marca: e.target.value } : y)))} />
                    <input className="campo !py-1 text-sm" inputMode="decimal" placeholder={`quanto vem no pacote, em ${f.unidade} (opcional)`} value={c.embalagem} onChange={(e) => setCods((x) => x.map((y, j) => (j === k ? { ...y, embalagem: e.target.value } : y)))} />
                    <button type="button" className="botao-perigo !px-2 !py-1 text-xs" onClick={() => setCods((x) => x.filter((_, j) => j !== k))}>✕</button>
                  </li>
                ))}
              </ul>
            )}
            <span className="flex gap-1">
              <input id="ins-codigo" className="campo" inputMode="numeric" placeholder="bipe ou digite o código" value={novoCod} onChange={(e) => setNovoCod(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionarCodigo(novoCod); } }} />
              <button type="button" className="botao-secundario" onClick={() => adicionarCodigo(novoCod)} disabled={!novoCod.trim()}>+</button>
              <button type="button" className="botao-secundario !px-3" onClick={() => setLendo(true)} title="Ler com a câmera" aria-label="Ler código com a câmera"><Icone nome="camera" /></button>
            </span>
            <span className="block text-xs text-muted">&ldquo;Quanto vem no pacote&rdquo; é opcional: se o pacote de farinha tem 1 kg, escreva 1; se a caixa de ovos tem 12, escreva 12. Serve só para a entrada preencher a quantidade sozinha quando você bipar.</span>
          </div>
          {maisOpcoes ? (<>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input id="ins-semanal" type="checkbox" checked={f.contar_semanal} onChange={(e) => set("contar_semanal", e.target.checked)} />
            Item caro: entra na contagem semanal
          </label>
          <label className="space-y-1 sm:col-span-2"><span className="text-sm font-medium">Observação</span>
            <input id="ins-obs" className="campo" value={f.observacao} onChange={(e) => set("observacao", e.target.value)} /></label>
          </>) : (
            <button type="button" className="text-left text-sm text-primary underline sm:col-span-2" onClick={() => setMaisOpcoes(true)}>Mais opções (tipo, localização, mínimo, validade, contagem semanal)</button>
          )}
        </div>
        <div className="flex gap-2 border-t border-border px-5 py-3">
          <button className="botao-primario flex-1" onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : insumo ? "Salvar" : "Criar insumo"}</button>
          <button className="botao-secundario" onClick={aoFechar}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}
