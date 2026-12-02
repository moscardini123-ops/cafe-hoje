export type Papel = "admin" | "gerente" | "garcom" | "cozinha" | "caixa";
export type Destino = "cozinha" | "bar" | "balcao" | "nenhum";

export interface Perfil {
  id: string;
  nome: string;
  papel: Papel;
  ativo: boolean;
}

export interface Categoria {
  id: string;
  nome: string;
  ordem: number;
  ativo: boolean;
}

export interface Produto {
  id: string;
  categoria_id: string;
  nome: string;
  descricao: string;
  preco: number;
  destino: Destino;
  ativo: boolean;
  ordem: number;
  imagem_url: string | null;
}

export interface GrupoOpcoes {
  id: string;
  produto_id: string;
  nome: string;
  tipo: "unica" | "multipla";
  obrigatorio: boolean;
  minimo: number;
  maximo: number | null;
  ordem: number;
}

export interface Opcao {
  id: string;
  grupo_id: string;
  nome: string;
  preco_extra: number;
  ativo: boolean;
  ordem: number;
}

export const PAPEIS: Record<Papel, string> = {
  admin: "Administrador",
  gerente: "Gerente",
  garcom: "Garçom",
  cozinha: "Cozinha",
  caixa: "Caixa",
};

export const DESTINOS: Record<Destino, string> = {
  cozinha: "Cozinha",
  bar: "Bar / bebidas",
  balcao: "Balcão / barista",
  nenhum: "Sem preparo",
};

export const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// ---------------- Estoque ----------------
export type Unidade = "kg" | "g" | "l" | "ml" | "un" | "pct" | "cx";
export const UNIDADES: Record<Unidade, string> = {
  kg: "quilo (kg)", g: "grama (g)", l: "litro (l)", ml: "mililitro (ml)", un: "unidade", pct: "pacote", cx: "caixa",
};

export type MotivoEntrada = "compra" | "devolucao" | "ajuste_entrada";
export type MotivoSaida = "producao" | "desperdicio" | "consumo_equipe" | "cortesia" | "degustacao" | "ajuste_saida" | "outro";
export type Motivo = MotivoEntrada | MotivoSaida;

export const MOTIVOS: Record<Motivo, { rotulo: string; icone: string }> = {
  compra: { rotulo: "Compra", icone: "compra" },
  devolucao: { rotulo: "Devolução", icone: "devolucao" },
  ajuste_entrada: { rotulo: "Inventário / sobra na contagem", icone: "ajuste_entrada" },
  producao: { rotulo: "Produção", icone: "producao" },
  desperdicio: { rotulo: "Desperdício", icone: "desperdicio" },
  consumo_equipe: { rotulo: "Consumo da equipe", icone: "consumo_equipe" },
  cortesia: { rotulo: "Cortesia", icone: "cortesia" },
  degustacao: { rotulo: "Degustação", icone: "degustacao" },
  ajuste_saida: { rotulo: "Falta na contagem", icone: "ajuste_saida" },
  outro: { rotulo: "Outro", icone: "outro" },
};
export const MOTIVOS_SAIDA: MotivoSaida[] = ["producao", "desperdicio", "consumo_equipe", "cortesia", "degustacao", "outro"];

export interface Fornecedor {
  id: string;
  nome: string;
  telefone: string;
  observacao: string;
  ativo: boolean;
}

export type TipoInsumo = "producao" | "revenda" | "embalagem" | "limpeza" | "outro";
export const TIPOS_INSUMO: Record<TipoInsumo, string> = {
  producao: "Insumo de produção",
  revenda: "Produto de revenda",
  embalagem: "Embalagem / descartável",
  limpeza: "Limpeza",
  outro: "Outro",
};

export interface Insumo {
  id: string;
  nome: string;
  marca: string;
  tipo: TipoInsumo;
  categoria: string;
  localizacao: string;
  unidade: Unidade;
  estoque_minimo: number;
  contar_semanal: boolean;
  validade_padrao_dias: number | null;
  ultimo_custo: number | null;
  ativo: boolean;
  observacao: string;
}

/** Um código de barras (EAN) de uma embalagem de um insumo. */
export interface CodigoBarras {
  codigo: string;
  insumo_id: string;
  marca: string;
  embalagem_qtd: number | null;
  embalagem_unidade: string | null;
}

/** Linha da view v_estoque: insumo + saldo, custo médio, alertas e consumo. */
export interface ItemEstoque extends Insumo {
  codigos: string[];
  saldo: number;
  custo_medio: number;
  valor_estoque: number;
  proximo_vencimento: string | null;
  qtd_vencida: number;
  qtd_vencendo_7d: number;
  consumo_diario: number;
  saida_7d: number;
  desperdicio_7d: number;
  dias_cobertura: number | null;
  abaixo_minimo: boolean;
}

export interface Lote {
  id: string;
  insumo_id: string;
  fornecedor_id: string | null;
  quantidade_inicial: number;
  quantidade_atual: number;
  custo_unitario: number;
  validade: string | null;
  nota: string;
  nota_foto: string | null;
  recebido_em: string;
  criado_por: string | null;
}

export interface Movimento {
  id: string;
  insumo_id: string;
  lote_id: string | null;
  tipo: "entrada" | "saida";
  motivo: Motivo;
  quantidade: number;
  custo_unitario: number;
  observacao: string;
  contagem_id: string | null;
  criado_por: string | null;
  criado_em: string;
}

export interface Contagem {
  id: string;
  iniciada_em: string;
  finalizada_em: string | null;
  observacao: string;
  criado_por: string | null;
}

export interface ContagemItem {
  contagem_id: string;
  insumo_id: string;
  quantidade_sistema: number;
  quantidade_contada: number | null;
}

/** Quantidade com até 3 casas, sem zeros à toa. */
export const qtd = (v: number, unidade?: string) =>
  `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}${unidade ? " " + unidade : ""}`;

/** Converte "1.234,56" ou "1234.56" em número. */
export const numeroBR = (s: string) => {
  const t = s.trim();
  if (!t) return NaN;
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
};

export const dataBR = (iso: string | null | undefined, comHora = false) => {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", year: comHora ? undefined : "2-digit",
    ...(comHora ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
};

/** Dias até uma data (negativo = já passou). */
export const diasAte = (iso: string | null) => {
  if (!iso) return null;
  const hoje = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()) + "T12:00:00");
  return Math.round((new Date(iso + "T12:00:00").getTime() - hoje.getTime()) / 864e5);
};
