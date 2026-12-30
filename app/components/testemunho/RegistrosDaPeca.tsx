import { StatusBadge } from "@/components/ui/StatusBadge";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { DECISAO_PECA_ROTULO } from "@/lib/domain/testemunho/laudo";
import { SITUACAO_PECA_ROTULO, type SituacaoPeca } from "@/lib/domain/testemunho/recebimento";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { RegistroPeca } from "@/lib/testemunho/recebimento";

const SELO: Record<SituacaoPeca, StatusBadgeStatus> = {
  integra: "conforme",
  trincada: "atencao",
  quebrada: "bloqueado",
  desagregada: "bloqueado",
  nao_chegou: "bloqueado",
};

function Registro({ r }: { r: RegistroPeca }) {
  const como = r.porQr === null ? "Marcada na lista" : r.porQr ? "Conferida pelo QR" : "Conferida à mão";
  return (
    <div className="space-y-1">
      <StatusBadge status={SELO[r.situacao]} label={SITUACAO_PECA_ROTULO[r.situacao]} />
      <p className="text-app-label text-lichen">
        {como}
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
          <p className="text-app-body font-semibold text-forest-ink">Decisão do gestor: {DECISAO_PECA_ROTULO[r.decisao.tipo]}</p>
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

/** Registro atual da peça e, recolhidos, os anteriores a cada correção. Vem do mais novo ao mais antigo. */
export function RegistrosDaPeca({ registros }: { registros: readonly RegistroPeca[] }) {
  const [atual, ...anteriores] = registros;
  if (!atual) return null;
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
