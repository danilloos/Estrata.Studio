import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SelosLocalizacao } from "@/components/carga/SelosLocalizacao";
import { formatDecimal, FUSO_PADRAO, hojeLocal } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";
import { SAIDA_STATUS_BADGE, SAIDA_STATUS_LABEL } from "@/lib/carga/status";
import type { SaidaRow } from "@/lib/carga/schema";

/** Saídas do DIA (Brasília) do lote, com status e código; toque abre o ticket. */
export function SaidasDoDia({ saidas, usinaId, loteId, agora = new Date() }: {
  saidas: SaidaRow[];
  usinaId: string;
  loteId: string;
  agora?: Date;
}) {
  const hoje = hojeLocal(agora);
  const doDia = saidas.filter((s) => hojeLocal(new Date(s.dataHora)) === hoje);
  return (
    <section className="space-y-2" data-testid="saidas-do-dia">
      <h3 className="font-semibold text-forest-ink">Saídas de hoje ({doDia.length})</h3>
      {doDia.length === 0 ? (
        <p className="text-app-body text-lichen">Nenhuma saída hoje neste lote.</p>
      ) : (
        <ul className="space-y-2">
          {doDia.map((s) => (
            <li key={s.id}>
              <Link
                href={`/saidas?usina=${usinaId}&lote=${loteId}&ticket=${s.id}`}
                className="flex items-center justify-between gap-3 min-h-[56px] px-4 rounded-md border border-subtle bg-paper"
              >
                <span>
                  <span className="block font-mono font-bold">{s.codigo}</span>
                  <span className="block text-app-label text-lichen">
                    {new Date(s.dataHora).toLocaleTimeString("pt-BR", { timeZone: FUSO_PADRAO, hour: "2-digit", minute: "2-digit" })}
                    {" · "}{formatarPlaca(s.placa)} · {formatDecimal(s.pesoT, 2)} t
                  </span>
                  <SelosLocalizacao localizacao={s.localizacao} imprecisa={s.localizacaoImprecisa} className="mt-1" />
                </span>
                <StatusBadge status={SAIDA_STATUS_BADGE[s.status]} label={SAIDA_STATUS_LABEL[s.status]} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
