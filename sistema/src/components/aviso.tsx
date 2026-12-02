"use client";

import { useCallback, useState } from "react";

/** Mensagem temporária no topo da tela (sucesso ou erro). */
export function useAviso() {
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);
  const avisar = useCallback((texto: string, erro = false) => {
    setAviso({ texto, erro });
    setTimeout(() => setAviso(null), erro ? 7000 : 4000);
  }, []);
  const Aviso = aviso ? (
    <p className={`mb-3 rounded-lg px-3 py-2 text-sm ${aviso.erro ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`}>{aviso.texto}</p>
  ) : null;
  return { avisar, Aviso };
}
