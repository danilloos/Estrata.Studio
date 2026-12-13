/**
 * Status de calibração do equipamento (T-69).
 *
 * NÃO é persistido — sempre derivado de `data_validade` em tempo de
 * leitura (evita 2 fontes de verdade: a data muda, o status é cálculo).
 *
 * Regras fechadas com o usuário:
 *   - vencido no momento do ensaio = aviso forte, NÃO bloqueia.
 *   - alerta 60 dias antes do vencimento = aviso preventivo.
 *   - sem retroatividade: este cálculo só importa para o momento ATUAL
 *     (tela de cadastro/listagem/alerta); o vínculo já registrado em
 *     `ensaio_equipamento` não é reavaliado.
 */

import type { StatusBadgeStatus } from "@/lib/domain/types";

export type CalibracaoStatus = "sem_certificado" | "valido" | "a_vencer" | "vencido";

const DIAS_ALERTA_VENCIMENTO = 60;

/**
 * `hoje` é injetável para testes determinísticos (default = data real).
 */
export function computeCalibracaoStatus(
  dataValidade: string | null,
  hoje: Date = new Date()
): CalibracaoStatus {
  if (!dataValidade) return "sem_certificado";

  const validade = new Date(`${dataValidade}T00:00:00`);
  if (Number.isNaN(validade.getTime())) return "sem_certificado";

  const hojeUtc = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const diffDias = Math.floor(
    (validade.getTime() - hojeUtc.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDias < 0) return "vencido";
  if (diffDias <= DIAS_ALERTA_VENCIMENTO) return "a_vencer";
  return "valido";
}

export const CALIBRACAO_STATUS_LABEL: Readonly<Record<CalibracaoStatus, string>> =
  Object.freeze({
    sem_certificado: "Sem certificado",
    valido: "Válido",
    a_vencer: "A vencer",
    vencido: "Vencido",
  });

export function calibracaoToBadgeStatus(status: CalibracaoStatus): StatusBadgeStatus {
  switch (status) {
    case "valido":
      return "valido";
    case "a_vencer":
      return "atencao";
    case "vencido":
      return "bloqueado";
    default:
      return "rascunho";
  }
}
