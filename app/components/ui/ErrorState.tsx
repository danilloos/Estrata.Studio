import { AlertaIcon } from "@/components/icons/sinais";
import { TentarDeNovoIcon } from "@/components/icons/acao";

/**
 * ErrorState (T-87b) — DS §10.3 "Snackbar · ErrorState".
 *
 * Inline, não modal — a DS proíbe popup interrompendo o fluxo de
 * preenchimento (nota de 2026-08-19 §2.3, sobre a grade de ficha). Isto é
 * pra bloco/página inteira; erro de campo pontual continua sendo o padrão
 * já usado nos forms do projeto.
 */
export function ErrorState({
  titulo = "Algo deu errado",
  descricao,
  onRetry,
}: {
  titulo?: string;
  descricao: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      data-error-state
      className="flex flex-col items-center text-center gap-2 py-14 px-6"
    >
      <AlertaIcon width={28} height={28} className="text-status-block-text" />
      <p className="font-display text-app-card text-forest-ink">{titulo}</p>
      <p className="text-app-body text-lichen max-w-md">{descricao}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn btn-outline btn-sm mt-2 inline-flex items-center gap-2">
          <TentarDeNovoIcon width={20} height={20} />
          Tentar de novo
        </button>
      )}
    </div>
  );
}
