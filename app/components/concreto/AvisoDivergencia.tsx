import { AlertaIcon } from "@/components/icons/sinais";
import type { Divergencia } from "@/lib/domain/concreto/divergencia";

/**
 * Aviso de divergência entre o cadastro corrigido da moldagem e a ficha de rompimento ligada. A frase vem pronta do domínio
 * (ficha decidida não muda; ficha aberta pede conferência). Usado na página da moldagem e na da ficha.
 */
export function AvisoDivergencia({ divergencias }: { divergencias: readonly Divergencia[] }) {
  if (divergencias.length === 0) return null;
  return (
    <ul className="mt-1 space-y-1" data-testid="avisos-divergencia">
      {divergencias.map((d) => (
        <li key={d.campo} className="flex items-start gap-2 text-app-body text-status-warn-text" data-testid="aviso-divergencia">
          <AlertaIcon aria-hidden className="mt-0.5 flex-none" />
          <span className="min-w-0 break-words">{d.aviso}</span>
        </li>
      ))}
    </ul>
  );
}
