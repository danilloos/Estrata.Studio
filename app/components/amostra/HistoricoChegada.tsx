import { StatusBadge } from "@/components/ui/StatusBadge";
import type { RegistroChegada } from "@/lib/amostra_campo/queries";
import { DECISAO_AMOSTRA_ROTULO, rotuloChegada } from "@/lib/domain/amostra/amostra";
import { dataHora } from "@/lib/domain/testemunho/extracao";

function Registro({ r }: { r: RegistroChegada }) {
  return (
    <div className="space-y-1">
      <StatusBadge status={r.chegada === "em_ordem" ? "conforme" : "atencao"} label={rotuloChegada(r.chegada, r.outra)} />
      <p className="text-app-label text-lichen">
        {r.porQr ? "Conferida pelo QR" : "Conferida à mão"}
        {r.por && ` por ${r.por}`} em {dataHora(r.em)}
      </p>
      {r.motivoCorrecao && <p className="text-app-label text-lichen wrap-break-word">Motivo da correção: {r.motivoCorrecao}</p>}
      {r.observacao && <p className="text-app-body text-forest-ink wrap-break-word">{r.observacao}</p>}
      {r.fotoUrl && (
        <a href={r.fotoUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center text-app-body text-forest-ink underline underline-offset-2">
          Ver foto
        </a>
      )}
      {r.decisao && (
        <div className="wrap-break-word">
          <p className="text-app-body font-semibold text-forest-ink">Decisão do gestor: {DECISAO_AMOSTRA_ROTULO[r.decisao.tipo]}</p>
          <p className="text-app-body text-forest-ink">Motivo: {r.decisao.motivo}</p>
          <p className="text-app-label text-lichen">
            Decidido
            {r.decisao.por && ` por ${r.decisao.por}`} em {dataHora(r.decisao.em)}
          </p>
        </div>
      )}
    </div>
  );
}

/** Chegada atual e, recolhidas, as anteriores a cada correção. Vem da mais nova à mais antiga. */
export function HistoricoChegada({ registros }: { registros: readonly RegistroChegada[] }) {
  const [atual, ...anteriores] = registros;
  if (!atual) return <p className="text-app-body text-lichen">O laboratório ainda não registrou a chegada.</p>;
  return (
    <div className="space-y-1">
      <Registro r={atual} />
      {anteriores.length > 0 && (
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center text-app-label text-lichen underline underline-offset-2">
            {anteriores.length === 1 ? "Ver o registro anterior" : `Ver os ${anteriores.length} registros anteriores`}
          </summary>
          <ul className="divide-y divide-border-subtle">
            {anteriores.map((r) => (
              <li key={r.id} className="py-2">
                <Registro r={r} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
