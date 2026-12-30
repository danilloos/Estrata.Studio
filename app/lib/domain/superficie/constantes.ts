/**
 * Formato do bloco de pontos medidos da superfície (migration `0215_superficie_terreno.sql`).
 * Vive em `lib/domain/` porque o codec puro precisa dele; `lib/cadastro/superficie/schema.ts` reexporta.
 * O teste `lib/cadastro/superficie/__tests__/paridade_sql.test.ts` confere estes valores contra a migration.
 */

/** Bloco SBL1 versão 1, big-endian: cabeçalho de 440 bytes, 12 bytes por ponto (norte, leste, cota em int32, 0,1 mm). */
export const BLOCO_FORMATO = {
  assinaturaHex: "53424c31",
  versao: 1,
  cabecalhoBytes: 440,
  bytesPorPonto: 12,
  /** Células de 10 m dentro do bloco de 100 m (10 x 10). */
  celulas: 100,
} as const;

export const BLOCO_LIMITES = {
  pontosPorParte: 250000,
  indiceMax: 200000,
  parteMax: 99,
  /** Coordenada dentro do bloco, em 0,1 mm (bloco de 100 m = 1 000 000). */
  coordenadaMax: 999999,
} as const;
