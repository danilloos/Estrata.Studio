import type { CargaRecusadaDaAplicacao } from "@/lib/descarga/queries";
import { rotuloFaixa } from "@/lib/trecho/status";
import { formatDecimal, formatDecimalAte, formatTimestamp, FUSO_PADRAO } from "@/lib/domain/format";

/**
 * 0204 (P7, decisão do dono): carga recusada na pista aparece aqui SÓ para leitura, com o motivo, e não entra na soma
 * de tonelada da aplicação. Sem botão e sem quantidade.
 */
export function CargasRecusadasDaAplicacao({ cargas }: { cargas: CargaRecusadaDaAplicacao[] }) {
  if (cargas.length === 0) return null;
  return (
    <section className="rounded-lg border border-subtle bg-paper p-4 space-y-2" data-testid="cargas-recusadas" aria-label="Cargas recusadas na pista">
      <h2 className="font-sans font-bold text-forest-ink text-lg">Cargas recusadas na pista ({cargas.length})</h2>
      <p className="text-app-label text-lichen">Só consulta. Estas cargas não entram na soma de tonelada da aplicação.</p>
      <ul className="space-y-2">
        {cargas.map((c) => (
          <li key={c.id} className="text-app-body">
            <p className="font-semibold">
              {c.codigo} · {formatTimestamp(c.dataHora, FUSO_PADRAO)} · km {formatDecimal(c.km, 3)} · {rotuloFaixa(c.faixa)}
            </p>
            <p>
              Motivo: temperatura {formatDecimalAte(c.temperaturaC, 1)} °C fora da faixa de chegada
              {c.faixaChegada ? ` (${formatDecimal(c.faixaChegada.min, 0)} a ${formatDecimal(c.faixaChegada.max, 0)} °C)` : ""}.
            </p>
            {c.observacao && <p className="text-lichen">{c.observacao}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
