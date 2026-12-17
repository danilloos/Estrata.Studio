/**
 * Listas do Cadastro Rodoviário que também existem no banco (migration 0204).
 * Teste de paridade: `lib/__tests__/cadastro_paridade_sql.test.ts`.
 */

/** Tipo de eixo: pista simples, pista dupla crescente e decrescente, marginal direita e esquerda, alça, rotatória, acesso. */
export const TIPOS_EIXO = ["PS", "PC", "PD", "MD", "ME", "RA", "RT", "AC"] as const;
export type TipoEixo = (typeof TIPOS_EIXO)[number];

export const TIPO_EIXO_ROTULO: Readonly<Record<TipoEixo, string>> = Object.freeze({
  PS: "Pista simples",
  PC: "Pista dupla, sentido crescente",
  PD: "Pista dupla, sentido decrescente",
  MD: "Marginal direita",
  ME: "Marginal esquerda",
  RA: "Alça ou ramo",
  RT: "Rotatória",
  AC: "Acesso",
});

/** Existente, planejado e executado são cenários do mesmo banco. */
export const CENARIOS = ["EXISTENTE", "PLANEJADO", "EXECUTADO"] as const;
export type Cenario = (typeof CENARIOS)[number];

export const CENARIO_ROTULO: Readonly<Record<Cenario, string>> = Object.freeze({
  EXISTENTE: "Existente",
  PLANEJADO: "Planejado",
  EXECUTADO: "Executado",
});

export const SENTIDOS_EIXO = ["crescente", "decrescente"] as const;
export type SentidoEixo = (typeof SENTIDOS_EIXO)[number];

export const LADOS_EIXO = ["D", "E"] as const;
export type LadoEixo = (typeof LADOS_EIXO)[number];

/** Dispositivo: interseção, trevo ou retorno. */
export const TIPOS_DISPOSITIVO = ["intersecao", "trevo", "retorno"] as const;
export type TipoDispositivo = (typeof TIPOS_DISPOSITIVO)[number];

/** Versão do SNV dos marcos da malha atual, congelada. */
export const VERSAO_SNV = "202607A";
