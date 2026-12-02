import { Suspense } from "react";
import { DetalheInsumo } from "./detalhe";

export const metadata = { title: "Insumo" };

type Props = { params: Promise<{ id: string }> };

export default function Pagina({ params }: Props) {
  return (
    <Suspense fallback={<p className="text-muted">Carregando…</p>}>
      <Conteudo params={params} />
    </Suspense>
  );
}

async function Conteudo({ params }: Props) {
  const { id } = await params;
  return <DetalheInsumo id={id} />;
}
