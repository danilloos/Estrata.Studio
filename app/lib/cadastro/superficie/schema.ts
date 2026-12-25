/**
 * Constantes da superfície topográfica inteira (migration `0215_superficie_terreno.sql`, fatia 1).
 * Cada lista e cada limite vive aqui; o teste `__tests__/paridade_sql.test.ts` confere contra a migration.
 */

export const SUPERFICIE_TIPOS = ["primitivo", "projeto", "executado"] as const;
export type SuperficieTipo = (typeof SUPERFICIE_TIPOS)[number];

export const SUPERFICIE_ESTADOS = ["em_carga", "publicada"] as const;
export type SuperficieEstado = (typeof SUPERFICIE_ESTADOS)[number];

/** Andamento da carga de um arquivo. Só `completo` é visível para quem lê. */
export const SUPERFICIE_FASES = ["blocos", "ladrilhos", "completo"] as const;
export type SuperficieFase = (typeof SUPERFICIE_FASES)[number];

/** Valor de `auditoria.depois ->> 'evento'` gravado pelas funções da superfície. */
export const SUPERFICIE_EVENTOS = [
  "superficie_registrada",
  "superficie_arquivo_registrado",
  "superficie_arquivo_concluido",
  "superficie_publicada",
  "superficie_anulada",
  "superficie_arquivo_descartado", // migration 0219
  "superficie_arquivo_objeto_conferido", // migration 0221
] as const;

/** SIRGAS 2000 UTM: sul 31978 a 31985 (fusos 18 a 25), norte 31972 a 31976 (fusos 18 a 22). */
export const SUPERFICIE_SRID_FAIXAS = [
  [31978, 31985],
  [31972, 31976],
] as const;

/** Fusos válidos por hemisfério (mesma regra de `superficie_registrar`). */
export const FUSOS_POR_HEMISFERIO = { S: [18, 25], N: [18, 22] } as const;
export type Hemisferio = keyof typeof FUSOS_POR_HEMISFERIO;

export function sridDoFuso(fuso: number, hemisferio: Hemisferio): number {
  const [min, max] = FUSOS_POR_HEMISFERIO[hemisferio];
  if (!Number.isInteger(fuso) || fuso < min || fuso > max) throw new RangeError(`Fuso ${fuso} inválido para o hemisfério ${hemisferio}`);
  return (hemisferio === "S" ? 31960 : 31954) + fuso;
}

export const SUPERFICIE_NOME_MAX = 80;
export const SUPERFICIE_DATUM_MAX = 60;
export const SUPERFICIE_ARQUIVO_NOME_MAX = 200;
export const SUPERFICIE_JUSTIFICATIVA_MIN = 5;
export const SUPERFICIE_JUSTIFICATIVA_MAX = 500;

/** Formato e limites do bloco SBL1: moram em `lib/domain/superficie/constantes.ts` (o codec puro as usa); reexportados aqui. */
export { BLOCO_FORMATO, BLOCO_LIMITES } from "../../domain/superficie/constantes";

export const LOTE_LIMITES = {
  blocosMax: 64,
  bytesMax: 8388608,
} as const;

/** SQLSTATE que as funções da superfície levantam. */
export const SUPERFICIE_SQLSTATE = {
  permissao: "42501",
  parametroInvalido: "22023",
  textoLongo: "22001",
  regraDeNegocio: "23514",
  duplicado: "23505",
  blocoMalformado: "22P03",
} as const;
