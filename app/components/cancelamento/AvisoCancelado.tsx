import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";
import type { Cancelamento } from "@/lib/cancelamento/schema";

/** Faixa do registro cancelado: quando e por quê. Não aparece no registro em vigor. */
export function AvisoCancelado({ registro }: { registro: Cancelamento }) {
  if (!registro.cancelado_em) return null;
  return (
    <p className="rounded-md bg-status-block-bg text-status-block-text p-3 text-app-body" role="status" data-testid="aviso-cancelado">
      Cancelado em {formatTimestamp(registro.cancelado_em, FUSO_PADRAO)}. Motivo: {registro.cancelamento_motivo}
    </p>
  );
}
