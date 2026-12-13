import Link from "next/link";
import type { AplicacaoAbertaDoPeriodo } from "@/lib/trecho/periodo/schema";
import { formatData, formatKmRange, formatMassa } from "@/lib/trecho/format";

/**
 * T-272 F8 (DECISÃO-135): aplicações por descarga ainda abertas (sem área informada) que impedem fechar o período.
 * A área entra no fechamento da aplicação, na tela da descarga.
 */
export function AplicacoesAbertasDoPeriodo({ aplicacoes }: { aplicacoes: AplicacaoAbertaDoPeriodo[] }) {
  if (aplicacoes.length === 0) return null;
  const n = aplicacoes.length;
  const qtd = n === 1 ? "1 aplicação aberta" : `${n} aplicações abertas`;
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5 space-y-3"
      data-testid="aplicacoes-abertas-periodo"
      aria-label="Aplicações abertas do período"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">Aplicações abertas ({qtd})</h2>
      <p role="status" className="bg-status-warn-bg text-status-warn-text text-app-body rounded-md px-3 py-2">
        O período não pode ser fechado enquanto houver aplicação aberta. Informe a área de cada uma para fechá-la.
      </p>
      <ul>
        {aplicacoes.map((a) => (
          <li key={a.id} className="border-t border-subtle first:border-t-0 flex flex-wrap items-center justify-between gap-3 py-2 text-app-body">
            <span>
              {formatData(a.data_aplicacao)} · {a.rodovia} {formatKmRange(a.km_inicial, a.km_final)} ·{" "}
              {formatMassa(a.quantidade_t)}
            </span>
            <Link href="/descarga" className="min-h-11 inline-flex items-center underline text-lichen hover:text-forest-ink">
              Informar a área
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
