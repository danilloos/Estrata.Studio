import { StatusBadge } from "@/components/ui/StatusBadge";
import { SITUACAO_AMOSTRA_ROTULO, type SituacaoAmostra } from "@/lib/domain/amostra/amostra";
import type { StatusBadgeStatus } from "@/lib/domain/types";

const SELO: Record<SituacaoAmostra, StatusBadgeStatus> = {
  registrada: "em_andamento",
  enviada: "em_andamento",
  aguarda_decisao: "atencao",
  recebida: "conforme",
  nova_amostra: "bloqueado",
  cancelada: "obsoleto",
};

export function SeloAmostra({ situacao }: { situacao: SituacaoAmostra }) {
  return <StatusBadge status={SELO[situacao]} label={SITUACAO_AMOSTRA_ROTULO[situacao]} />;
}
