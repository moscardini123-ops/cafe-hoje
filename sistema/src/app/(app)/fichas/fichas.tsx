"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Icone } from "@/components/icone";
import { criarClienteNavegador } from "@/lib/supabase/client";
import { brl, faixaCmv, type Categoria, type FichaCusto } from "@/lib/tipos";

type Filtro = "todos" | "sem" | "alto";

export function Fichas() {
  const supabase = useMemo(() => criarClienteNavegador(), []);
  const [linhas, setLinhas] = useState<FichaCusto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");

  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      const [f, c] = await Promise.all([
        supabase.from("v_fichas_custo").select("*").order("nome"),
        supabase.from("categorias").select("*").order("ordem").order("nome"),
      ]);
      if (!vivo) return;
      setLinhas(((f.data ?? []) as FichaCusto[]).map((x) => ({ ...x, preco: Number(x.preco), custo_receita: Number(x.custo_receita), custo_porcao: Number(x.custo_porcao), custo_cheio: Number(x.custo_cheio), custo_extra: Number(x.custo_extra ?? 0), margem: Number(x.margem), cmv_pct: x.cmv_pct == null ? null : Number(x.cmv_pct), rendimento: x.rendimento == null ? null : Number(x.rendimento) })));
      setCategorias((c.data ?? []) as Categoria[]);
      setCarregando(false);
    };
    carregar();
    const canal = supabase.channel("fichas-lista")
      .on("postgres_changes", { event: "*", schema: "public", table: "ficha_itens" }, carregar)
      .on("postgres_changes", { event: "*", schema: "public", table: "fichas" }, carregar)
      .on("postgres_changes", { event: "*", schema: "public", table: "produtos" }, carregar)
      .subscribe();
    return () => { vivo = false; supabase.removeChannel(canal); };
  }, [supabase]);

  const ativos = useMemo(() => linhas.filter((l) => l.ativo && !l.preparo), [linhas]);
  const preparos = useMemo(() => linhas.filter((l) => l.ativo && l.preparo), [linhas]);
  const comFicha = ativos.filter((l) => l.tem_ficha && l.itens > 0);
  const semFicha = ativos.filter((l) => !l.tem_ficha || l.itens === 0);
  const cmvAlto = comFicha.filter((l) => faixaCmv(l.cmv_pct) === "alto");
  const cmvMedio = comFicha.length ? comFicha.reduce((s, l) => s + (l.cmv_pct ?? 0), 0) / comFicha.length : null;

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return ativos.filter((l) =>
      (filtro === "todos" || (filtro === "sem" && semFicha.includes(l)) || (filtro === "alto" && cmvAlto.includes(l))) &&
      (!t || l.nome.toLowerCase().includes(t)),
    );
  }, [ativos, busca, filtro, semFicha, cmvAlto]);

  if (carregando) return <p className="text-muted">Carregando fichas…</p>;

  return (
    <div className="max-w-4xl">
      <header className="mb-3">
        <h1 className="text-xl font-semibold">Fichas técnicas</h1>
        <p className="text-sm text-muted">A receita de cada item em insumos. O custo sai do preço médio do estoque e muda sozinho quando você compra mais caro ou mais barato.</p>
      </header>

      <div className="mb-4 grid grid-cols-3 gap-2">
        <Tile rotulo="Com ficha" valor={`${comFicha.length}/${ativos.length}`} />
        <Tile rotulo="Sem ficha" valor={String(semFicha.length)} alerta={semFicha.length > 0} />
        <Tile rotulo="CMV médio" valor={cmvMedio == null ? "—" : `${cmvMedio.toFixed(0)}%`} alerta={cmvMedio != null && cmvMedio > 35} sub="meta: 25% a 35%" />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Icone nome="busca" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input className="campo !pl-9" placeholder="Buscar produto…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        <div className="flex rounded-xl border border-border bg-card p-0.5 text-sm">
          {([["todos", "Todos"], ["sem", `Sem ficha${semFicha.length ? ` · ${semFicha.length}` : ""}`], ["alto", `CMV alto${cmvAlto.length ? ` · ${cmvAlto.length}` : ""}`]] as [Filtro, string][]).map(([f, r]) => (
            <button key={f} className={`min-h-9 rounded-lg px-3 ${filtro === f ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setFiltro(f)}>{r}</button>
          ))}
        </div>
      </div>

      {ativos.length === 0 && <p className="text-muted">Nenhum produto ativo no <Link href="/cardapio" className="text-primary underline">cardápio</Link>.</p>}

      {preparos.length > 0 && filtro === "todos" && !busca && (
        <section className="mb-5">
          <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Preparos da casa <span className="normal-case tracking-normal">· usados dentro de outras fichas</span></h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {preparos.map((l) => (
              <li key={l.produto_id}>
                <Link href={`/fichas/${l.produto_id}`} className="flex min-h-12 items-center gap-3 px-3 py-2 hover:bg-background">
                  <span className="min-w-0 flex-1 truncate font-medium">{l.nome}</span>
                  <span className="text-sm tabular-nums text-muted">{brl(l.custo_porcao)} / porção{l.rendimento && l.rendimento !== 1 ? ` · rende ${l.rendimento}` : ""}</span>
                  <Icone nome="seguir" className="h-4 w-4 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {categorias.map((c) => {
        const its = lista.filter((l) => l.categoria_id === c.id);
        if (its.length === 0) return null;
        return (
          <section key={c.id} className="mb-5">
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{c.nome}</h2>
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {its.map((l) => <Linha key={l.produto_id} l={l} />)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Tile({ rotulo, valor, sub, alerta }: { rotulo: string; valor: string; sub?: string; alerta?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? "border-danger/40 bg-danger/5" : "border-border bg-card"}`}>
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-semibold tabular-nums ${alerta ? "text-danger" : ""}`}>{valor}</p>
      {sub && <p className="text-[11px] text-muted">{sub}</p>}
    </div>
  );
}

export function ChipCmv({ pct }: { pct: number | null }) {
  const f = faixaCmv(pct);
  if (f === "none") return null;
  return (
    <span className={`etiqueta tabular-nums ${f === "ok" ? "bg-success/10 text-success" : f === "atencao" ? "bg-accent/40" : "bg-danger/10 text-danger"}`}>
      CMV {pct!.toFixed(0)}%
    </span>
  );
}

function Linha({ l }: { l: FichaCusto }) {
  const pronta = l.tem_ficha && l.itens > 0;
  return (
    <li>
      <Link href={`/fichas/${l.produto_id}`} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-background">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{l.nome}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {pronta ? (
              <>
                <span>insumos {brl(l.custo_porcao)}</span>
                {l.custo_cheio > l.custo_porcao && <span>· cheio {brl(l.custo_cheio)}</span>}
                {l.preco > 0 && <span>· margem {brl(l.margem)}</span>}
                {l.preco === 0 && <span className="etiqueta bg-accent/40">sem preço de venda</span>}
                {l.itens_sem_custo > 0 && <span className="etiqueta bg-accent/40">{l.itens_sem_custo} insumo{l.itens_sem_custo > 1 ? "s" : ""} sem preço</span>}
              </>
            ) : (
              <span className="etiqueta bg-border text-muted">sem ficha</span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="font-semibold tabular-nums">{brl(l.preco)}</p>
          {pronta && <ChipCmv pct={l.cmv_pct} />}
        </div>
        <Icone nome="seguir" className="h-4 w-4 shrink-0 text-muted" />
      </Link>
    </li>
  );
}
