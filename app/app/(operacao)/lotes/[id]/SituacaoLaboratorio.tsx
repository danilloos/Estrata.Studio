import { StatusBadge } from "@/components/ui/StatusBadge";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import { SITUACAO_LABORATORIO_LABEL, type SituacaoLaboratorio as Situacao } from "@/lib/domain/usinagem/media_lote";

/**
 * Quem não vê relatórios (fiscal da usina) vê, no lugar da "Média do lote", só a situação do laboratório:
 * palavra e ícone (StatusBadge), sem número, sem nome de ensaio, sem link para ficha.
 */
const BADGE: Record<Situacao, StatusBadgeStatus> = {
  aprovado: "aprovado",
  reprovado: "reprovado",
  aguardando: "pendente",
};

/** A palavra e o ícone da situação, sem o cartão: usado no cartão do detalhe e na coluna da lista de lotes. */
export function SituacaoLaboratorioBadge({ situacao }: { situacao: Situacao }) {
  return <StatusBadge status={BADGE[situacao]} label={SITUACAO_LABORATORIO_LABEL[situacao]} />;
}

export function SituacaoLaboratorio({ situacao }: { situacao: Situacao }) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5 flex items-center gap-3 flex-wrap"
      data-testid="lote-situacao-laboratorio"
      data-situacao={situacao}
      aria-label="Situação do laboratório"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">Laboratório</h2>
      <SituacaoLaboratorioBadge situacao={situacao} />
    </section>
  );
}
