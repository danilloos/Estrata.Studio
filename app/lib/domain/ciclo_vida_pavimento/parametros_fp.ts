/**
 * Parâmetros do Fator de Pagamento (FP) — T-32.
 *
 * O motor FP (`lib/domain/fator-pagamento/lookup.ts`) consome `ParametroInput`
 * com `parametro` (chave), `LSE`, `LIE` e amostras. Este catálogo mapeia as
 * chaves canônicas do motor para:
 *   - o tipo de ensaio que alimenta cada parâmetro (`ensaio.tipo`),
 *   - os limites de especificação (LSE/LIE) default por faixa de aceitação do contrato,
 *   - flag `ativo_wave1` indicando se há FE catalogada para o parâmetro hoje.
 *
 * **Cálculo parcial (Wave 1):** apenas granulometria, teor_betume e
 * grau_compactacao têm FEs Wave 1 (FE20, FE22/FE33). IRI e segurança ficam
 * definidos no catálogo mas sem dados até FE24 (Merlin) e o ensaio de
 * segurança entrarem em Wave 2. O `calculaFP` retorna `paramsSemDados`
 * informativo — não bloqueia o cálculo parcial.
 *
 * Fonte: faixas de aceitação e parâmetros FP do contrato.
 */

// ----------------------------------------------------------------------------
// Chaves canônicas de parâmetros FP (mesmas strings do motor lookup.ts)
// ----------------------------------------------------------------------------

export type ParametroFPChave =
  | "granulometria"
  | "teor_betume"
  | "grau_compactacao"
  | "iri_conforto"
  | "seguranca";

export const PARAMETROS_FP_CHAVES: readonly ParametroFPChave[] = [
  "granulometria",
  "teor_betume",
  "grau_compactacao",
  "iri_conforto",
  "seguranca",
];

export const PARAMETRO_FP_LABEL: Readonly<Record<ParametroFPChave, string>> = {
  granulometria: "Granulometria",
  teor_betume: "Teor de betume (ligante)",
  grau_compactacao: "Grau de compactação",
  iri_conforto: "Conforto (IRI)",
  seguranca: "Segurança",
};

// ----------------------------------------------------------------------------
// Especificação de um parâmetro
// ----------------------------------------------------------------------------

/**
 * Definição de um parâmetro FP para lookup.
 *
 * `ativo_wave1 = false` significa que o parâmetro está modelado (limites
 * definidos) mas não há FE catalogada para alimentá-lo ainda — o `calculaFP`
 * o lista em `paramsSemDados` sem incluir no cálculo.
 */
export interface ParametroFPSpec {
  chave: ParametroFPChave;
  label: string;
  /**
   * Tipo(s) de ensaio que alimentam este parâmetro (match com `ensaio.tipo`
   * case-insensitive). Array porque granulometria pode vir de tipos variados.
   */
  tipos_enSAio: readonly string[];
  /** Limite Superior de Especificação default. `null` = sem teto (Ps = 100). */
  lse: number | null;
  /** Limite Inferior de Especificação default. `null` = sem piso (Pi = 100). */
  lie: number | null;
  /** Unidade para exibição (não entra no cálculo). */
  unidade: string;
  /** Norma de origem dos limites. */
  norma: string;
  /** Há FE Wave 1 catalogada para alimentar este parâmetro? */
  ativo_wave1: boolean;
  /**
   * Para granulometria: o motor FP consome sub-amostras por peneira. Esta
   * flag indica que o parâmetro é multi-peneira (formato especial no input).
   */
  multipeneira?: boolean;
}

// ----------------------------------------------------------------------------
// Catálogo de parâmetros FP
// ----------------------------------------------------------------------------

/**
 * Catálogo canônico de parâmetros FP com limites default por norma.
 *
 * **Limites (LSE/LIE):** valores default das faixas de aceitação típicas
 * de CBUQ. São defaults — contratos específicos podem
 * sobrescrever via `cenario_contratual` customizado (futuro: CRUD admin).
 * O motor FP trata `null` como "sem teto/piso" (Ps/Pi = 100).
 *
 * **Granulometria** é multi-peneira: cada peneira tem seu próprio LSE/LIE
 * (faixa granulométrica do projeto de dosagem). Os limites aqui são
 * referenciais; o `calculaFP` resolve os limites por peneira a partir do
 * `projeto_dosagem.curva_granular` quando disponível, com fallback nestes.
 */
export const PARAMETROS_FP: readonly ParametroFPSpec[] = [
  {
    chave: "teor_betume",
    label: "Teor de betume",
    tipos_enSAio: ["teor_de_ligante"],
    // Regra do teor de ligante: teor pode variar ±0,3% da dosagem. LSE/LIE relativos
    // ao teor alvo — o calculaFP offseta pelo teor_ligante_alvo do lote.
    // Defaults abaixo são as janelas absolutas típicas; calculaFP ajusta.
    lse: null, // resolvido no calculaFP: teor_alvo + 0.3
    lie: null, // resolvido no calculaFP: teor_alvo - 0.3
    unidade: "%",
    norma: "Tolerância de ±0,3% do teor de dosagem",
    ativo_wave1: true,
  },
  {
    chave: "granulometria",
    label: "Granulometria",
    tipos_enSAio: ["granulometria"],
    // Limites por peneira resolvidos no calculaFP a partir do projeto de
    // dosagem. Defaults nulos — granulometria sem faixa definida não calcula.
    lse: null,
    lie: null,
    unidade: "% retido acum.",
    norma: "Faixa granulométrica do projeto",
    ativo_wave1: true,
    multipeneira: true,
  },
  {
    chave: "grau_compactacao",
    label: "Grau de compactação",
    tipos_enSAio: ["grau_compactacao"],
    // Regra do GC: aceito entre 97% e 101% (faixa de aceitação estatística).
    lse: 101,
    lie: 97,
    unidade: "%",
    norma: "Faixa de aceitação de 97%–101%",
    ativo_wave1: true,
  },
  {
    chave: "iri_conforto",
    label: "Conforto (IRI)",
    tipos_enSAio: ["iri_merlin"],
    // Regra de conforto: IRI < 1,92 m/km ou QI < 25 contagens/km. Sem teto.
    lse: null,
    lie: null, // resolvido no calculaFP conforme métrica (IRI vs QI)
    unidade: "m/km",
    norma: "IRI < 1,92 m/km",
    ativo_wave1: false, // FE24 Merlin não catalogado Wave 1
  },
  {
    chave: "seguranca",
    label: "Segurança",
    tipos_enSAio: ["seguranca_pista"],
    // Regra de segurança: remete a DNIT 031-ES / DER-SP ET-DE-P00/027.
    // Limite específico depende do ensaio (textura, fricção). Sem default.
    lse: null,
    lie: null,
    unidade: "—",
    norma: "DNIT 031-ES",
    ativo_wave1: false, // ensaio de segurança não catalogado Wave 1
  },
];

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

export function getParametroFP(chave: ParametroFPChave): ParametroFPSpec | null {
  return PARAMETROS_FP.find((p) => p.chave === chave) ?? null;
}

/**
 * Lista os parâmetros FP ativos em Wave 1 (que têm FE catalogada para
 * alimentá-los). Usado pelo `calculaFP` para decidir quais parâmetros
 * incluir no cálculo real vs. listar como `paramsSemDados`.
 */
export function parametrosAtivosWave1(): ParametroFPSpec[] {
  return PARAMETROS_FP.filter((p) => p.ativo_wave1);
}

/**
 * Lista os parâmetros FP que estão modelados mas sem FE Wave 1 (IRI,
 * segurança). Retornados informativamente pelo `calculaFP`.
 */
export function parametrosSemDadosWave1(): ParametroFPSpec[] {
  return PARAMETROS_FP.filter((p) => !p.ativo_wave1);
}

/**
 * Dado um `ensaio.tipo`, retorna o parâmetro FP que ele alimenta (ou `null`
 * se o ensaio não mapeia para nenhum parâmetro FP). Match case-insensitive.
 *
 * Ex.: "teor_de_ligante" → "teor_betume"; "grau_compactacao" → "grau_compactacao".
 */
export function parametroFromTipoEnsaio(tipo: string): ParametroFPChave | null {
  const norm = tipo.trim().toLowerCase();
  for (const p of PARAMETROS_FP) {
    if (p.tipos_enSAio.some((t) => t.toLowerCase() === norm)) {
      return p.chave;
    }
  }
  return null;
}
