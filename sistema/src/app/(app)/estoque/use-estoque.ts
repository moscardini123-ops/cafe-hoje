"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { criarClienteNavegador } from "@/lib/supabase/client";
import { useLocalAtual } from "@/lib/local-atual";
import { TODAS, type CodigoBarras, type Fornecedor, type ItemEstoque, type Perfil } from "@/lib/tipos";

/** Carrega a visão do estoque (saldos, alertas, consumo) e os fornecedores, em tempo real. */
export function useEstoque() {
  const supabase = useMemo(() => criarClienteNavegador(), []);
  const { localId, setLocalId, pronto: localPronto } = useLocalAtual();
  const [itens, setItens] = useState<ItemEstoque[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [codigos, setCodigos] = useState<CodigoBarras[]>([]);
  const [resumoUnidades, setResumoUnidades] = useState<{ id: string; nome: string; itens: number; valor: number; abaixo: number; vencendo: number }[]>([]);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recarregar = useCallback(async () => {
    if (!localId) return;
    const consolidado = localId === TODAS;
    const [e, f, cb] = await Promise.all([
      consolidado
        ? supabase.from("v_estoque_local").select("*").order("nome")
        : supabase.from("v_estoque_local").select("*").eq("local_id", localId).order("nome"),
      supabase.from("fornecedores").select("*").order("nome"),
      supabase.from("codigos_barras").select("*"),
    ]);
    const falha = e.error || f.error || cb.error;
    if (falha) return setErro(falha.message);
    setErro(null);
    const linhas = ((e.data ?? []) as ItemEstoque[]).map((x) => ({
      ...x,
      saldo: Number(x.saldo), custo_medio: Number(x.custo_medio), valor_estoque: Number(x.valor_estoque),
      estoque_minimo: Number(x.estoque_minimo), qtd_vencida: Number(x.qtd_vencida), qtd_vencendo_7d: Number(x.qtd_vencendo_7d),
      consumo_diario: Number(x.consumo_diario), saida_7d: Number(x.saida_7d), desperdicio_7d: Number(x.desperdicio_7d),
      ultimo_custo: x.ultimo_custo == null ? null : Number(x.ultimo_custo),
      embalagem_qtd: x.embalagem_qtd == null ? null : Number(x.embalagem_qtd),
    }));
    if (!consolidado) {
      setItens(linhas);
      setResumoUnidades([]);
    } else {
      // soma por insumo, guardando o saldo de cada unidade
      const porInsumo = new Map<string, ItemEstoque>();
      for (const x of linhas) {
        const a = porInsumo.get(x.id);
        if (!a) {
          porInsumo.set(x.id, { ...x, local_id: TODAS, local_nome: "Todas as unidades", porUnidade: [{ nome: x.local_nome, saldo: x.saldo, valor: x.valor_estoque }] });
        } else {
          a.saldo += x.saldo; a.valor_estoque += x.valor_estoque;
          a.qtd_vencida += x.qtd_vencida; a.qtd_vencendo_7d += x.qtd_vencendo_7d;
          a.consumo_diario += x.consumo_diario; a.saida_7d += x.saida_7d; a.desperdicio_7d += x.desperdicio_7d;
          if (x.proximo_vencimento && (!a.proximo_vencimento || x.proximo_vencimento < a.proximo_vencimento)) a.proximo_vencimento = x.proximo_vencimento;
          a.porUnidade!.push({ nome: x.local_nome, saldo: x.saldo, valor: x.valor_estoque });
        }
      }
      const soma = [...porInsumo.values()].map((a) => ({
        ...a,
        custo_medio: a.saldo > 0 ? a.valor_estoque / a.saldo : a.custo_medio,
        abaixo_minimo: a.saldo < a.estoque_minimo,
        dias_cobertura: a.consumo_diario > 0 ? Math.round(a.saldo / a.consumo_diario) : null,
      }));
      setItens(soma);
      const porLocal = new Map<string, { id: string; nome: string; itens: number; valor: number; abaixo: number; vencendo: number }>();
      for (const x of linhas) {
        if (!x.ativo) continue;
        const r = porLocal.get(x.local_id) ?? { id: x.local_id, nome: x.local_nome, itens: 0, valor: 0, abaixo: 0, vencendo: 0 };
        if (x.saldo > 0) r.itens++;
        r.valor += x.valor_estoque;
        if (x.abaixo_minimo && x.estoque_minimo > 0) r.abaixo++;
        if (x.qtd_vencida > 0 || x.qtd_vencendo_7d > 0) r.vencendo++;
        porLocal.set(x.local_id, r);
      }
      setResumoUnidades([...porLocal.values()]);
    }
    setFornecedores((f.data ?? []) as Fornecedor[]);
    setCodigos(((cb.data ?? []) as CodigoBarras[]).map((x) => ({ ...x, embalagem_qtd: x.embalagem_qtd == null ? null : Number(x.embalagem_qtd) })));
  }, [supabase, localId]);

  // Sem unidade escolhida ainda: adota a padrão
  useEffect(() => {
    if (!localPronto || localId) return;
    let vivo = true;
    (async () => {
      const { data } = await supabase.from("locais").select("id, padrao, ordem").eq("ativo", true).order("ordem");
      const lista = (data ?? []) as { id: string; padrao: boolean }[];
      const padrao = lista.find((l) => l.padrao) ?? lista[0];
      if (vivo && padrao) setLocalId(padrao.id);
    })();
    return () => { vivo = false; };
  }, [supabase, localPronto, localId, setLocalId]);

  useEffect(() => {
    if (!localId) return;
    let vivo = true;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (auth.user) {
        const { data } = await supabase.from("perfis").select("*").eq("id", auth.user.id).maybeSingle();
        if (vivo) setPerfil((data as Perfil | null) ?? null);
      }
      await recarregar();
      if (vivo) setCarregando(false);
    })();
    const agendar = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(recarregar, 300);
    };
    const canal = supabase
      .channel("estoque")
      .on("postgres_changes", { event: "*", schema: "public", table: "insumos" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "lotes" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "movimentos" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "fornecedores" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "codigos_barras" }, agendar)
      .subscribe();
    return () => {
      vivo = false;
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(canal);
    };
  }, [supabase, recarregar, localId]);

  const gestor = perfil?.papel === "admin" || perfil?.papel === "gerente";
  const consolidado = localId === TODAS;
  const localNome = consolidado ? "Todas as unidades" : itens[0]?.local_nome ?? "";
  return { supabase, itens, fornecedores, codigos, perfil, gestor, carregando: carregando || !localId, erro, recarregar, localId: consolidado ? null : localId, localNome, setLocalId, consolidado, resumoUnidades };
}
