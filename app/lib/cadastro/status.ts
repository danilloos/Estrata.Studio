/**
 * Listas do Cadastro Rodoviário que também existem no banco (migration 0203).
 * Teste de paridade: `lib/__tests__/cadastro_paridade_sql.test.ts`.
 */

import type { TipoCurvaVertical } from "@/lib/domain/cadastro/greide";

/** Tipo de eixo: pista simples, pista dupla crescente e decrescente, marginal direita e esquerda, alça, rotatória, acesso. */
export const TIPOS_EIXO = ["PS", "PC", "PD", "MD", "ME", "RA", "RT", "AC"] as const;
export type TipoEixo = (typeof TIPOS_EIXO)[number];

/** Eixos principais: os que têm perfil (pista simples, ou pista dupla crescente ou decrescente), como em `cadastro_carregar_perfil`. */
export const TIPOS_EIXO_PRINCIPAL: readonly TipoEixo[] = ["PS", "PC", "PD"];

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

/** Cenários do greide (`eixo_greide_piv.cenario`, migration 0213): sem "Existente", o terreno primitivo mostra o existente. O cenário do eixo (`CENARIOS`) não muda. */
export const CENARIOS_GREIDE = ["PLANEJADO", "EXECUTADO"] as const;
export type CenarioGreide = (typeof CENARIOS_GREIDE)[number];

export const SENTIDOS_EIXO = ["crescente", "decrescente"] as const;
export type SentidoEixo = (typeof SENTIDOS_EIXO)[number];

export const LADOS_EIXO = ["D", "E"] as const;
export type LadoEixo = (typeof LADOS_EIXO)[number];

/** Dispositivo: interseção, trevo ou retorno. */
export const TIPOS_DISPOSITIVO = ["intersecao", "trevo", "retorno"] as const;
export type TipoDispositivo = (typeof TIPOS_DISPOSITIVO)[number];

/** Versão do SNV dos marcos da malha atual, congelada. */
export const VERSAO_SNV = "202607A";

/** Curva vertical do greide (migration 0205); a célula sem curva leva "nao" só no resultado da função, não no banco. */
export const CURVAS_VERTICAIS = ["concava", "convexa"] as const satisfies readonly TipoCurvaVertical[];

export const CURVA_ROTULO: Readonly<Record<TipoCurvaVertical | "nao", string>> = Object.freeze({
  nao: "Sem curva",
  concava: "Côncava",
  convexa: "Convexa",
});

/** De onde vem a cota do perfil do eixo. `malha_cota` é a primeira fonte; as outras chegam em fatias seguintes. */
export const FONTES_PERFIL = ["malha_cota", "lidar", "gnss", "topografia", "bim"] as const;
export type FontePerfil = (typeof FONTES_PERFIL)[number];

/** Tipo de obra de arte (migration 0213, `obra_arte`). Paridade: `lib/__tests__/obra_arte_paridade_sql.test.ts`. */
export const TIPOS_OBRA_ARTE = ["ponte", "viaduto", "passarela"] as const;
export type TipoObraArte = (typeof TIPOS_OBRA_ARTE)[number];

export const TIPO_OBRA_ARTE_ROTULO: Readonly<Record<TipoObraArte, string>> = Object.freeze({
  ponte: "Ponte",
  viaduto: "Viaduto",
  passarela: "Passarela",
});
