import clsx from "clsx";
import { selosLocalizacao, type LocalizacaoStatus } from "@/lib/carga/status";

/**
 * Selos de localização da emissão (T-250 fatia 4b, DECISÃO-74): inconformidade (fora de 500 m),
 * sem localização (sem GPS ou usina sem coordenada) e localização imprecisa (pior que ±100 m).
 * Só o selo: a coordenada nunca aparece aqui (o ticket público usa este componente).
 */
export function SelosLocalizacao({ localizacao, imprecisa, className }: {
  localizacao: LocalizacaoStatus | null;
  imprecisa: boolean;
  className?: string;
}) {
  const selos = selosLocalizacao(localizacao, imprecisa);
  if (selos.length === 0) return null;
  return (
    <ul className={clsx("flex flex-wrap gap-1.5", className)} data-testid="selos-localizacao">
      {selos.map((s) => (
        <li
          key={s.chave}
          className={clsx(
            "px-2.5 py-1 rounded-full text-app-label font-semibold",
            s.inconforme ? "bg-status-block-bg text-status-block-text" : "bg-status-warn-bg text-status-warn-text"
          )}
        >
          {s.texto}
        </li>
      ))}
    </ul>
  );
}
