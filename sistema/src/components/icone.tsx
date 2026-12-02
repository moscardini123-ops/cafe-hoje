import type { SVGProps } from "react";

/** Ícones de linha, um conjunto só para o sistema inteiro (24x24, traço 2). */
const CAMINHOS: Record<string, string> = {
  inicio: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  estoque: "M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8",
  compras: "M3 4h2l2.4 11h11.2L21 7H6M9 19a1.5 1.5 0 100 .01M17 19a1.5 1.5 0 100 .01",
  fichas: "M4 4h12l4 4v12H4zM16 4v4h4M8 13h8M8 17h5",
  cardapio: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  vendas: "M5 3h14v18l-2-1.5L15 21l-2-1.5L11 21l-2-1.5L7 21l-2-1.5zM8 8h8M8 12h8M8 16h5",
  fechamento: "M4 19V5M4 19h16M8 15l3-4 3 2 4-6",
  ajuda: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 015 0c0 1.5-2.5 2-2.5 3.5M12 17h.01",
  entrada: "M12 3v12M8 11l4 4 4-4M4 17v3h16v-3",
  saida: "M12 21V9M8 13l4-4 4 4M4 4v3h16V4",
  contagem: "M9 4h6v2H9zM7 5H5v16h14V5h-2M8.5 13l2.5 2.5 4.5-5",
  historico: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  inventario: "M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11",
  cadastro: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  camera: "M4 8h3l2-3h6l2 3h3v12H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z",
  transferir: "M4 7h13M13 3l4 4-4 4M20 17H7M11 13l-4 4 4 4",
  busca: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5",
  voltar: "M15 5l-7 7 7 7",
  seguir: "M9 5l7 7-7 7",
  mais: "M12 5v14M5 12h14",
  fechar: "M6 6l12 12M18 6L6 18",
  sair: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
  usuario: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  alerta: "M12 3l10 18H2zM12 10v4M12 18h.01",
  ok: "M12 21a9 9 0 100-18 9 9 0 000 18zM8 12l3 3 5-6",
  relogio: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  calendario: "M4 6h16v15H4zM4 10h16M8 3v4M16 3v4",
  // motivos
  producao: "M4 11h16v7a3 3 0 01-3 3H7a3 3 0 01-3-3zM2 11h20M8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5",
  desperdicio: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6",
  consumo_equipe: "M4 9h12v6a4 4 0 01-4 4H8a4 4 0 01-4-4zM16 11h2a2 2 0 010 4h-2M7 5c0-1 .5-1.5 1-2M11 5c0-1 .5-1.5 1-2",
  cortesia: "M3 10h18v4H3zM5 14h14v7H5zM12 10v11M12 10c-2-4-6-4-6-1s4 1 6 1zm0 0c2-4 6-4 6-1s-4 1-6 1z",
  degustacao: "M12 3c3 0 5 2 5 4.5S15 11 12 11s-5-1-5-3.5S9 3 12 3zM12 11v10",
  outro: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 015 0c0 1.5-2.5 2-2.5 3.5M12 17h.01",
  compra: "M3 4h2l2.4 11h11.2L21 7H6M9 19a1.5 1.5 0 100 .01M17 19a1.5 1.5 0 100 .01",
  devolucao: "M9 14l-4-4 4-4M5 10h9a5 5 0 010 10h-3",
  ajuste_entrada: "M9 4h6v2H9zM7 5H5v16h14V5h-2M12 10v6M9 13h6",
  ajuste_saida: "M9 4h6v2H9zM7 5H5v16h14V5h-2M9 13h6",
};

export type NomeIcone = keyof typeof CAMINHOS;

export function Icone({ nome, className = "h-5 w-5", ...resto }: { nome: string; className?: string } & Omit<SVGProps<SVGSVGElement>, "className">) {
  const d = CAMINHOS[nome] ?? CAMINHOS.outro;
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} {...resto}>
      <path d={d} />
    </svg>
  );
}
