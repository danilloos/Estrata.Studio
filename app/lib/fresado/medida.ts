import { z, msgTipo } from "@/lib/zod";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";

/**
 * Como o operador mediu o fresado (migration 0265, DECISÃO-527 item 17). O saldo é em toneladas: o peso da balança entra
 * direto; o volume é convertido no banco (`vw_rap_massa`) pela densidade solta ou pela densidade na pista.
 */
export const MEDIDAS_FRESAGEM = ["peso", "volume_solto", "volume_cortado"] as const;
/** O fresado transferido já está fora da pista: não existe volume cortado. */
export const MEDIDAS_TRANSFERENCIA = ["peso", "volume_solto"] as const;
export type Medida = (typeof MEDIDAS_FRESAGEM)[number];

export const MEDIDA_INFO: Record<Medida, { opcao: string; campo: string; unidade: "t" | "m³"; sufixo: string; dica: string }> = {
  peso: {
    opcao: "Peso da balança",
    campo: "Peso (t) *",
    unidade: "t",
    sufixo: "t na balança",
    dica: "Peso do fresado no ticket da balança, sem o caminhão.",
  },
  volume_solto: {
    opcao: "Volume solto",
    campo: "Volume solto (m³) *",
    unidade: "m³",
    sufixo: "m³ soltos",
    dica: "Volume do material solto na caçamba do caminhão.",
  },
  volume_cortado: {
    opcao: "Volume cortado",
    campo: "Volume cortado (m³) *",
    unidade: "m³",
    sufixo: "m³ cortados",
    dica: "Volume na pista: comprimento × largura × espessura da fresagem.",
  },
};

export const QUANTIDADE_FIELD = z
  .number({ error: msgTipo("A quantidade deve ser um número") })
  .positive("A quantidade deve ser maior que zero")
  .max(100_000, "A quantidade máxima é 100.000");

/** Colunas da linha: o peso grava só `massa_t`; o volume grava só `volume_m3` (CHECK da 0265). */
export function colunasDaMedida(medida: Medida, quantidade: number): { medida: Medida; massa_t: number | null; volume_m3: number | null } {
  return medida === "peso" ? { medida, massa_t: quantidade, volume_m3: null } : { medida, massa_t: null, volume_m3: quantidade };
}

/** O inverso de `colunasDaMedida`, para mostrar e editar. */
export function quantidadeDaLinha(row: { medida: unknown; massa_t: unknown; volume_m3: unknown }): { medida: Medida; quantidade: number } {
  const medida = row.medida as Medida;
  return { medida, quantidade: Number(medida === "peso" ? row.massa_t : row.volume_m3) };
}

export type OrigemMassa = "balanca" | "campo" | "literatura";

export interface MassaFresado {
  massa_t: number;
  densidade: number | null;
  origem: OrigemMassa;
}

/** O que a listagem e o detalhe mostram de uma fresagem ou transferência. Cancelada não tem massa. */
export interface QuantidadeRegistrada {
  medida: Medida;
  quantidade: number;
  massa: MassaFresado | null;
  cancelado_em: string | null;
}

export function textoQuantidade(r: Pick<QuantidadeRegistrada, "medida" | "quantidade">): string {
  return `${formatDecimalAte(r.quantidade, 2)} ${MEDIDA_INFO[r.medida].sufixo}`;
}

export function textoMassa(r: Pick<QuantidadeRegistrada, "massa" | "cancelado_em">): string {
  if (r.cancelado_em) return "Cancelada";
  return r.massa ? `${formatDecimal(r.massa.massa_t, 1)} t` : "—";
}

/** De onde veio a massa, em uma frase. */
export function explicacaoMassa(m: MassaFresado): string {
  if (m.origem === "balanca") return "Peso lido na balança.";
  const densidade = `${formatDecimalAte(m.densidade ?? 0, 3)} t/m³`;
  return m.origem === "campo"
    ? `Volume × ${densidade}, densidade medida nesta obra.`
    : `Volume × ${densidade}, valor médio da literatura. Confirme a densidade real da obra.`;
}
