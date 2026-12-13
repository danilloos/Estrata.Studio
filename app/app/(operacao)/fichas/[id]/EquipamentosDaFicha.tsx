import { computeCalibracaoStatus } from "@/lib/equipamento/status";
import type { FichaEquipamentoRow } from "@/lib/ficha/queries";

/**
 * EquipamentosDaFicha (QR de equipamento, 2026-08-24) — seção read-only
 * com os equipamentos vinculados à ficha (vínculo criado na abertura via
 * QR ou seleção — `ficha_equipamento`, mig 0045). Presentational puro:
 * usado tanto no GradeFichaPanel (Wave 1) quanto no FichaDetalhe (fallback).
 */

const CALIBRACAO_CLS: Record<string, string> = {
  vencido: "text-status-block-text",
  a_vencer: "text-status-warn-text",
  valido: "text-status-ok-text",
  sem_certificado: "text-lichen",
};

const CALIBRACAO_LABEL: Record<string, string> = {
  vencido: "calibração vencida",
  a_vencer: "calibração a vencer",
  valido: "calibração válida",
  sem_certificado: "sem certificado",
};

export function EquipamentosDaFicha({
  equipamentos,
}: {
  equipamentos: readonly FichaEquipamentoRow[];
}) {
  if (equipamentos.length === 0) return null;

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="ficha-equipamentos"
    >
      <h2 className="font-sans font-bold text-forest-ink text-lg mb-3">
        Equipamentos ({equipamentos.length})
      </h2>
      <ul className="divide-y divide-subtle">
        {equipamentos.map((eq) => {
          const cal = computeCalibracaoStatus(eq.data_validade);
          return (
            <li
              key={eq.equipamento_id}
              className="py-2 flex items-baseline justify-between gap-3 flex-wrap"
              data-testid="ficha-equipamento-row"
            >
              <div className="min-w-0">
                <span className="font-mono font-bold text-forest-ink">{eq.codigo}</span>
                <span className="ml-2 text-app-body text-forest-ink">{eq.descricao}</span>
                {eq.marca && (
                  <span className="ml-2 text-app-label text-lichen">Marca: {eq.marca}</span>
                )}
              </div>
              <span className={`text-app-label font-semibold ${CALIBRACAO_CLS[cal]}`}>
                {CALIBRACAO_LABEL[cal]}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
