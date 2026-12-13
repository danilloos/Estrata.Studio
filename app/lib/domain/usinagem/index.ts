/**
 * Barrel do módulo de usinagem (T-14).
 *
 * Consumo típico:
 *   import { teorReal, toleranciaTeor } from "@/lib/domain/usinagem";
 */

export {
  teorReal,
  toleranciaTeor,
  toleranciaTemperatura,
  balancoMassaCAP,
  produtividade,
  validaReusoRap,
} from "./regras";
export type {
  TeorRealInput,
  ToleranciaTeorInput,
  ToleranciaTemperaturaInput,
  BalancoMassaCAPInput,
  ProdutividadeInput,
  ValidaReusoRapInput,
} from "./regras";

export {
  TOLERANCIA_TEOR_PP,
  ATENCAO_TEOR_FRACAO,
  ATENCAO_TEMPERATURA_FRACAO,
  ATENCAO_REUSO_FRACAO,
  NORMA_TOLERANCIA_TEOR,
  NORMA_TEMPERATURA_MISTURA,
  NORMA_DOSAGEM_CBUQ,
} from "./constants";

export {
  criterioMediaLote,
  MEDIA_LOTE_MIN_FICHAS,
  MEDIA_LOTE_MAX_FICHAS,
  MEDIA_LOTE_STATUS_ELEGIVEIS,
} from "./media_lote";
export type {
  FichaMediaLote,
  StatusMediaLote,
  CriterioMediaLoteInput,
  CriterioMediaLoteResultado,
} from "./media_lote";

export { calcularUsinagemKpis } from "./kpis";
export type { UsinagemKpiRow, UsinagemKpis } from "./kpis";
