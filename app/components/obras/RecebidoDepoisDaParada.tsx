import { formatTimestamp, FUSO_PADRAO } from "@/lib/domain/format";
import type { LancamentoAtrasado } from "@/lib/obra/atraso_queries";

const hora = (iso: string) => formatTimestamp(iso, FUSO_PADRAO);

/** Lançamento feito sem internet antes da parada da obra e recebido depois (DECISÃO-527, item 19). */
export function RecebidoDepoisDaParada({ atraso }: { atraso: LancamentoAtrasado | null }) {
  if (!atraso) return null;
  return (
    <p data-testid="recebido-depois-da-parada" className="rounded-md bg-status-warn-bg p-3 text-app-body text-status-warn-text">
      Recebido depois da parada da obra. Lançado no aparelho em {hora(atraso.registradoEm)}; a obra parou em {hora(atraso.paradaEm)}; o
      sistema recebeu em {hora(atraso.recebidoEm)}.
    </p>
  );
}
