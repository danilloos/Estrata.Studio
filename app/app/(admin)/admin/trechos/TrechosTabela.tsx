import { formatDecimal } from "@/lib/domain/format";
import { formatKmRange } from "@/lib/trecho/format";
import type { ThLinha } from "@/lib/admin/trecho/schema";

const TH = "text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]";

/** Seção "Trechos homogêneos da concessão" (T-281). `rotuloLote` = palavra do cliente (ex.: "Zona"). */
export function TrechosTabela({ ths, rotuloLote }: { ths: ThLinha[]; rotuloLote: string }) {
  return (
    <section aria-labelledby="trechos-titulo" className="rounded-card bg-paper elev-lattice overflow-hidden">
      <h2 id="trechos-titulo" className="font-display text-app-h2 text-forest-ink px-4 pt-4">
        Trechos homogêneos da concessão
      </h2>
      <table className="mt-3 w-full border-collapse" data-testid="trechos-tabela">
        <thead>
          <tr className="bg-forest-ink text-parchment">
            <th className={TH}>Código</th>
            <th className={TH}>{rotuloLote}</th>
            <th className={TH}>Rodovia e quilômetros</th>
            <th className={`${TH} text-right`}>Extensão</th>
            <th className={`${TH} text-right`}>Obras</th>
          </tr>
        </thead>
        <tbody>
          {ths.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-4 py-8 text-center text-app-body text-lichen">
                Nenhum trecho homogêneo cadastrado.
              </td>
            </tr>
          ) : (
            ths.map((t, i) => (
              <tr key={t.id} className={`data-border border-t-0 ${i % 2 === 1 ? "bg-[rgba(0,31,31,0.02)]" : ""}`}>
                <td className="px-4 py-2.5 text-app-cell font-mono text-forest-ink">
                  {t.codigo}
                  {!t.na_malha && <span className="ml-2 text-app-label text-status-warn-text">fora da malha</span>}
                </td>
                <td className="px-4 py-2.5 text-app-cell text-forest-ink">{t.lote_codigo ?? "—"}</td>
                <td className="px-4 py-2.5 text-app-cell font-mono text-lichen">
                  {t.faixas.length === 0
                    ? "—"
                    : t.faixas.map((f) => (
                        <div key={`${f.rodovia}-${f.km_inicial}`}>
                          {f.rodovia} {formatKmRange(f.km_inicial, f.km_final)}
                        </div>
                      ))}
                </td>
                <td className="px-4 py-2.5 text-app-cell text-right tnum">
                  {t.extensao_km === null ? "—" : `${formatDecimal(t.extensao_km, 1)} km`}
                </td>
                <td className="px-4 py-2.5 text-app-cell text-right tnum">{t.n_obras}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}
