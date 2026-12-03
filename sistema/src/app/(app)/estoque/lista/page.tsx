import { Suspense } from "react";
import { LancarPorLista } from "./lista";

export const metadata = { title: "Lançar por lista" };

export default function PaginaLista() {
  return (
    <Suspense fallback={<p className="text-muted">Carregando…</p>}>
      <LancarPorLista />
    </Suspense>
  );
}
