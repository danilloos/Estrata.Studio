import Link from "next/link";
import clsx from "clsx";
import { AbrirNcMediaLoteButton } from "./AbrirNcMediaLoteButton";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import {
  MEDIA_LOTE_MAX_FICHAS,
  MEDIA_LOTE_MIN_FICHAS,
  type CriterioMediaLoteResultado,
  type StatusMediaLote,
} from "@/lib/domain/usinagem/media_lote";

/**
 * Bloco "Média do lote" (T-227 S4.3, DECISÃO-64): critério pela média das
 * fichas FE20 (teor) e FE22 (espessura) vinculadas ao lote. O selo é
 * informativo — o status do lote não muda sozinho.
 */
export interface MediaLoteBloco {
  chave: "teor" | "espessura";
  titulo: string;
  resultado: CriterioMediaLoteResultado;
}

const SELO: Record<StatusMediaLote, { texto: string; classe: string }> = {
  aprovado: { texto: "Aprovado", classe: "bg-green-100 text-green-900" },
  reprovado: { texto: "Reprovado", classe: "bg-red-100 text-red-900" },
  nao_avaliado: { texto: "Não avaliado", classe: "bg-gray-100 text-gray-700" },
};

export function MediaLote({
  blocos,
  loteId,
  podeAbrirNc = false,
  leituraFalhou = false,
}: {
  blocos: MediaLoteBloco[];
  /** A leitura das fichas falhou: avisa em vez de "n de 4 — média não avaliada". */
  leituraFalhou?: boolean;
  loteId?: string;
  /** Mesma função de permissão da action (`podeGerirNc`). */
  podeAbrirNc?: boolean;
}) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5 space-y-4"
      data-testid="lote-media"
      aria-label="Média do lote"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">Média do lote</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {blocos.map(({ chave, titulo, resultado }) => {
          const selo = SELO[resultado.status];
          return (
            <div key={chave} data-testid={`media-lote-${chave}`} data-status={resultado.status} className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-sans font-semibold text-forest-ink text-sm">{titulo}</h3>
                <span className={clsx("px-2 py-0.5 rounded text-xs font-semibold", selo.classe)}>{selo.texto}</span>
              </div>
              <p className="text-app-body text-forest-ink text-sm">
                {leituraFalhou
                  ? "Não foi possível ler as fichas do lote; recarregue a página."
                  : resultado.status === "nao_avaliado"
                  ? resultado.detalhe
                  : `${resultado.n} fichas (mín. ${MEDIA_LOTE_MIN_FICHAS}, máx. ${MEDIA_LOTE_MAX_FICHAS}) · ${resultado.detalhe}`}
              </p>
              {resultado.status === "reprovado" && podeAbrirNc && loteId && (
                <AbrirNcMediaLoteButton loteId={loteId} parametro={chave} />
              )}
              {resultado.status !== "nao_avaliado" && (
                <p className="text-xs text-muted">{resultado.calc.formula}</p>
              )}
              {resultado.fichasUsadas.length > 0 && (
                <ul className="text-sm space-y-0.5">
                  {resultado.fichasUsadas.map((f) => (
                    <li key={f.fichaId}>
                      <Link href={`/fichas/${f.fichaId}`} className="underline">
                        {f.codigo}
                      </Link>{" "}
                      <span className="text-muted">
                        · {formatDate(f.dataColeta)} · desvio {formatDecimal(f.desvio ?? NaN)} {resultado.unidade}
                        {f.status === "reprovado" ? " · reprovada" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
