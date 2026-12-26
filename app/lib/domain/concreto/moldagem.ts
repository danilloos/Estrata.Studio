import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import { valorQr } from "@/lib/domain/testemunho/reserva";

/**
 * Concreto moldado na obra (migration 0234): código do cilindro, data prevista de rompimento, dados da etiqueta e o que a moldagem
 * entrega à ficha FE07/FE08. Cálculo puro. Os limites e as listas abaixo são os do banco (teste de paridade com a migration:
 * `lib/__tests__/concreto_paridade_sql.test.ts`). Nenhuma idade vem de norma: quem moldou digita.
 */

/** Cilindros por moldagem (de 1 a 50). */
export const MAX_CILINDROS_POR_MOLDAGEM = 50;
/** Idade prevista máxima, em dias: limite técnico do banco, não de norma. */
export const IDADE_MAX_DIAS = 36500;
export const PECA_MAX = 200;
export const NOTA_MAX = 100;
export const OBSERVACAO_MAX = 2000;

/** Fichas de rompimento que recebem cilindro. */
export const FE_CODES_CONCRETO = ["FE07", "FE08"] as const;
/** Lugares do corpo de prova na ficha: as colunas da tabela de corpos de prova da FE07 e da FE08. */
export const POSICOES_FICHA = ["cp1", "cp2"] as const;
export type PosicaoFicha = (typeof POSICOES_FICHA)[number];

/** Ficha aberta: aceita ligar cilindro. */
export const STATUS_FICHA_ABERTA = ["rascunho", "em_coleta", "em_ensaio"] as const;
/** Ficha decidida: a ligação do cilindro não solta nem troca. (Descartada e excluída soltam.) */
export const STATUS_FICHA_TRAVA_LIGACAO = ["validado", "reprovado", "repetido"] as const;

/** `CPC-0001` + número 2 → `CPC-0001-2`. */
export function codigoCilindro(codigoMoldagem: string, numero: number): string {
  return `${codigoMoldagem}-${numero}`;
}

/**
 * Data da moldagem + idade em dias, em ISO (`AAAA-MM-DD`), por conta em UTC (sem erro de fuso ou de horário de verão).
 * Data inexistente, idade que não é inteiro de 1 a 36500: `null`. Mesma conta do banco (`data_moldagem + idade`).
 */
export function dataPrevistaRompimento(dataMoldagem: string, idadeDias: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataMoldagem);
  if (!m || !Number.isInteger(idadeDias) || idadeDias < 1 || idadeDias > IDADE_MAX_DIAS) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const base = new Date(Date.UTC(ano, mes - 1, dia));
  if (base.getUTCFullYear() !== ano || base.getUTCMonth() !== mes - 1 || base.getUTCDate() !== dia) return null;
  base.setUTCDate(base.getUTCDate() + idadeDias);
  return base.toISOString().slice(0, 10);
}

/** O que a etiqueta do cilindro precisa da moldagem. `fck_mpa` pode vir como texto (numeric do banco). */
export interface MoldagemEtiqueta {
  codigo: string;
  peca_concretada: string;
  data_moldagem: string;
  fck_mpa: number | string;
}

export interface CilindroEtiqueta {
  numero: number;
  idade_prevista_dias: number;
  data_prevista_rompimento: string;
}

/** Dados de uma etiqueta de cilindro, já em texto para imprimir. */
export interface EtiquetaCilindroDados {
  codigo: string;
  codigoMoldagem: string;
  qr: string;
  concessionaria: string | null;
  peca: string;
  dataMoldagem: string;
  fck: string;
  idadeDias: number;
  dataPrevista: string;
}

export function etiquetaCilindro(entrada: {
  moldagem: MoldagemEtiqueta;
  cilindro: CilindroEtiqueta;
  concessionaria: string | null;
}): EtiquetaCilindroDados {
  const { moldagem, cilindro, concessionaria } = entrada;
  const codigo = codigoCilindro(moldagem.codigo, cilindro.numero);
  // A data da etiqueta sai da soma (a mesma do banco); se a soma falhar, vale a que o banco guardou.
  const prevista = dataPrevistaRompimento(moldagem.data_moldagem, cilindro.idade_prevista_dias) ?? cilindro.data_prevista_rompimento;
  return {
    codigo,
    codigoMoldagem: moldagem.codigo,
    qr: valorQr(codigo),
    concessionaria,
    peca: moldagem.peca_concretada,
    dataMoldagem: formatDate(moldagem.data_moldagem) ?? moldagem.data_moldagem,
    fck: `${formatDecimalAte(Number(moldagem.fck_mpa), 2)} MPa`,
    idadeDias: cilindro.idade_prevista_dias,
    dataPrevista: formatDate(prevista) ?? prevista,
  };
}

/** Valores que a moldagem entrega à ficha para a tela preencher. Só os campos que a ficha já tem; o cálculo da ficha não muda. */
export interface ValoresParaFicha {
  atributos: Record<string, number>;
  resultado_bruto: { data_moldagem: string; idade_dias: number };
}

/**
 * FE07: data da moldagem, idade e fck de projeto. FE08: data da moldagem e idade; o fck não entra (a FE08 pede a resistência à
 * tração de projeto, outro número). Outra ficha: `null`.
 */
export function valoresParaFicha(
  feCode: string,
  dados: { data_moldagem: string; fck_mpa: number | string; idade_prevista_dias: number }
): ValoresParaFicha | null {
  const fe = feCode.toUpperCase();
  const resultado_bruto = { data_moldagem: dados.data_moldagem, idade_dias: dados.idade_prevista_dias };
  if (fe === "FE07") return { atributos: { fck_projeto_mpa: Number(dados.fck_mpa) }, resultado_bruto };
  if (fe === "FE08") return { atributos: {}, resultado_bruto };
  return null;
}
