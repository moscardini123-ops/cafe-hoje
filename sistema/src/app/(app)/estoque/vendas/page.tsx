import { Suspense } from "react";
import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";
import { brl, qtd } from "@/lib/tipos";
import { reprocessarDia, salvarMapa } from "./acoes";

export const metadata = { title: "Vendas GrandChef → Córrego" };

interface Resultado {
  itens?: number; porcoes?: number;
  baixas?: { insumo: string; unidade: string; quantidade: number; faltou: number }[];
  faltas?: { insumo: string; unidade: string; quantidade: number; faltou: number }[];
  sem_mapa?: { descricao: string; quantidade: number }[];
  erros?: { descricao: string; erro: string }[];
}
interface Dia { dia: string; pedidos: number; faturamento: number; recebido_em: string; baixado_em: string | null; resultado: Resultado }
interface Mapa { chave: string; descricao: string; produto_id: string | null; insumo_id: string | null; fator: number; ignorar: boolean; visto_em: string }

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const horaBR = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function Aviso({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  if (!msg) return null;
  return <p className="rounded-xl border border-border bg-card p-3 text-sm">{msg}</p>;
}

export default function PaginaVendas({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  return (
    <div className="max-w-5xl space-y-4">
      <header>
        <h1 className="text-xl font-semibold">Vendas GrandChef → Café Córrego</h1>
        <p className="text-sm text-muted">Todo dia o coletor do GrandChef (<code>coletor.mjs</code>, na raiz do repositório) manda as vendas para cá e o sistema baixa o estoque do Córrego pelas fichas técnicas. A Casa nunca é tocada por esta rotina. Experimento: no fim do mês, a contagem do Córrego mostra se bate.</p>
      </header>
      <Suspense fallback={null}><Aviso searchParams={searchParams} /></Suspense>
      <Suspense fallback={<p className="text-muted">Carregando…</p>}><Conteudo /></Suspense>
      <p className="text-sm"><Link href="/estoque" className="text-primary underline">← Voltar ao estoque</Link></p>
    </div>
  );
}

async function Conteudo() {
  const supabase = await criarClienteServidor();
  const [{ data: dias }, { data: mapa }, { data: produtos }, { data: insumos }, { data: feitos }] = await Promise.all([
    supabase.from("vendas_gc_dias").select("dia, pedidos, faturamento, recebido_em, baixado_em, resultado").order("dia", { ascending: false }).limit(31),
    supabase.from("grandchef_produtos").select("chave, descricao, produto_id, insumo_id, fator, ignorar, visto_em").order("descricao"),
    supabase.from("produtos").select("id, nome, preparo").eq("ativo", true).order("nome"),
    supabase.from("insumos").select("id, nome, unidade").eq("ativo", true).order("nome"),
    supabase.from("insumos").select("id, nome, unidade, embalagem_qtd, embalagem_nome, ultimo_custo").eq("tipo", "produzido").eq("ativo", true).order("nome"),
  ]);
  const ds = (dias ?? []) as Dia[];
  const ms = (mapa ?? []) as Mapa[];
  const pendentes = ms.filter((m) => !m.produto_id && !m.insumo_id && !m.ignorar);
  const resolvidos = ms.filter((m) => m.produto_id || m.insumo_id || m.ignorar);
  const nomeProduto = (id: string | null) => (produtos ?? []).find((p) => p.id === id)?.nome ?? "";
  const nomeInsumo = (id: string | null) => (insumos ?? []).find((i) => i.id === id)?.nome ?? "";

  const Linha = ({ m }: { m: Mapa }) => (
    <form action={salvarMapa} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[1fr_1fr_1fr_5rem_auto_auto] sm:items-center">
      <input type="hidden" name="chave" value={m.chave} />
      <div>
        <p className="text-sm font-medium">{m.descricao}</p>
        <p className="text-xs text-muted">visto {horaBR(m.visto_em)}{m.produto_id ? ` · ${nomeProduto(m.produto_id)}` : m.insumo_id ? ` · ${nomeInsumo(m.insumo_id)} ×${m.fator}` : m.ignorar ? " · ignorado" : ""}</p>
      </div>
      <label className="text-xs text-muted">Produto (baixa pela ficha)
        <select name="produto_id" defaultValue={m.produto_id ?? ""} className="campo mt-1">
          <option value="">—</option>
          {(produtos ?? []).filter((p) => !p.preparo).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
      </label>
      <label className="text-xs text-muted">ou insumo direto
        <select name="insumo_id" defaultValue={m.insumo_id ?? ""} className="campo mt-1">
          <option value="">—</option>
          {(insumos ?? []).map((i) => <option key={i.id} value={i.id}>{i.nome} ({i.unidade})</option>)}
        </select>
      </label>
      <label className="text-xs text-muted">× por venda
        <input name="fator" defaultValue={String(m.fator)} className="campo mt-1" inputMode="decimal" />
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="ignorar" defaultChecked={m.ignorar} /> ignorar</label>
      <button className="botao-secundario">Salvar</button>
    </form>
  );

  return (
    <>
      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">Dias recebidos</h2>
        {!ds.length && <p className="text-sm text-muted">Nenhum dia recebido ainda. O coletor precisa das variáveis <code>SISTEMA_URL</code> e <code>SISTEMA_TOKEN</code> no GitHub (Settings → Secrets) e <code>SISTEMA_TOKEN</code> na Vercel. Só dias a partir de 04/12/2026 entram.</p>}
        {ds.map((d) => {
          const r = d.resultado ?? {};
          return (
            <div key={d.dia} className="rounded-xl border border-border p-3 text-sm space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{dataBR(d.dia)}</span>
                <span className="text-muted">{d.pedidos} pedidos · {brl(Number(d.faturamento))}</span>
                <span>{r.itens ?? 0} produtos baixados ({qtd(Number(r.porcoes ?? 0))} porções)</span>
                {r.faltas?.length ? <span className="text-danger">{r.faltas.length} sem saldo</span> : null}
                {r.sem_mapa?.length ? <span className="text-danger">{r.sem_mapa.length} sem de/para</span> : null}
                {r.erros?.length ? <span className="text-danger">{r.erros.length} erro(s)</span> : null}
                <span className="text-xs text-muted">recebido {horaBR(d.recebido_em)}{d.baixado_em ? `, baixado ${horaBR(d.baixado_em)}` : ""}</span>
                <form action={reprocessarDia} className="ml-auto"><input type="hidden" name="dia" value={d.dia} /><button className="botao-secundario text-xs">Reprocessar</button></form>
              </div>
              {r.faltas?.length ? <p className="text-xs"><b>Sem saldo no Córrego:</b> {r.faltas.map((f) => `${f.insumo} (faltou ${qtd(Number(f.faltou), f.unidade)})`).join(", ")}</p> : null}
              {r.sem_mapa?.length ? <p className="text-xs"><b>Sem de/para:</b> {r.sem_mapa.map((x) => `${x.descricao} ×${qtd(Number(x.quantidade))}`).join(", ")}</p> : null}
              {r.erros?.length ? <p className="text-xs text-danger"><b>Erros:</b> {r.erros.map((x) => `${x.descricao}: ${x.erro}`).join("; ")}</p> : null}
              {r.baixas?.length ? <details className="text-xs"><summary className="cursor-pointer text-muted">O que saiu do Córrego ({r.baixas.length} itens)</summary><p className="mt-1">{r.baixas.map((b) => `${b.insumo} ${qtd(Number(b.quantidade), b.unidade)}`).join(" · ")}</p></details> : null}
            </div>
          );
        })}
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">De/para: nome no GrandChef → o que baixa</h2>
        <p className="text-sm text-muted">Cada produto vendido precisa apontar para um produto do cardápio (baixa os ingredientes da ficha, ou o item feito na Casa ligado a ele) ou direto para um insumo (ex.: cerveja do Empório). Nomes novos aparecem aqui sozinhos quando vendem pela primeira vez.</p>
        {pendentes.length ? <><h3 className="text-sm font-semibold text-danger">Sem de/para ({pendentes.length})</h3>{pendentes.map((m) => <Linha key={m.chave} m={m} />)}</> : <p className="text-sm text-success">Nenhum produto sem de/para.</p>}
        {resolvidos.length ? <details><summary className="cursor-pointer text-sm text-muted">Já resolvidos ({resolvidos.length})</summary><div className="mt-2 space-y-2">{resolvidos.map((m) => <Linha key={m.chave} m={m} />)}</div></details> : null}
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h2 className="font-semibold">Itens feitos na Casa</h2>
        <p className="text-sm text-muted">Quando a pessoa diz “fiz 2 tortas”, entra o item pronto no estoque da Casa (sem baixar ingredientes). Vendido no Córrego, é ele que baixa, não a ficha. Custo por unidade vem da ficha técnica.</p>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {((feitos ?? []) as { id: string; nome: string; unidade: string; embalagem_qtd: number | null; embalagem_nome: string; ultimo_custo: number }[]).map((f) => (
            <li key={f.id} className="flex justify-between gap-2 border-b border-border py-1">
              <span>{f.nome}{f.embalagem_qtd ? <span className="text-muted"> · 1 {f.embalagem_nome} = {qtd(Number(f.embalagem_qtd), f.unidade)}</span> : <span className="text-muted"> · {f.unidade}</span>}</span>
              <span className="tabular-nums text-muted">{brl(Number(f.ultimo_custo))}/{f.unidade}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
