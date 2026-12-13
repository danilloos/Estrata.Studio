/**
 * Barrel do domínio Ciclo de Vida do Pavimento (T-32).
 *
 * Estrutura:
 *   - etapas_macro.ts     — 3 fases executivas (Dosagem/Usinagem/Aplicação) +
 *                           4 camadas do pavimento (subleito→sub_base→base→capa)
 *   - parametros_fp.ts    — 5 parâmetros FP + mapeamento ensaio.tipo → param
 *   - cenario_contratual.ts — 3 cenários contratuais do FP (quais params por contrato)
 *   - compute_checklist.ts  — checklist de ensaios por fase (função pura)
 *
 * Fonte: procedimento de Controle de Qualidade + critério de FP.
 */

export type {
  CamadaPavimento,
  FaseExecutiva,
  EntidadeAncora,
  EnsaioObrigatorio,
  FaseSpec,
} from "./etapas_macro";
export {
  CAMADAS_PAVIMENTO,
  CAMADA_LABEL,
  camadaOrdem,
  camadasAnteriores,
  FASE_LABEL,
  FASES_CATALOGO,
  getFaseSpec,
  camadasComSpec,
} from "./etapas_macro";

export type { ParametroFPChave, ParametroFPSpec } from "./parametros_fp";
export {
  PARAMETROS_FP_CHAVES,
  PARAMETRO_FP_LABEL,
  PARAMETROS_FP,
  getParametroFP,
  parametrosAtivosWave1,
  parametrosSemDadosWave1,
  parametroFromTipoEnsaio,
} from "./parametros_fp";

export type { CenarioContratual } from "./cenario_contratual";
export {
  CENARIOS_CONTRATUAIS,
  CENARIO_LABEL,
  PARAMETROS_POR_CENARIO,
  isCenarioContratual,
  parametrosDoCenario,
} from "./cenario_contratual";

export type {
  EnsaioRealizadoChecklist,
  ChecklistItem,
  ChecklistResultado,
} from "./compute_checklist";
export { computeChecklist } from "./compute_checklist";
