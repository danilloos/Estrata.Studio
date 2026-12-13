/**
 * Etapas macro do ciclo de vida do pavimento (T-32).
 *
 * Fonte: procedimento de Controle de Qualidade + critério de aplicação
 * de Fator de Pagamento.
 *
 * O pavimento passa por **3 fases executivas** sequenciais, cada uma com
 * ensaios obrigatórios e um gate de liberação:
 *
 *   Dosagem (laboratório)  →  Usinagem (produção do lote)  →  Aplicação (pista)
 *
 * A fase de **Aplicação** subdivide-se em **sub-etapas por camada** da
 * estrutura do pavimento (bottom-up): subleito → sub_base → base → capa.
 * Cada camada deve ser liberada antes de a camada superior iniciar
 * (restrição validada pela máquina de transição, não por bloqueio automático
 * de dados — a liberação é manual pelo gestor).
 *
 * **FP (Fator de Pagamento):** só se aplica a camadas de CBUQ (base + capa)
 * que passam por Usinagem. Subleito/sub-base são aceitos por critério
 * CBR/compactação (sem método estatístico DNIT).
 *
 * **Liberação é manual** (decisão de produto 2026-08-09): o sistema mostra
 * um checklist de ensaios obrigatórios (realizados vs. pendentes), mas o
 * gate formal é um botão de transição de status acionado pelo gestor —
 * mesmo padrão de `LoteStatusActions` (T-16.x). Não há bloqueio automático
 * de dados por ensaio faltante.
 */

import type { EnsaioFamilia } from "@/lib/ensaio/status";

// ----------------------------------------------------------------------------
// Camadas do pavimento (sub-etapas da fase Aplicação)
// ----------------------------------------------------------------------------

/**
 * Camada estrutural do pavimento, da base para o topo.
 *
 * Ordenada bottom-up — a ordem do enum reflete a sequência construtiva.
 * `podeAvancarPara(camada)` usa esta ordem para validar que a camada
 * inferior foi liberada antes de允许 a superior.
 */
export type CamadaPavimento = "subleito" | "sub_base" | "base" | "capa";

export const CAMADAS_PAVIMENTO: readonly CamadaPavimento[] = [
  "subleito",
  "sub_base",
  "base",
  "capa",
];

export const CAMADA_LABEL: Readonly<Record<CamadaPavimento, string>> = {
  subleito: "Subleito",
  sub_base: "Sub-base",
  base: "Base",
  capa: "Capa (rolamento)",
};

/**
 * Índice bottom-up da camada (0 = mais profunda). Usado para validar
 * sequência: uma camada só pode ser liberada se todas as inferiores (índice
 * menor) estiverem liberadas.
 */
export function camadaOrdem(camada: CamadaPavimento): number {
  return CAMADAS_PAVIMENTO.indexOf(camada);
}

/**
 * Lista as camadas que devem estar liberadas antes da camada-alvo poder
 * iniciar/aplicar. Para `subleito` (índice 0), retorna [].
 *
 * Ex.: `camadasAnteriores("base")` → ["subleito", "sub_base"].
 */
export function camadasAnteriores(camada: CamadaPavimento): CamadaPavimento[] {
  const idx = camadaOrdem(camada);
  return CAMADAS_PAVIMENTO.slice(0, idx);
}

// ----------------------------------------------------------------------------
// Fases executivas
// ----------------------------------------------------------------------------

export type FaseExecutiva = "dosagem" | "usinagem" | "aplicacao";

export const FASE_LABEL: Readonly<Record<FaseExecutiva, string>> = {
  dosagem: "Dosagem",
  usinagem: "Usinagem",
  aplicacao: "Aplicação",
};

/**
 * Entidade do banco que ancora cada fase (onde o status de liberação vive).
 * - `dosagem`   → `projeto_dosagem.status` (rascunho/valido/aprovado/obsoleto)
 * - `usinagem`  → `lote_usinagem.status` (rascunho/valido/bloqueado/liberado)
 * - `aplicacao` → `aplicacao_cbuq.status` (rascunho/em_execucao/liberada/rejeitada)
 */
export type EntidadeAncora = "projeto_dosagem" | "lote_usinagem" | "aplicacao_cbuq";

// ----------------------------------------------------------------------------
// Especificação de uma fase para uma família/camada
// ----------------------------------------------------------------------------

/**
 * Tipo de ensaio obrigatório para liberar a fase, com a norma de origem
 * (rastreabilidade normativa — tabela resumo de ensaios e controles do contrato).
 */
export interface EnsaioObrigatorio {
  /** Chave para match com `ensaio.tipo` (case-insensitive após trim). */
  tipo: string;
  /** Código FE de origem (rastreabilidade contratual). */
  fe_code: string;
  /** Norma de referência (ex.: "DNER-ME 053/94"). */
  norma: string;
  /** Rótulo amigável para o checklist UI. */
  label: string;
}

/**
 * Definição de uma fase executiva para um contexto (família + camada, quando
 * aplicável). Contém os ensaios obrigatórios para liberar a fase e quais
 * parâmetros FP se aplicam (quando a fase tem FP).
 */
export interface FaseSpec {
  fase: FaseExecutiva;
  /** Família de ensaio à qual a fase se aplica. */
  familia: EnsaioFamilia;
  /**
   * Camada do pavimento — só relevante para `fase = "aplicacao"`. `null`
   * para dosagem/usinagem (não são camada-específicas).
   */
  camada: CamadaPavimento | null;
  /** Ensaios obrigatórios para liberar a fase (checklist). */
  ensaios: readonly EnsaioObrigatorio[];
  /**
   * Parâmetros FP aplicáveis a esta fase (chaves de `parametros_fp.ts`).
   * Vazio quando a fase não tem FP (dosagem; aplicação em subleito/sub_base).
   */
  parametros_fp: readonly string[];
  /** Entidade onde o status de liberação desta fase vive. */
  ancora: EntidadeAncora;
}

// ----------------------------------------------------------------------------
// Catálogo de fases (tabela resumo de ensaios + critério de FP do contrato)
// ----------------------------------------------------------------------------

/**
 * Catálogo canônico de fases executivas × família × camada.
 *
 * **A tabela resumo de ensaios e controles do contrato** define a frequência
 * e o método de cada ensaio por fase; o **critério de FP** define quais parâmetros FP
 * se aplicam por cenário contratual (a composição final por cenário é feita
 * em `cenario_contratual.ts`, que filtra este catálogo).
 *
 * Wave 1: foco em `misturas_asfalticas` (CBUQ) onde os 7 FEs catalogados
 * (FE17/19/20/22/33/34 + FE02 para solos) cobrem os ensaios obrigatórios.
 */
export const FASES_CATALOGO: readonly FaseSpec[] = [
  // ---- DOSAGEM (laboratório) ----------------------------------------------
  // Aprovação da mistura: Rice (Gmm), ligante (CAP), DUI, Marshall.
  // Sem FP em dosagem — o FP incide sobre usinagem+aplicação.
  {
    fase: "dosagem",
    familia: "misturas_asfalticas",
    camada: null,
    ancora: "projeto_dosagem",
    parametros_fp: [],
    ensaios: [
      {
        tipo: "rice",
        fe_code: "FE34",
        norma: "DNIT 427/2020-ME (equivalente ASTM D2041)",
        label: "Rice (densidade máx. teórica)",
      },
      {
        tipo: "caracterizacao_cap_50_70",
        fe_code: "FE17",
        norma:
          "DNIT 155/2010-ME (penetração) · DNIT 131/2010-ME (ponto de amolecimento); " +
          "espec. DNIT 095/2006-EM",
        label: "Caracterização do ligante (CAP)",
      },
      {
        tipo: "dui",
        fe_code: "FE19",
        norma: "DNIT 180/2018-ME (equivalente AASHTO T283)",
        label: "Danos por Umidade Induzida (DUI)",
      },
      {
        tipo: "marshall_estabilidade",
        fe_code: "FE20",
        norma: "DNIT 447/2024-ME (Marshall)",
        label: "Estabilidade + fluxo Marshall",
      },
    ],
  },

  // ---- USINAGEM (produção do lote) ----------------------------------------
  // Controle de teor, granulometria, temperatura. FP param: granul + teor.
  {
    fase: "usinagem",
    familia: "misturas_asfalticas",
    camada: null,
    ancora: "lote_usinagem",
    parametros_fp: ["granulometria", "teor_betume"],
    ensaios: [
      {
        tipo: "teor_de_ligante",
        fe_code: "FE20",
        norma: "DNER-ME 053/94 / DNIT 158/2011-ME + ASTM D6307",
        label: "Teor de ligante (extração)",
      },
      {
        tipo: "granulometria",
        fe_code: "FE20",
        norma: "DNIT 412/2025-ME",
        label: "Granulometria da mistura",
      },
    ],
  },

  // ---- APLICAÇÃO — subleito (solo in-situ/borrow, sem FP) -----------------
  // Controle tecnológico completo: caracterização + compactação + ISC/CBR +
  // expansão + umidade in-situ + grau de compactação.
  // Fonte: regra de reforço de subleito com fresado CBUQ + DNIT 164/172.
  // Sem FP — método estatístico DNIT é só para CBUQ; aceitação por ISC.
  {
    fase: "aplicacao",
    familia: "solos_agregados",
    camada: "subleito",
    ancora: "aplicacao_cbuq",
    parametros_fp: [],
    ensaios: [
      {
        tipo: "caracterizacao_solo",
        fe_code: "FE01",
        norma: "DNIT 459/2025-ME (granulometria) · DNER-ME 122/94 (LL) · DNER-ME 082/94 (LP)",
        label: "Caracterização do solo",
      },
      {
        tipo: "compactacao_isc_cbr",
        fe_code: "FE02",
        norma: "DNIT 164/2013-ME + DNIT 172/2016-ME",
        label: "Compactação + ISC/CBR + expansão",
      },
      {
        tipo: "grau_compactacao_subleito",
        fe_code: "FE22",
        norma: "DNIT 458/2025-ME (densidade in situ, frasco de areia)",
        label: "Grau de compactação (campo)",
      },
    ],
  },

  // ---- APLICAÇÃO — sub_base (solo-brita/FTC/FATC/cimentada, sem FP) -------
  // Controle tecnológico completo de bases estabilizadas.
  // Fonte: regras de FTC, FATC e solo-brita-cimento do contrato.
  // Sem FP — aceitação por ISC/CBR + resistência à compressão (cimentadas).
  {
    fase: "aplicacao",
    familia: "solos_agregados",
    camada: "sub_base",
    ancora: "aplicacao_cbuq",
    parametros_fp: [],
    ensaios: [
      {
        tipo: "caracterizacao_solo",
        fe_code: "FE01",
        norma: "DNIT 459/2025-ME",
        label: "Caracterização do material",
      },
      {
        tipo: "compactacao_isc_cbr",
        fe_code: "FE02",
        norma: "DNIT 164/2013-ME + DNIT 172/2016-ME",
        label: "Compactação + ISC/CBR + expansão",
      },
      {
        tipo: "grau_compactacao_subleito",
        fe_code: "FE22",
        norma: "DNIT 458/2025-ME (densidade in situ, frasco de areia)",
        label: "Grau de compactação (campo)",
      },
      // Resistência à compressão simples (para bases cimentadas FTC/FATC/solo-brita-cimento).
      // FE07/FE08 são concreto Portland — mesmo método aplica-se a bases cimentadas.
      // Fica no catálogo mesmo que Wave 1 não tenha FE específica para solos cimentados.
      {
        tipo: "resistencia_compressao_base",
        fe_code: "FE07",
        norma: "ABNT NBR 5739:2018",
        label: "Resistência à compressão simples",
      },
    ],
  },

  // ---- APLICAÇÃO — base (CBUQ faixa A/binder, com FP) ---------------------
  // Controle de aplicação do CBUQ em camada de base/binder.
  // GC é o parâmetro FP compulsório (critério de FP do contrato).
  // IRI/segurança tipicamente só em rolamento (capa).
  {
    fase: "aplicacao",
    familia: "misturas_asfalticas",
    camada: "base",
    ancora: "aplicacao_cbuq",
    parametros_fp: ["grau_compactacao"],
    ensaios: [
      {
        tipo: "grau_compactacao",
        fe_code: "FE22",
        norma: "DNIT 031/2024-ES (controle de execução; sonda rotativa)",
        label: "Grau de compactação",
      },
    ],
  },

  // ---- APLICAÇÃO — capa/rolamento (CBUQ faixa C/B, com FP completo) -------
  // GC + IRI (conforto) + segurança. FP params completos do cenário aplicação.
  {
    fase: "aplicacao",
    familia: "misturas_asfalticas",
    camada: "capa",
    ancora: "aplicacao_cbuq",
    parametros_fp: ["grau_compactacao", "iri_conforto", "seguranca"],
    ensaios: [
      {
        tipo: "grau_compactacao",
        fe_code: "FE22",
        norma: "DNIT 031/2024-ES (controle de execução)",
        label: "Grau de compactação",
      },
      // FE24 (Merlin/IRI) e ensaio de segurança ainda não catalogados Wave 1
      // — ficam no catálogo de parâmetros FP prontos para Wave 2.
      // Quando FE24 entrar, adicionar entry aqui:
      // { tipo: "iri_merlin", fe_code: "FE24", norma: "(a definir)", label: "IRI/Merlin" },
    ],
  },
];

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

/**
 * Busca a spec de fase para (fase, familia, camada?).
 *
 * `camada` é obrigatória só para `fase = "aplicacao"`; ignorada para as
 * demais fases (dosagem/usinagem não são camada-específicas). Retorna `null`
 * se não houver spec — comportamento conservativo (sem spec = sem checklist,
 * não inventa requisito).
 */
export function getFaseSpec(
  fase: FaseExecutiva,
  familia: EnsaioFamilia,
  camada?: CamadaPavimento | null
): FaseSpec | null {
  return (
    FASES_CATALOGO.find(
      (f) =>
        f.fase === fase &&
        f.familia === familia &&
        (fase !== "aplicacao" || f.camada === (camada ?? null))
    ) ?? null
  );
}

/**
 * Lista as camadas que têm spec de aplicação para uma família.
 * Útil para a UI iterar apenas camadas relevantes.
 */
export function camadasComSpec(familia: EnsaioFamilia): CamadaPavimento[] {
  return CAMADAS_PAVIMENTO.filter(
    (c) => getFaseSpec("aplicacao", familia, c) !== null
  );
}
