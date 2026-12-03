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
  preparo: boolean;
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

export type MotivoEntrada = "compra" | "devolucao" | "ajuste_entrada" | "transferencia_entrada" | "producao";
export type MotivoSaida = "producao" | "desperdicio" | "consumo_equipe" | "cortesia" | "degustacao" | "ajuste_saida" | "transferencia_saida" | "envio" | "venda" | "outro";
export type Motivo = MotivoEntrada | MotivoSaida;

export const MOTIVOS: Record<Motivo, { rotulo: string; icone: string }> = {
  compra: { rotulo: "Compra", icone: "compra" },
  devolucao: { rotulo: "Devolução", icone: "devolucao" },
  ajuste_entrada: { rotulo: "Inventário / sobra na contagem", icone: "ajuste_entrada" },
  producao: { rotulo: "Produção (feito na Casa)", icone: "producao" },
  desperdicio: { rotulo: "Desperdício", icone: "desperdicio" },
  consumo_equipe: { rotulo: "Consumo da equipe", icone: "consumo_equipe" },
  cortesia: { rotulo: "Cortesia", icone: "cortesia" },
  degustacao: { rotulo: "Degustação", icone: "degustacao" },
  ajuste_saida: { rotulo: "Falta na contagem", icone: "ajuste_saida" },
  transferencia_entrada: { rotulo: "Recebido de outra unidade", icone: "transferir" },
  transferencia_saida: { rotulo: "Enviado para outra unidade", icone: "transferir" },
  envio: { rotulo: "Enviado para a loja", icone: "transferir" },
  venda: { rotulo: "Venda (GrandChef)", icone: "vendas" },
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

export type TipoInsumo = "producao" | "revenda" | "embalagem" | "limpeza" | "produzido" | "outro";
export const TIPOS_INSUMO: Record<TipoInsumo, string> = {
  producao: "Insumo de produção",
  revenda: "Produto de revenda",
  produzido: "Feito na Casa (bolo, torta, pão, preparo)",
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
  embalagem_qtd: number | null;   // quanto vem na embalagem de compra, na unidade de controle (lata de 300 g = 0,3)
  embalagem_nome: string;         // "lata", "caixa", "pacote"
  ativo: boolean;
  observacao: string;
}

/** 0,395 kg → "395 g"; 0,9 l → "900 ml"; 5 kg → "5 kg" */
export const tamanhoBonito = (q: number, u: Unidade) =>
  u === "kg" && q < 1 ? `${Math.round(q * 1000)} g` : u === "l" && q < 1 ? `${Math.round(q * 1000)} ml` : qtd(q, u);

/** "lata de 395 g" ou null quando o insumo não tem embalagem definida (ou é contado por unidade). */
export const embalagemTexto = (i: Pick<Insumo, "embalagem_qtd" | "embalagem_nome" | "unidade">) =>
  i.embalagem_qtd && !(i.embalagem_qtd === 1 && ["un", "pct", "cx"].includes(i.unidade)) ? `${i.embalagem_nome || "embalagem"} de ${tamanhoBonito(i.embalagem_qtd, i.unidade)}` : null;

/** Saldo em embalagens: "26 latas" (null quando não se aplica). */
export const emEmbalagens = (saldo: number, i: Pick<Insumo, "embalagem_qtd" | "embalagem_nome" | "unidade">) => {
  if (!i.embalagem_qtd || (i.embalagem_qtd === 1 && ["un", "pct", "cx"].includes(i.unidade))) return null;
  const n = saldo / i.embalagem_qtd;
  const nome = i.embalagem_nome || "embalagem";
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${Math.abs(n - 1) < 1e-9 ? nome : nome + "s"}`;
};

/** Um código de barras (EAN) de uma embalagem de um insumo. */
export interface CodigoBarras {
  codigo: string;
  insumo_id: string;
  marca: string;
  embalagem_qtd: number | null;
  embalagem_unidade: string | null;
}

export interface Local {
  id: string;
  nome: string;
  padrao: boolean;
  ativo: boolean;
  destino?: boolean;   // recebe envios e pedidos (Cambuí: sem estoque, só destino)
  ordem: number;
}

/** Linha da view v_estoque_local: insumo + saldo, custo médio, alertas e consumo numa unidade. */
export const TODAS = "todas"; // visão geral: todas as unidades somadas

export interface ItemEstoque extends Insumo {
  local_id: string;
  local_nome: string;
  porUnidade?: { nome: string; saldo: number; valor: number }[]; // só na visão geral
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

// ---------------- Fichas técnicas ----------------
export interface Ficha {
  produto_id: string;
  rendimento: number;
  modo_preparo: string;
  custo_extra: number;
}

export interface FichaItem {
  id: string;
  produto_id: string;
  opcao_id: string | null;
  insumo_id: string | null;
  sub_produto_id: string | null;
  eh_preparo: boolean;
  quantidade: number;
  unidade: Unidade;
  quantidade_base: number;
  ordem: number;
  // da view v_ficha_itens
  insumo_nome: string;
  insumo_unidade: Unidade;
  custo_medio: number;
  custo: number;
}

/** Linha da view v_fichas_custo */
export interface FichaCusto {
  produto_id: string;
  nome: string;
  categoria_id: string;
  preco: number;
  ativo: boolean;
  preparo: boolean;
  tem_ficha: boolean;
  rendimento: number | null;
  custo_extra: number;
  custo_receita: number;
  custo_porcao: number;
  custo_cheio: number;
  margem: number;
  cmv_pct: number | null;
  itens: number;
  itens_sem_custo: number;
}

/** Unidades aceitas numa ficha para um insumo controlado em `u`. */
export const unidadesCompativeis = (u: Unidade): Unidade[] =>
  u === "kg" ? ["g", "kg"] : u === "g" ? ["g", "kg"] : u === "l" ? ["ml", "l"] : u === "ml" ? ["ml", "l"] : [u];

/** Faixa de CMV: até 30% bom, até 40% atenção, acima disso alto. */
export const faixaCmv = (pct: number | null) => (pct == null ? "none" : pct <= 30 ? "ok" : pct <= 40 ? "atencao" : "alto");
