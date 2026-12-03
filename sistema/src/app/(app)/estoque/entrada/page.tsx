import { Suspense } from "react";
import { Entrada } from "./entrada";

export const metadata = { title: "Entrada no estoque" };

export default function PaginaEntrada() {
  return (
    <Suspense fallback={<p className="text-muted">Carregando…</p>}>
      <Entrada />
    </Suspense>
  );
}
