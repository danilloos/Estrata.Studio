/**
 * Index do catálogo de Fichas de Ensaios (T-40.0 + T-40.NN.1..4).
 *
 * Mapa `fe_code → FichaSpec`. Cada FE declarada em arquivo próprio
 * (`FE17_cap_50_70.ts`, etc.) exporta uma constante e é registrada aqui.
 *
 * Wave 1 — coverage completa (7/7 FEs):
 *   - **FE17** (CAP 50/70, 18 fórmulas) — T-40.0, prova de arquitetura; T-187 (Brookfield, fulgor e pós-RTFOT).
 *   - **FE19** (DUI, 51 fórmulas) — T-40.NN.1, AASHTO T283 (R9); T-187 (saturação exata por CP, RT por carga, Var por CP).
 *   - **FE22** (Sonda Rotativa, 10 fórmulas) — T-40.NN.1 (R4); T-187 (GC pela Gmb de projeto).
 *   - **FE33** (Densímetro NN, 10 fórmulas) — T-40.NN.1 (R4); T-187 (GC pela Gmb de projeto).
 *   - **FE34** (Rice Test, 11 fórmulas) — T-40.NN.1, base para FE22/FE33 (R1+R3).
 *   - **FE02** (Compactação ISC/CBR, 86 fórmulas em 2 abas flat) — T-40.NN.2 (R5).
 *   - **FE20** (Teor Ligante + Granulometria + Marshall, 141 fórmulas + 4
 *     variantes de faixa granulométrica) — T-40.NN.3, DNER-ME 053/94 +
 *     ASTM D6307 + ASTM D2041 (R1+R3+R4+R5+R7). Único caso Wave 1 que
 *     exercita a infraestrutura de `variantes[]` do `_types.ts`. T-187:
 *     volumetria DNIT 449/2024-PRO (Gse/Pba/Pbe, F/A), estabilidade corrigida,
 *     absorção e Gmb do grupo; série de peneiras da DNIT 031/2024-ES Tab. 1,
 *     curva de projeto e faixa de trabalho (Tab. 3), RT mínima configurável.
 *
 * Wave 2 (T-40.NN.4 + T-40.NN.5) — **COMPLETA, 5/5 FEs**:
 *   - **FE14** (Asfalto-Borracha, 15 fórmulas) — DNER-EM 095/94 (R20-R27).
 *   - **FE15** (CAP Polímero 60/85, 13 fórmulas) — ABNT NBR 15184 (R11-R19).
 *   - **FE18** (Temperatura Usina, 3 colunas calculadas por linha) — T-40.NN.5, primeira
 *     FE a usar `table_log_rows` (log repetitivo — N linhas/dia, tamanho
 *     dinâmico, ao contrário de `table_replicates` que tem shape fixo).
 *   - **FE21** (Execução Pista, 4 status por linha) — log de execução em campo.
 *   - **FE24** (Merlin IRI/QI, 5 fórmulas por linha) — segundo caso de
 *     `table_log_rows`: mistura campo de linha + atributo de ficha
 *     (`fator_correcao`, constante de calibração do equipamento).
 *
 * Concreto Portland (T-67):
 *   - **FE07** (Compressão axial, 12 fórmulas) e **FE08** (Tração na flexão,
 *     5 fórmulas).
 *
 * `table_log_rows` (T-40.NN.5): fichas de log repetitivo têm
 * `spec.formulas = []` — o cálculo por linha roda via
 * `calcularLinhasLog(colunas, atributos, linhas)` em `_helpers.ts`, fora
 * de `calcular()`. UI (GradeFicha renderizar add/remove linha) ainda não
 * implementada — fase backend+testes primeiro.
 *
 * **Relação com `lib/domain/ensaio_catalogo.ts`:** complementar, não
 * substitutivo. `ensaio_catalogo.ts` (shallow — UX datalist + norma)
 * permanece intacto. Este `ficha_catalogo/` deep-spec (campos + fórmulas +
 * validações) é a camada abaixo — lookup via `getSpec(fe_code)`.
 *
 * **Contagem fórmulas Wave 1 completa:** 9 + 9 + 6 + 6 + 6 + 93 + 85 =
 * **214 fórmulas** distribuídas em 7 FEs deep-spec.
 * **Wave 2 (parcial):** +10 (FE14) +12 (FE15) = **236 (Wave 1+2 original)** totais.
 * Total atual: 372 fórmulas (inventário T-182, 2026-10-20; +4 na FE22, +4 na FE33, +1 e −8 na FE02 — aba 2 nos 5 CPs da curva —, +38 na FE19 — saturação exata, RT e Var por CP —, +5 na FE34 — três determinações, Gmm médio e réplicas —, +14 na FE20 — Gse/Pba/Pbe, estabilidade corrigida e espessura, absorção e Gmb do grupo —, +39 na FE20 — 12 peneiras da DNIT 031/2024-ES Tab. 1, curva de projeto e faixa de trabalho —, +4 na FE14 — status por tipo_ab e IST —, +1 na FE15 — IST —, +9 na FE17 — Brookfield, fulgor e pós-RTFOT —, T-187).
 *
 * **Variantes Wave 1:** FE20 tem 4 variantes de faixa granulométrica — as
 * faixas da DNIT 031/2024-ES Tab. 1 (`a_25`, `b_19`, `c_12_5`, `d_9_5`; T-187,
 * Ruling R3-4: as 10 antigas saíram) — resolvidas via
 * `getSpec(fe_code, variante)` que aplica deep-merge field-level por nome.
 */

import type { FichaSpec } from "./_types";
import { FE17_CAP_50_70 } from "./FE17_cap_50_70";
import { FE19_DUI } from "./FE19_dui";
import { FE22_SONDA_ROTATIVA } from "./FE22_sonda_rotativa";
import { FE33_DENSIMETRO_NN } from "./FE33_densimetro_nn";
import { FE34_RICE } from "./FE34_rice";
import { FE36_UMIDADE } from "./FE36_umidade";
import { FE06_EQUIVALENTE_AREIA } from "./FE06_equivalente_areia";
import { FE38_TEXTURA } from "./FE38_textura";
import { FE12_INDICE_FORMA } from "./FE12_indice_forma";
import { FE09_GRANULOMETRIA_AGREGADOS } from "./FE09_granulometria_agregados";
import { FE02_COMPACTACAO_ISC_CBR } from "./FE02_compactacao_isc_cbr";
import { FE20_TEOR_GRANUL_MARSHALL } from "./FE20_teor_granul_marshall";
import { FE14_ASFALTO_BORRACHA } from "./FE14_asfalto_borracha";
import { FE15_CAP_POLIMERO_6085 } from "./FE15_cap_polimero_6085";
import { FE18_TEMPERATURA_USINA } from "./FE18_temperatura_usina";
import { FE21_EXECUCAO_PISTA } from "./FE21_execucao_pista";
import { FE24_MERLIN_IRI } from "./FE24_merlin_iri";
import { FE04_COMPACTACAO_IN_SITU } from "./FE04_compactacao_in_situ";
import { FE07_COMPRESSAO_AXIAL } from "./FE07_compressao_axial";
import { FE08_TRACAO_FLEXAO } from "./FE08_tracao_flexao";

// ----------------------------------------------------------------------------
// Catálogo canônico (map fe_code → spec)
// ----------------------------------------------------------------------------
//
// As chaves são normalizadas UPPERCASE no mapa. `getSpec()` em `_helpers.ts`
// faz trim().toUpperCase() antes do lookup.
//
// Adicionar nova FE: criar `FEXX_slug.ts` exportando const + registrar aqui.
// Cada spec já sai de `comFaixas` (grupo de grandeza de cada campo numérico: bloqueio e aviso).

export const FICHA_CATALOG: Readonly<Record<string, FichaSpec>> = Object.freeze({
  FE02: FE02_COMPACTACAO_ISC_CBR,
  FE04: FE04_COMPACTACAO_IN_SITU,
  FE07: FE07_COMPRESSAO_AXIAL,
  FE08: FE08_TRACAO_FLEXAO,
  FE14: FE14_ASFALTO_BORRACHA,
  FE15: FE15_CAP_POLIMERO_6085,
  FE17: FE17_CAP_50_70,
  FE18: FE18_TEMPERATURA_USINA,
  FE19: FE19_DUI,
  FE20: FE20_TEOR_GRANUL_MARSHALL,
  FE21: FE21_EXECUCAO_PISTA,
  FE24: FE24_MERLIN_IRI,
  FE22: FE22_SONDA_ROTATIVA,
  FE33: FE33_DENSIMETRO_NN,
  FE34: FE34_RICE,
  FE36: FE36_UMIDADE,
  FE06: FE06_EQUIVALENTE_AREIA,
  FE38: FE38_TEXTURA,
  FE12: FE12_INDICE_FORMA,
  FE09: FE09_GRANULOMETRIA_AGREGADOS,
});

// ----------------------------------------------------------------------------
// Helpers exportados (lookup)
// ----------------------------------------------------------------------------

/**
 * Lista todos os fe_codes catalogados. Útil para loops de UI (ex.: datalist).
 */
export function listFeCodes(): readonly string[] {
  return Object.keys(FICHA_CATALOG).sort();
}

/**
 * Verifica se um fe_code está catalogado (deep-spec completa).
 *
 * Diferente de `ensaio_catalogo.ts` (shallow), este retorna true APENAS se a
 * spec completa (campos + fórmulas + validações) está declarada.
 */
export function isCatalogedDeep(fe_code: string): boolean {
  const normalized = fe_code.trim().toUpperCase();
  return normalized in FICHA_CATALOG;
}

/**
 * Rótulo humano de uma FE para a UI.
 *
 * **Regra de produto (2026-08-20, verbal do usuário): o sistema mostra o
 * NOME da ficha, não o código — "FE02" sozinho não diz nada a quem opera.
 * Vale para todo o sistema, todos os módulos.**
 *
 * Existe como função única porque a regra já tinha sido implementada de 5
 * jeitos diferentes em 4 arquivos, dois deles com fallback quebrado
 * (`"FE02 — —"` e `"FE02 — undefined"` para FE não catalogada). Regra global
 * espalhada é regra que diverge — achado do /ponytail-review.
 *
 * @param withCode `true` (default) → `"FE02 — Compactação ISC/CBR"`, para
 *   listas e seletores onde o código ainda ajuda a localizar. `false` →
 *   só o título, para cabeçalhos onde o código já aparece ao lado.
 *   FE sem spec catalogada cai no código puro nos dois casos.
 */
export function feLabel(fe_code: string, withCode = true): string {
  const titulo = FICHA_CATALOG[fe_code.trim().toUpperCase()]?.titulo;
  if (!titulo) return fe_code;
  return withCode ? `${fe_code} — ${titulo}` : titulo;
}
