import { Suspense } from "react";
import { EditorFicha } from "./editor-ficha";

export const metadata = { title: "Ficha técnica" };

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
  return <EditorFicha produtoId={id} />;
}
