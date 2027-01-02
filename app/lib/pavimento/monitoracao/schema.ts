/**
 * Listas e tipos da monitoração do pavimento. Cada lista espelha um CHECK da migration 0268
 * (teste de paridade em `__tests__/paridade_sql.test.ts`).
 */

export const PARAMETROS = ["IRI", "ATR", "D0", "TRINCAS", "BURACOS", "IFI", "ICP", "DESNIVEL"] as const;
export type Parametro = (typeof PARAMETROS)[number];

/** Situação de uma leitura frente ao limite (view `vw_leitura_pavimento`). */
export const SITUACOES = ["atende", "em_risco", "nao_atende", "sem_leitura", "sem_limite"] as const;
export type Situacao = (typeof SITUACOES)[number];

export const SENTIDOS = ["crescente", "decrescente"] as const;
export type Sentido = (typeof SENTIDOS)[number];

export const PISTAS = ["principal", "marginal"] as const;
export type Pista = (typeof PISTAS)[number];

export const REFERENCIAS_KM = ["SNV", "PER"] as const;
export type ReferenciaKm = (typeof REFERENCIAS_KM)[number];

/**
 * Regra única do nome da rodovia, a mesma do banco (0267 e 0268): maiúsculas, sem espaço nas pontas e com os espaços
 * internos repetidos reduzidos a um. " br-999 " e "BR-999" são a mesma rodovia.
 */
export const normalizarRodovia = (s: string): string => s.replace(/\s+/g, " ").trim().toUpperCase();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Id de rota que não tem cara de UUID nem chega ao banco: a página responde 404. */
export const ehUuid = (s: string): boolean => UUID.test(s);

export const FORMATOS =["iri", "atr", "fwd", "padrao"] as const;
export type Formato = (typeof FORMATOS)[number];

/** Uma leitura normalizada, pronta para `gravar_carga_pavimento`. */
export interface LeituraLida {
  aba: string;
  linha: number;
  rodovia: string;
  uf: string;
  sentido: Sentido;
  pista: Pista;
  faixa: string;
  km_ini: number;
  km_fim: number;
  lat: number | null;
  lon: number | null;
  parametro: Parametro;
  valor: number | null;
  detalhe: Record<string, number | string>;
  medido_em: string;
  observacao: string | null;
}

export interface ProblemaLinha {
  aba: string;
  linha: number;
  mensagem: string;
}

/** Resultado da leitura de um arquivo; `abasPuladas` são as abas que não foram lidas como dados, na ordem do arquivo. */
export interface LeituraPlanilha {
  leituras: LeituraLida[];
  problemas: ProblemaLinha[];
  abasPuladas: string[];
}
