"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Icone } from "@/components/icone";
import { brl, dataBR, type Movimento } from "@/lib/tipos";
import { useEstoque } from "./estoque/use-estoque";

const MODULOS = [
  { href: "/estoque", titulo: "Estoque", texto: "Entradas, saídas, alertas e contagem.", icone: "estoque", pronto: true },
  { href: "/cardapio", titulo: "Cardápio", texto: "Produtos, preços e variações.", icone: "cardapio", pronto: true },
  { href: "/fichas", titulo: "Fichas técnicas", texto: "Custo e margem de cada item.", icone: "fichas", pronto: true },
  { href: "/vendas", titulo: "Vendas", texto: "Baixa automática pelo GrandChef.", icone: "vendas", pronto: false },
  { href: "/compras", titulo: "Compras", texto: "Lista guiada e pedidos.", icone: "compras", pronto: false },
  { href: "/fechamento", titulo: "Fechamento", texto: "Resultado da semana.", icone: "fechamento", pronto: false },
];

const inicioDoDiaSP = () => new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()) + "T00:00:00-03:00");

export function Inicio() {
  const { supabase, itens, perfil, carregando, localId, localNome } = useEstoque();
  const [hoje, setHoje] = useState<Movimento[]>([]);
  const [ultimaContagem, setUltimaContagem] = useState<string | null | undefined>(undefined);
  const [temLotes, setTemLotes] = useState<boolean | undefined>(undefined);
  const [notasAbertas, setNotasAbertas] = useState(0);
  const [agora, setAgora] = useState<Date | null>(null);

  // A hora só é lida no navegador, depois da hidratação.
  useEffect(() => {
    const t = setTimeout(() => setAgora(new Date()), 0);
    const i = setInterval(() => setAgora(new Date()), 60_000);
    return () => { clearTimeout(t); clearInterval(i); };
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { count } = await supabase.from("notas_pendentes").select("id", { count: "exact", head: true }).is("processada_em", null);
      if (vivo) setNotasAbertas(count ?? 0);
      const [m, c, l] = await Promise.all([
        supabase.from("movimentos").select("*").eq("local_id", localId ?? "").gte("criado_em", inicioDoDiaSP().toISOString()),
        supabase.from("contagens").select("finalizada_em").eq("local_id", localId ?? "").not("finalizada_em", "is", null).order("finalizada_em", { ascending: false }).limit(1),
        supabase.from("lotes").select("id").eq("local_id", localId ?? "").limit(1),
      ]);
      if (!vivo) return;
      setHoje(((m.data ?? []) as Movimento[]).map((x) => ({ ...x, quantidade: Number(x.quantidade), custo_unitario: Number(x.custo_unitario) })));
      setUltimaContagem((c.data?.[0] as { finalizada_em: string } | undefined)?.finalizada_em ?? null);
      setTemLotes((l.data?.length ?? 0) > 0);
    })();
    return () => { vivo = false; };
  }, [supabase, itens, localId]);

  const ativos = useMemo(() => itens.filter((i) => i.ativo), [itens]);
  const abaixo = ativos.filter((i) => i.abaixo_minimo).length;
  const vencendo = ativos.filter((i) => i.qtd_vencida > 0 || i.qtd_vencendo_7d > 0).length;
  const entradasHoje = hoje.filter((m) => m.tipo === "entrada").length;
  const saidasHoje = hoje.filter((m) => m.tipo === "saida" && m.motivo !== "ajuste_saida" && m.motivo !== "transferencia_saida");
  const desperdicioHoje = saidasHoje.filter((m) => m.motivo === "desperdicio").reduce((s, m) => s + m.quantidade * m.custo_unitario, 0);
  const diasDesdeContagem = ultimaContagem && agora ? Math.floor((agora.getTime() - new Date(ultimaContagem).getTime()) / 864e5) : null;
  const horaSP = agora ? Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }).format(agora)) % 24 : 12;
  const saudacao = horaSP < 12 ? "Bom dia" : horaSP < 18 ? "Boa tarde" : "Boa noite";
  const dataBruta = agora ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(agora) : "";
  const dataHoje = dataBruta ? dataBruta.charAt(0).toUpperCase() + dataBruta.slice(1) : "";

  // Lembretes: o que ainda falta fazer hoje / nesta semana
  const lembretes: { texto: string; href: string; nivel: "alerta" | "info" | "ok" }[] = [];
  if (notasAbertas > 0) lembretes.push({ texto: `${notasAbertas} ${notasAbertas === 1 ? "nota de compra fotografada esperando" : "notas de compra fotografadas esperando"} para ser lançada.`, href: "/estoque/notas", nivel: "info" });
  if (temLotes === false) lembretes.push({ texto: "O estoque ainda está vazio. Faça o inventário inicial para começar.", href: "/estoque/inventario", nivel: "alerta" });
  if (temLotes && saidasHoje.length === 0 && horaSP >= 15) lembretes.push({ texto: "Nenhuma saída lançada hoje. Jogou algo fora? A equipe consumiu? Lance antes de fechar.", href: "/estoque/saida", nivel: "alerta" });
  if (temLotes && ultimaContagem === null) lembretes.push({ texto: "Nenhuma contagem feita ainda. Conte os itens caros uma vez por semana.", href: "/estoque/contagem", nivel: "info" });
  if (diasDesdeContagem !== null && diasDesdeContagem >= 7) lembretes.push({ texto: `Última contagem há ${diasDesdeContagem} dias. Está na hora da contagem semanal.`, href: "/estoque/contagem", nivel: "alerta" });
  if (vencendo > 0) lembretes.push({ texto: `${vencendo} ${vencendo === 1 ? "item vence" : "itens vencem"} nos próximos 7 dias ou já venceram. Use primeiro.`, href: "/estoque?filtro=alertas", nivel: "alerta" });
  if (abaixo > 0) lembretes.push({ texto: `${abaixo} ${abaixo === 1 ? "item está" : "itens estão"} abaixo do mínimo. Entra na lista de compras.`, href: "/estoque?filtro=alertas", nivel: "info" });
  if (temLotes && lembretes.length === 0) lembretes.push({ texto: "Tudo em dia. Nada pendente por enquanto.", href: "/estoque", nivel: "ok" });

  return (
    <div className="max-w-4xl">
      <p className="min-h-5 text-sm text-muted">{dataHoje}</p>
      <h1 className="text-2xl font-semibold">{saudacao}{perfil?.nome ? `, ${perfil.nome.split(" ")[0]}` : ""}</h1>
      {localNome && <p className="text-sm text-muted">Você está em <b>{localNome}</b>. Troque a unidade no menu.</p>}

      {/* ações rápidas */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Acao href="/estoque/notas" icone="camera" rotulo="Foto da nota" sub="chegou compra" destaque />
        <Acao href="/estoque/saida" icone="saida" rotulo="Joguei fora" sub="lixo, equipe, cortesia" />
        <Acao href="/estoque/entrada" icone="entrada" rotulo="Entrada" sub="lançar com detalhes" />
        <Acao href="/estoque/contagem" icone="contagem" rotulo="Contagem" sub="conferir prateleira" />
      </div>

      {/* hoje em números */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Numero rotulo="Entradas hoje" valor={String(entradasHoje)} />
        <Numero rotulo="Saídas hoje" valor={String(saidasHoje.length)} alerta={temLotes === true && saidasHoje.length === 0 && horaSP >= 15} />
        <Numero rotulo="Desperdício hoje" valor={brl(desperdicioHoje)} alerta={desperdicioHoje > 0} />
        <Numero rotulo="Última contagem" valor={ultimaContagem ? dataBR(ultimaContagem) : "nunca"} alerta={diasDesdeContagem !== null && diasDesdeContagem >= 7} />
      </div>

      {/* lembretes */}
      <section className="mt-5">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Atenção</h2>
        {carregando || temLotes === undefined ? (
          <p className="text-sm text-muted">Carregando…</p>
        ) : (
          <ul className="space-y-2">
            {lembretes.map((l) => (
              <li key={l.texto}>
                <Link href={l.href} className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-sm transition hover:border-primary ${l.nivel === "alerta" ? "border-danger/40 bg-danger/5" : l.nivel === "ok" ? "border-success/40 bg-success/5" : "border-border bg-card"}`}>
                  <Icone nome={l.nivel === "alerta" ? "alerta" : l.nivel === "ok" ? "ok" : "relogio"} className={`h-5 w-5 shrink-0 ${l.nivel === "alerta" ? "text-danger" : l.nivel === "ok" ? "text-success" : "text-muted"}`} />
                  <span className="flex-1">{l.texto}</span>
                  <Icone nome="seguir" className="h-4 w-4 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* módulos */}
      <section className="mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Módulos</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {MODULOS.map((m) =>
            m.pronto ? (
              <Link key={m.href} href={m.href} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 transition hover:border-primary">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icone nome={m.icone} /></span>
                <span className="min-w-0"><span className="block font-semibold">{m.titulo}</span><span className="block truncate text-xs text-muted">{m.texto}</span></span>
              </Link>
            ) : (
              <div key={m.href} className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3 opacity-60">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-border/50 text-muted"><Icone nome={m.icone} /></span>
                <span className="min-w-0"><span className="block font-semibold">{m.titulo} <span className="etiqueta bg-border text-muted">em breve</span></span><span className="block truncate text-xs text-muted">{m.texto}</span></span>
              </div>
            ),
          )}
        </div>
        <p className="mt-3 text-xs text-muted">Primeira vez aqui? <Link href="/como-funciona" className="font-medium text-primary underline">Veja como funciona</Link>.</p>
      </section>
    </div>
  );
}

function Acao({ href, icone, rotulo, sub, destaque }: { href: string; icone: string; rotulo: string; sub: string; destaque?: boolean }) {
  return (
    <Link href={href} className={`flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-2xl border p-3 text-center transition active:scale-[.98] ${destaque ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary"}`}>
      <Icone nome={icone} className="h-7 w-7" />
      <span className="font-semibold leading-tight">{rotulo}</span>
      <span className={`text-[11px] leading-tight ${destaque ? "opacity-80" : "text-muted"}`}>{sub}</span>
    </Link>
  );
}

function Numero({ rotulo, valor, alerta }: { rotulo: string; valor: string; alerta?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${alerta ? "border-danger/40 bg-danger/5" : "border-border bg-card"}`}>
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-semibold tabular-nums ${alerta ? "text-danger" : ""}`}>{valor}</p>
    </div>
  );
}
