import { Suspense } from "react";
import { Estoque } from "./estoque";

export const metadata = { title: "Estoque" };

export default function PaginaEstoque() {
  return (
    <Suspense fallback={<p className="text-muted">Carregando estoque…</p>}>
      <Estoque />
    </Suspense>
  );
}
