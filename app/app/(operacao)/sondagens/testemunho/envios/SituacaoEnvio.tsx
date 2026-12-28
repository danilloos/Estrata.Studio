import { StatusBadge } from "@/components/ui/StatusBadge";

/** Situação do envio. O recebimento no laboratório ainda não existe: despachado ou cancelado. */
export function SituacaoEnvio({ cancelado }: { cancelado: boolean }) {
  return cancelado ? <StatusBadge status="obsoleto" label="Cancelado" /> : <StatusBadge status="em_andamento" label="Despachado" />;
}
