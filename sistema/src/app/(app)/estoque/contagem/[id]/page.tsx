import { Suspense } from "react";
import { FolhaContagem } from "./folha";

export const metadata = { title: "Contagem" };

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
  return <FolhaContagem id={id} />;
}
