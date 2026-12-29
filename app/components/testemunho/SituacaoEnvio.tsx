import { StatusBadge } from "@/components/ui/StatusBadge";
import type { SituacaoDoEnvio } from "@/lib/domain/testemunho/recebimento";
import type { StatusBadgeStatus } from "@/lib/domain/types";

const SELO: Record<SituacaoDoEnvio, { status: StatusBadgeStatus; label: string }> = {
  cancelado: { status: "obsoleto", label: "Cancelado" },
  despachado: { status: "em_andamento", label: "Despachado" },
  em_recebimento: { status: "em_andamento", label: "Em recebimento" },
  recebido: { status: "concluida", label: "Recebido" },
  recebido_com_falta: { status: "atencao", label: "Recebido com falta" },
  nao_chegou: { status: "bloqueado", label: "Não chegou" },
};

/** Situação do envio de testemunhos, a mesma para o escritório e para o laboratório. */
export function SituacaoEnvio({ situacao }: { situacao: SituacaoDoEnvio }) {
  return <StatusBadge {...SELO[situacao]} />;
}
