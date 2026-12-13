/**
 * Cenários contratuais do Fator de Pagamento — T-32.
 *
 * Fonte: critério de aplicação do Fator de Pagamento (regra do contrato).
 *
 * O critério define 3 cenários contratuais que determinam quais **parâmetros de
 * controle** entram no cálculo do FP, conforme o escopo contratado:
 *
 * | Cenário                | Parâmetros FP                                     |
 * |------------------------|---------------------------------------------------|
 * | usinagem_aplicacao     | granul + teor + GC + conforto(IRI) + segurança    |
 * | so_usinagem            | granul + teor                                     |
 * | so_aplicacao           | GC + conforto(IRI) + segurança                    |
 *
 * > "Se a contratada usinar e realizar a aplicação ... o critério será aplicado
 * > para os seguintes parâmetros de controle: Granulometria; Teor de Betume;
 * > Grau de Compactação; Condição de conforto (IRI); Condição de segurança."
 * > — critério de aplicação do Fator de Pagamento
 *
 * O `cenario_contratual` é uma coluna em `lote_usinagem` (default
 * `usinagem_aplicacao`). O `calculaFP` lê o cenário e compõe apenas os
 * parâmetros relevantes a partir do catálogo de fases.
 */

import type { ParametroFPChave } from "./parametros_fp";
import { isOneOf } from "@/lib/domain/lista";

// ----------------------------------------------------------------------------
// Cenários
// ----------------------------------------------------------------------------

export type CenarioContratual =
  | "usinagem_aplicacao"
  | "so_usinagem"
  | "so_aplicacao";

export const CENARIOS_CONTRATUAIS: readonly CenarioContratual[] = [
  "usinagem_aplicacao",
  "so_usinagem",
  "so_aplicacao",
];

export const CENARIO_LABEL: Readonly<Record<CenarioContratual, string>> = {
  usinagem_aplicacao: "Usinagem + Aplicação",
  so_usinagem: "Somente usinagem",
  so_aplicacao: "Somente aplicação",
};

/**
 * Parâmetros FP aplicáveis por cenário contratual.
 *
 * A composição reflete literalmente a tabela da norma:
 *   - usinagem_aplicacao → todos os 5
 *   - so_usinagem        → granulometria + teor_betume (controles de usina)
 *   - so_aplicacao       → GC + IRI + segurança (controles de pista)
 */
export const PARAMETROS_POR_CENARIO: Readonly<
  Record<CenarioContratual, readonly ParametroFPChave[]>
> = Object.freeze({
  usinagem_aplicacao: [
    "granulometria",
    "teor_betume",
    "grau_compactacao",
    "iri_conforto",
    "seguranca",
  ],
  so_usinagem: ["granulometria", "teor_betume"],
  so_aplicacao: ["grau_compactacao", "iri_conforto", "seguranca"],
});

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

export function isCenarioContratual(value: string): value is CenarioContratual {
  return isOneOf(CENARIOS_CONTRATUAIS, value);
}

/**
 * Retorna os parâmetros FP aplicáveis a um cenário contratual.
 * Usado pelo `calculaFP` para filtrar quais parâmetros buscar dados.
 */
export function parametrosDoCenario(
  cenario: CenarioContratual
): readonly ParametroFPChave[] {
  return PARAMETROS_POR_CENARIO[cenario];
}
