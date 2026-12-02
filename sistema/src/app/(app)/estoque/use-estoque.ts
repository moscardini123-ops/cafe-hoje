"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { criarClienteNavegador } from "@/lib/supabase/client";
import type { Fornecedor, ItemEstoque, Perfil } from "@/lib/tipos";

/** Carrega a visão do estoque (saldos, alertas, consumo) e os fornecedores, em tempo real. */
export function useEstoque() {
  const supabase = useMemo(() => criarClienteNavegador(), []);
  const [itens, setItens] = useState<ItemEstoque[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recarregar = useCallback(async () => {
    const [e, f] = await Promise.all([
      supabase.from("v_estoque").select("*").order("categoria").order("nome"),
      supabase.from("fornecedores").select("*").order("nome"),
    ]);
    const falha = e.error || f.error;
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
  }, [supabase]);

  useEffect(() => {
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
      .subscribe();
    return () => {
      vivo = false;
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(canal);
    };
  }, [supabase, recarregar]);

  const gestor = perfil?.papel === "admin" || perfil?.papel === "gerente";
  return { supabase, itens, fornecedores, perfil, gestor, carregando, erro, recarregar };
}
