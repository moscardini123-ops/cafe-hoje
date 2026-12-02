"use client";

import { useCallback, useEffect, useState } from "react";

const CHAVE = "unidade-atual";
const EVENTO = "unidade-atual-mudou";

/** Unidade (local de estoque) escolhida neste aparelho. Compartilhada entre componentes via evento. */
export function useLocalAtual() {
  const [localId, setLocalIdEstado] = useState<string | null>(null);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    const ler = () => { try { setLocalIdEstado(localStorage.getItem(CHAVE)); } catch { setLocalIdEstado(null); } setPronto(true); };
    const t = setTimeout(ler, 0);
    window.addEventListener(EVENTO, ler);
    return () => { clearTimeout(t); window.removeEventListener(EVENTO, ler); };
  }, []);

  const setLocalId = useCallback((id: string) => {
    try { localStorage.setItem(CHAVE, id); } catch {}
    setLocalIdEstado(id);
    window.dispatchEvent(new Event(EVENTO));
  }, []);

  return { localId, setLocalId, pronto };
}
