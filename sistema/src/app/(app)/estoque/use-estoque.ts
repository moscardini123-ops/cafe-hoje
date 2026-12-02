"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { criarClienteNavegador } from "@/lib/supabase/client";
import { useLocalAtual } from "@/lib/local-atual";
import type { CodigoBarras, Fornecedor, ItemEstoque, Perfil } from "@/lib/tipos";

/** Carrega a visão do estoque (saldos, alertas, consumo) e os fornecedores, em tempo real. */
export function useEstoque() {
  const supabase = useMemo(() => criarClienteNavegador(), []);
  const { localId, setLocalId, pronto: localPronto } = useLocalAtual();
  const [itens, setItens] = useState<ItemEstoque[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [codigos, setCodigos] = useState<CodigoBarras[]>([]);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recarregar = useCallback(async () => {
    if (!localId) return;
    const [e, f, cb] = await Promise.all([
      supabase.from("v_estoque_local").select("*").eq("local_id", localId).order("categoria").order("nome"),
      supabase.from("fornecedores").select("*").order("nome"),
      supabase.from("codigos_barras").select("*"),
    ]);
    const falha = e.error || f.error || cb.error;
    if (falha) return setErro(falha.message);
    setErro(null);
    setItens(
      ((e.data ?? []) as ItemEstoque[]).map((x) => ({
        ...x,
        saldo: Number(x.saldo), custo_medio: Number(x.custo_medio), valor_estoque: Number(x.valor_estoque),
        estoque_minimo: Number(x.estoque_minimo), qtd_vencida: Number(x.qtd_vencida), qtd_vencendo_7d: Number(x.qtd_vencendo_7d),
        consumo_diario: Number(x.consumo_diario), saida_7d: Number(x.saida_7d), desperdicio_7d: Number(x.desperdicio_7d),
        ultimo_custo: x.ultimo_custo == null ? null : Number(x.ultimo_custo),
      })),
    );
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
  const localNome = itens[0]?.local_nome ?? "";
  return { supabase, itens, fornecedores, codigos, perfil, gestor, carregando: carregando || !localId, erro, recarregar, localId, localNome, setLocalId };
}
