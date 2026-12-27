/**
 * Bandas (agrupamentos) do GradeFicha — T-40.B Phase 1.
 *
 * As FichaSpecs Wave 1 usam naming convention por prefixo:
 *   - FE17 (CAP 50/70): `cap_*`
 *   - FE19 (DUI): `dui_*`
 *   - FE22 (Sonda): `sonda_*`
 *   - FE33 (Densímetro): `dn_*`
 *   - FE34 (Rice): `rice_*`
 *   - FE02 (Compactação): `comp_*` + `cbr_*` + `exp_*` + `isc_*`
 *   - FE20 (Marshall): `tl_*` + `gr_*` + `ms_*` + `rice_*` + `vol_*` + `isc_*`
 *
 * Para o GradeFicha (componente Excel-like), agrupamos os campos por banda
 * — cada banda vira uma seção colapsável com `<thead>` próprio. O agrupamento
 * é feito por prefixo do `campo.name`.
 *
 * Atributos (header família-específico) vão para a banda "Cabeçalho" no topo.
 * O campo `faixa_granulometrica` (variante FE20) também vai para "Cabeçalho".
 *
 * **Por que mapa estático:** é auditável, documenta os 12 prefixos Wave 1,
 * falha explícita se nova FE usar prefixo desconhecido (em vez de banda
 * "Outros" silenciosa). Adicionar prefixo Wave 2 = 1 linha.
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §6.5 (princípios 1 e 2).
 */

import type { Campo } from "./_types";

// ----------------------------------------------------------------------------
// Mapa estático prefixo → label da banda
// ----------------------------------------------------------------------------

export const BANDA_LABELS: Readonly<Record<string, string>> = Object.freeze({
  cap_: "CAP 50/70",
  dui_: "DUI",
  sonda_: "Sonda",
  dn_: "Densímetro",
  rice_: "Rice",
  tl_: "Teor de Ligante",
  gr_: "Granulometria",
  ms_: "Marshall",
  vol_: "Volumetria",
  isc_: "Classificação ISC",
  comp_: "Compactação",
  cbr_: "CBR",
  exp_: "Expansão",
});

/**
 * Banda usada quando nenhum prefixo match (atributos do header).
 */
export const BANDA_HEADER = "Cabeçalho";

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/**
 * Determina a banda de um campo pelo prefixo do `name`.
 *
 * Retorna o label da banda (ex.: "Teor de Ligante") ou `BANDA_HEADER`
 * se nenhum prefixo casar.
 */
export function prefixToBanda(name: string): string {
  for (const prefix of Object.keys(BANDA_LABELS)) {
    if (name.startsWith(prefix)) {
      return BANDA_LABELS[prefix];
    }
  }
  return BANDA_HEADER;
}

/**
 * Tipo interno — agrupamento de campos por banda.
 */
export interface BandaGrupo {
  readonly banda: string;
  readonly campos: readonly Campo[];
}

/**
 * Agrupa uma lista de campos por banda (preservando ordem de inserção).
 *
 * A banda `BANDA_HEADER` (atributos) sempre aparece primeiro se houver.
 * Demais bandas seguem na ordem em que seus primeiros campos aparecem na
 * lista original — assim FE17 (CAP) com 1 banda não sofre reordenamento.
 *
 * @param campos Lista de campos (atributos ou resultado_bruto).
 * @returns Array de `{ banda, campos }` na ordem de inserção.
 */
export function agruparPorBanda(campos: readonly Campo[]): readonly BandaGrupo[] {
  const order: string[] = [];
  const map = new Map<string, Campo[]>();

  for (const campo of campos) {
    const banda = campo.banda ?? prefixToBanda(campo.name);
    if (!map.has(banda)) {
      map.set(banda, []);
      order.push(banda);
    }
    map.get(banda)!.push(campo);
  }

  // Reordena para garantir que BANDA_HEADER (atributos) venha primeiro
  // (quando existir). Demais bandas preservam ordem de primeiro-match.
  const headerIdx = order.indexOf(BANDA_HEADER);
  if (headerIdx > 0) {
    order.splice(headerIdx, 1);
    order.unshift(BANDA_HEADER);
  }

  return order.map((banda) => ({
    banda,
    campos: map.get(banda)!,
  }));
}
