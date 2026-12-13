/**
 * Catálogo canônico de tipos de ensaio por família (T-25+).
 *
 * Spec mandatório — SPECS-Pavicycle.studio.md §M5-Lab:
 *   "Metadados do tipo (unidade, fórmula, faixa de aceite, normalização)
 *    vivem em `lib/domain/ensaio_catalogo.ts` — não em SQL disperso nem no
 *    cliente."
 *
 * **Escopo (9 FEs / 11 entries; a da FE33 é controle de processo,
 * `obrigatorio_lote: false` — T-187):** Wave 1 crítico FE20, FE22, FE33, FE19,
 * FE34, FE02, FE17 + concreto Portland FE07, FE08 (T-67). Demais FEs (Wave 2/3/4 — 19 fichas restantes) ficam
 * para T-40, que entregará `lib/domain/ficha_catalogo/` com specs completas
 * (fórmulas, campos, variantes). A assinatura deste catálogo será
 * preservada — substituição drop-in.
 *
 * **Autoridade:** normas confirmadas em
 * `SPECS-Pavicycle.studio.md §M5-Fichas` (matriz FE×Norma×R-*
 * linhas 78-101 + §5.2/5.3). Catálogo interno do PaviCycle.
 *
 * **Não é barreira de segurança.** O DB `ensaio.tipo`/`ensaio.norma` seguem
 * TEXT livre (migration 0006 — sem CHECK). Este catálogo é:
 *   1. UX-layer: alimenta `<datalist>` no `EnsaioFormPanel` (sugestões
 *      filtradas por familia + auto-fill de norma);
 *   2. Dicionário compartilhado: source-of-truth para
 *      `lib/pendencia/catalogo_ensaio_obrigatorio.ts` (T-24.B), que deriva
 *      suas regras `(familia, etapa) → tipos[]/fe_codes[]` a partir daqui.
 *
 * Tipos fora do catálogo (legacy, atípicos, ou ainda não catalogados em
 * Wave 2+) continuam aceitos pelo form e pelo DB — apenas não recebem
 * auto-fill e não resolvem pendências T-24.B.
 *
 * `inferFamiliaFromTipoLigante` (em catalogo_ensaio_obrigatorio.ts) NÃO é
 * derivado daqui — vive isolado porque opera sobre `tipo_ligante` (campo
 * do projeto_dosagem), não sobre `ensaio.tipo`.
 */

import type { EnsaioEtapa, EnsaioFamilia } from "@/lib/ensaio/status";

// ----------------------------------------------------------------------------
// Tipos
// ----------------------------------------------------------------------------

/**
 * Entry do catálogo — um tipo de ensaio canônico.
 *
 * `tipo_slug` é a chave de match com `ensaio.tipo` (igualdade
 * case-insensitive após normalização lower+trim em `findEntryByTipo`).
 * `fe_codes` é array (1+ códigos) porque um tipo pode cobrir mais de uma
 * ficha (métodos alternativos para o mesmo ensaio).
 *
 * `obrigatorio_lote` (default `true`): `false` marca ensaio de controle de
 * processo — aparece no datalist do form e no plano de amostragem, mas NÃO
 * gera pendência de amarração do lote (`catalogo_ensaio_obrigatorio.ts` o
 * ignora). T-187: a FE33 (densímetro) é controle de processo; a aceitação do
 * lote é pelo testemunho FE22 (política do cliente, asfalto 14).
 */
export interface EnsaioCatalogoEntry {
  readonly tipo_slug: string;
  readonly label: string;
  readonly familia: EnsaioFamilia;
  readonly etapa: EnsaioEtapa;
  readonly fe_codes: readonly string[];
  readonly norma?: string;
  readonly unidade?: string;
  readonly obrigatorio_lote?: boolean;
}

// ----------------------------------------------------------------------------
// Catálogo (11 entries / 9 FEs: Wave 1 + concreto FE07/FE08)
// ----------------------------------------------------------------------------
//
// ORDEM IMPORTA: a derivação em `catalogo_ensaio_obrigatorio.ts` agrupa por
// (familia, etapa) preservando a ordem de inserção, e os testes T-24.B
// (`catalogo_ensaio_obrigatorio.test.ts:23-58`) usam `.toEqual([...])` com
// igualdade exata e ordenada. Reordenar entries aqui quebra o regression
// gate sem tocar no arquivo de teste.

export const ENSAIO_CATALOGO: readonly EnsaioCatalogoEntry[] = [
  // --- misturas_asfalticas / usinagem — FE20 ---
  {
    tipo_slug: "teor_de_ligante",
    label: "Teor de ligante",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    fe_codes: ["FE20"],
    norma: "DNER-ME 053/94",
    unidade: "%",
  },
  {
    tipo_slug: "granulometria",
    label: "Granulometria",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    fe_codes: ["FE20"],
    norma: "DNER-ME 053/94",
    unidade: "%",
  },
  {
    tipo_slug: "marshall_estabilidade",
    label: "Estabilidade Marshall",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    fe_codes: ["FE20"],
    norma: "ASTM D6307",
    unidade: "kN",
  },
  // --- misturas_asfalticas / aplicacao — FE22 (aceitação) + FE33 (processo) ---
  {
    tipo_slug: "grau_compactacao",
    label: "Grau de compactação",
    familia: "misturas_asfalticas",
    etapa: "aplicacao",
    fe_codes: ["FE22"],
    norma: "DNIT 031/2024-ES §7.3.1 (testemunho, DNIT 428/2022-ME)",
    unidade: "%",
  },
  // FE33: controle de processo calibrado por traço — não aceita lote (T-187).
  {
    tipo_slug: "densidade_densimetro_nn",
    label: "Densidade in situ por densímetro não nuclear (controle de processo)",
    familia: "misturas_asfalticas",
    etapa: "aplicacao",
    fe_codes: ["FE33"],
    norma: "DNIT 431/2020-ME",
    unidade: "g/cm³",
    obrigatorio_lote: false,
  },
  // --- misturas_asfalticas / laboratorio — FE19 + FE34 ---
  {
    tipo_slug: "dui",
    label: "Danos por Umidade Induzida",
    familia: "misturas_asfalticas",
    etapa: "laboratorio",
    fe_codes: ["FE19"],
    norma: "DNIT 180/2018-ME (equivalente AASHTO T283)",
    unidade: "%",
  },
  {
    tipo_slug: "rice",
    label: "Densidade máxima Rice",
    familia: "misturas_asfalticas",
    etapa: "laboratorio",
    fe_codes: ["FE34"],
    norma: "DNIT 427/2020-ME (equivalente ASTM D2041)",
    unidade: "g/cm³",
  },
  // --- solos_agregados / laboratorio — FE02 ---
  {
    tipo_slug: "compactacao_isc_cbr",
    label: "Compactação ISC/CBR e Expansão",
    familia: "solos_agregados",
    etapa: "laboratorio",
    fe_codes: ["FE02"],
    norma: "DNIT 164/2013-ME",
    unidade: "%",
  },
  // --- ligantes / laboratorio — FE17 ---
  {
    tipo_slug: "caracterizacao_cap_50_70",
    label: "Caracterização CAP 50/70",
    familia: "ligantes",
    etapa: "laboratorio",
    fe_codes: ["FE17"],
    norma: "DNIT 155/2010-ME · DNIT 131/2010-ME (espec. DNIT 095/2006-EM)",
  },
  // --- concreto_portland / laboratorio — FE07 + FE08 (T-67) ---
  {
    tipo_slug: "compressao_axial",
    label: "Compressão axial (CP cilíndrico)",
    familia: "concreto_portland",
    etapa: "laboratorio",
    fe_codes: ["FE07"],
    norma: "ABNT NBR 5739",
    unidade: "MPa",
  },
  {
    tipo_slug: "tracao_flexao",
    label: "Tração na flexão (CP prismático)",
    familia: "concreto_portland",
    etapa: "laboratorio",
    fe_codes: ["FE08"],
    norma: "ABNT NBR 12142",
    unidade: "MPa",
  },
] as const;

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

/**
 * Entries do catálogo para uma familia. Vazio para familias sem Wave 1
 * (concreto_portland, geral) — o form mostra datalist sem sugestões e
 * segue aceitando texto livre.
 */
export function entriesByFamilia(
  familia: EnsaioFamilia
): readonly EnsaioCatalogoEntry[] {
  return ENSAIO_CATALOGO.filter((e) => e.familia === familia);
}

/**
 * Encontra a entry do catálogo pelo `ensaio.tipo` (case-insensitive após
 * trim). Retorna `null` para tipos fora do catálogo (legacy, atípicos,
 * ainda não catalogados). Usado pelo `EnsaioFormPanel` para auto-fill de
 * norma quando o usuário seleciona um tipo catalogado.
 */
export function findEntryByTipo(tipo: string): EnsaioCatalogoEntry | null {
  const key = tipo.trim().toLowerCase();
  if (!key) return null;
  return ENSAIO_CATALOGO.find((e) => e.tipo_slug === key) ?? null;
}

/**
 * O tipo informado consta no catálogo para a familia indicada?
 *
 * Usado pelo `EnsaioFormPanel` para exibir hint de mismatch quando o
 * usuário troca a familia e o tipo atual não pertence à nova familia.
 * Tipos legacy/atípicos retornam `false` (sem hint invasiva — apenas
 * tipos catalogados em outra familia acionam o aviso).
 */
export function isTipoInCatalogForFamilia(
  tipo: string,
  familia: EnsaioFamilia
): boolean {
  const entry = findEntryByTipo(tipo);
  return entry !== null && entry.familia === familia;
}
