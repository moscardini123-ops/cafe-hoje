import type { Insumo, Unidade } from "@/lib/tipos";

/** Uma linha do bloco de notas já separada. */
export interface LinhaLista {
  texto: string;          // linha original
  vezes: number;          // "4x"
  produto: string;        // texto do produto, sem marca e sem tamanho
  marca: string;
  tamanho: number | null; // 650
  tamanhoUnidade: Unidade | null; // g
}

const UNIDADES_TXT: Record<string, Unidade> = {
  kg: "kg", kgs: "kg", quilo: "kg", quilos: "kg", g: "g", gr: "g", grama: "g", gramas: "g",
  l: "l", lt: "l", lts: "l", litro: "l", litros: "l", ml: "ml", un: "un", unid: "un", unidade: "un", unidades: "un",
};

export const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** "4x Nutella 650g" → { vezes: 4, produto: "Nutella", tamanho: 650, tamanhoUnidade: "g" } */
export function separarLinha(linha: string): LinhaLista | null {
  let t = linha.trim().replace(/\s+/g, " ");
  if (!t) return null;
  let vezes = 1;
  const mv = t.match(/^(\d+)\s*[xX×]\s*(.+)$/) || t.match(/^(\d+)\s+(.+)$/);
  if (mv) { vezes = parseInt(mv[1], 10); t = mv[2]; }
  // tamanho: último número seguido de unidade (650g, 1,01kg, 1 litro, 355ml)
  let tamanho: number | null = null; let tamanhoUnidade: Unidade | null = null;
  const re = /(\d+(?:[.,]\d+)?)\s*(kg|kgs|quilos?|g|gr|gramas?|l|lts?|litros?|ml|un|unid|unidades?)\b/gi;
  let m: RegExpExecArray | null; let ultimo: RegExpExecArray | null = null;
  while ((m = re.exec(t))) ultimo = m;
  if (ultimo) {
    tamanho = Number(ultimo[1].replace(",", "."));
    tamanhoUnidade = UNIDADES_TXT[ultimo[2].toLowerCase()] ?? null;
    t = (t.slice(0, ultimo.index) + " " + t.slice(ultimo.index + ultimo[0].length)).replace(/\s+/g, " ").trim();
  }
  t = t.replace(/\b(cada|casa|c\/|com)\s*$/i, "").trim();
  // marca: "marca X Y" ou "da marca X"
  let marca = "";
  const mm = t.match(/\b(?:da\s+)?marca\s+(.+?)(?=$|\s+\d|\s+de\s+\d)/i);
  if (mm) { marca = mm[1].trim(); t = (t.slice(0, mm.index) + t.slice(mm.index! + mm[0].length)).replace(/\s+/g, " ").trim(); }
  t = t.replace(/[\s,.-]+$/, "").trim();
  return { texto: linha.trim(), vezes, produto: t, marca, tamanho, tamanhoUnidade };
}

/** Quantidade na unidade de controle do insumo (null = não dá para converter sozinho). */
export function quantidadeNaUnidade(l: LinhaLista, unidadeInsumo: Unidade): number | null {
  if (!l.tamanho || !l.tamanhoUnidade) return unidadeInsumo === "un" || unidadeInsumo === "pct" || unidadeInsumo === "cx" ? l.vezes : null;
  const total = l.vezes * l.tamanho;
  const u = l.tamanhoUnidade;
  if (u === unidadeInsumo) return total;
  if (unidadeInsumo === "kg" && u === "g") return total / 1000;
  if (unidadeInsumo === "g" && u === "kg") return total * 1000;
  if (unidadeInsumo === "l" && u === "ml") return total / 1000;
  if (unidadeInsumo === "ml" && u === "l") return total * 1000;
  if (unidadeInsumo === "un" || unidadeInsumo === "pct" || unidadeInsumo === "cx") return l.vezes; // embalagem conta como peça
  return null;
}

/** Pontua o quanto um insumo combina com o texto do produto (0 = nada). */
export function pontuar(l: LinhaLista, i: Insumo): number {
  const alvo = semAcento(l.produto + " " + l.marca).split(/\W+/).filter((w) => w.length > 2);
  const nome = semAcento(i.nome + " " + i.marca).split(/\W+/).filter((w) => w.length > 2);
  if (!alvo.length || !nome.length) return 0;
  const raiz = (w: string) => w.replace(/(s|es|a|o)$/, "");
  const acertos = nome.filter((n) => alvo.some((a) => a === n || raiz(a) === raiz(n) || (a.length > 4 && n.startsWith(a.slice(0, 5))))).length;
  let p = acertos / nome.length;             // quanto do nome do insumo aparece na linha
  const extras = alvo.filter((a) => !nome.some((n) => a === n || raiz(a) === raiz(n) || (a.length > 4 && n.startsWith(a.slice(0, 5))))).length;
  p -= extras * 0.08;                         // palavras da linha que o insumo não explica
  if (l.tamanhoUnidade && ((["kg", "g"].includes(l.tamanhoUnidade) && ["kg", "g"].includes(i.unidade)) || (["l", "ml"].includes(l.tamanhoUnidade) && ["l", "ml"].includes(i.unidade)))) p += 0.1;
  return Math.max(0, p);
}

/** Melhor insumo para a linha, ou null se nada convence. */
export function sugerir(l: LinhaLista, insumos: Insumo[]): Insumo | null {
  let melhor: Insumo | null = null; let nota = 0;
  for (const i of insumos) { if (!i.ativo) continue; const p = pontuar(l, i); if (p > nota) { nota = p; melhor = i; } }
  return nota >= 0.5 ? melhor : null;
}

/** Nome limpo para criar um insumo novo a partir da linha ("Milho verde lata"). */
export function nomeSugerido(l: LinhaLista): string {
  const t = l.produto.replace(/\s+/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}
