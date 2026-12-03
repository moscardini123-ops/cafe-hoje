"use client";

import { useEffect, useMemo, useState } from "react";
import { criarClienteNavegador } from "@/lib/supabase/client";
import { useLocalAtual } from "@/lib/local-atual";
import { Icone } from "@/components/icone";
import { TODAS, type Local } from "@/lib/tipos";

/** Escolha da unidade (Café Córrego, Empório). Fica no menu; vale para todas as telas de estoque. */
export function SeletorLocal({ compacto = false }: { compacto?: boolean }) {
  const supabase = useMemo(() => criarClienteNavegador(), []);
  const { localId, setLocalId, pronto } = useLocalAtual();
  const [locais, setLocais] = useState<Local[]>([]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase.from("locais").select("*").eq("ativo", true).order("ordem");
      if (vivo) setLocais((data ?? []) as Local[]);
    })();
    return () => { vivo = false; };
  }, [supabase]);

  // Sem escolha salva, usa a unidade padrão
  useEffect(() => {
    if (!pronto || localId || !locais.length) return;
    const padrao = locais.find((l) => l.padrao) ?? locais[0];
    const t = setTimeout(() => setLocalId(padrao.id), 0);
    return () => clearTimeout(t);
  }, [pronto, localId, locais, setLocalId]);

  if (locais.length < 2) return null;
  return (
    <label className={`flex items-center gap-1.5 rounded-full border border-border bg-card text-sm ${compacto ? "px-2 py-1" : "px-3 py-1.5"}`} title="Unidade em que você está trabalhando">
      <Icone nome="estoque" className="h-4 w-4 shrink-0 text-primary" />
      <select className="max-w-[9rem] bg-transparent font-medium outline-none" value={localId ?? ""} onChange={(e) => setLocalId(e.target.value)} aria-label="Unidade">
        {locais.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
        <option value={TODAS}>Todas as unidades</option>
      </select>
    </label>
  );
}
