import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TIPO_ENSAIO_CAMPO_LABEL } from "@/lib/ensaio_campo/status";
import { META_GC_PERCENT_DEFAULT } from "@/lib/ensaio_campo/regras";
import { formatKmRange, formatData } from "@/lib/trecho/format";
import type { EnsaioCampoDetalhe as EnsaioCampoDetalheData } from "@/lib/ensaio_campo/schema";

/**
 * EnsaioCampoDetalhe (T-30) — Client Component (read-only).
 *
 * Layout canônico de detalhe: header breadcrumb + título h1 + grid de dados
 * do ensaio + tabela de corpos de prova com badges R5 (conforme/reprovado).
 *
 * Espelha o padrão de EnsaioDetalhe (T-27) — visual consistente entre todas
 * as telas de detalhe da plataforma.
 */
export interface EnsaioCampoDetalheProps {
  ensaio: EnsaioCampoDetalheData;
  /** Fase 4: meta GC efetiva da config tenant→obra. */
  metaGc?: number;
}

export function EnsaioCampoDetalhe({
  ensaio,
  metaGc,
}: EnsaioCampoDetalheProps) {
  const { trecho, corpos_prova: cps } = ensaio;

  return (
    <div className="space-y-4 p-6 max-w-[1400px] mx-auto">
      <div className="flex items-center justify-between">
        <Link
          href="/ensaios_campo"
          className="text-app-body font-semibold text-forest-ink hover:text-forest-ink-hover"
        >
          ← Voltar para ensaios de campo
        </Link>
      </div>

      <header>
        <h1 className="font-sans font-bold text-forest-ink text-xl">
          Ensaio de campo — {TIPO_ENSAIO_CAMPO_LABEL[ensaio.tipo_ensaio]}
        </h1>
        <p className="text-app-body text-lichen mt-0.5">
          {formatData(ensaio.data_ensaio)}
          {ensaio.responsavel ? ` · ${ensaio.responsavel}` : ""}
          {ensaio.laboratorio ? ` · ${ensaio.laboratorio}` : ""}
        </p>
      </header>

      {/* Grid de dados do ensaio */}
      <section
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
        data-testid="ensaio-campo-detalhe-info"
      >
        <div className="bg-surface-bg border border-ui-border rounded-lg p-4 space-y-2">
          <h2 className="font-sans font-semibold text-forest-ink text-sm">
            Trecho
          </h2>
          {trecho ? (
            <dl className="space-y-1 text-app-body">
              <div className="flex justify-between">
                <dt className="text-lichen">Rodovia</dt>
                <dd className="text-forest-ink font-medium">{trecho.rodovia}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-lichen">KM</dt>
                <dd className="text-forest-ink font-medium">
                  {formatKmRange(trecho.km_inicial, trecho.km_final)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-lichen">Sentido / Pista / Faixa</dt>
                <dd className="text-forest-ink font-medium capitalize">
                  {trecho.sentido} / {trecho.pista} / {trecho.faixa}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-lichen">Localização</dt>
                <dd className="text-forest-ink font-medium">
                  {trecho.latitude != null && trecho.longitude != null
                    ? `${trecho.latitude.toFixed(6)}, ${trecho.longitude.toFixed(6)}`
                    : "—"}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-app-body text-lichen">
              Trecho não disponível.
            </p>
          )}
        </div>

        <div className="bg-surface-bg border border-ui-border rounded-lg p-4 space-y-2">
          <h2 className="font-sans font-semibold text-forest-ink text-sm">
            Metadados
          </h2>
          <dl className="space-y-1 text-app-body">
            <div className="flex justify-between">
              <dt className="text-lichen">Meta GC (R5)</dt>
              <dd className="text-forest-ink font-medium">
                ≥ {metaGc ?? META_GC_PERCENT_DEFAULT}%
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-lichen">CPs</dt>
              <dd className="text-forest-ink font-medium">{cps.length}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-lichen">Conformes</dt>
              <dd className="text-forest-ink font-medium">
                {cps.filter((c) => c.conforme === true).length} / {cps.length}
              </dd>
            </div>
            {ensaio.criado_por_nome && (
              <div className="flex justify-between">
                <dt className="text-lichen">Registrado por</dt>
                <dd className="text-forest-ink font-medium">
                  {ensaio.criado_por_nome}
                </dd>
              </div>
            )}
          </dl>
          {ensaio.observacao && (
            <div className="pt-2 border-t border-ui-border">
              <p className="text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
                Observação
              </p>
              <p className="text-app-body text-forest-ink">{ensaio.observacao}</p>
            </div>
          )}
        </div>
      </section>

      {/* Tabela de corpos de prova */}
      <section data-testid="ensaio-campo-detalhe-cps">
        <h2 className="font-sans font-bold text-forest-ink text-base mb-2">
          Corpos de prova
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-app-body border border-ui-border rounded-lg">
            <thead className="bg-neutral-bg text-lichen">
              <tr>
                <th className="text-left px-3 py-2 font-semibold">Nº CP</th>
                <th className="text-left px-3 py-2 font-semibold">Extração</th>
                <th className="text-right px-3 py-2 font-semibold">
                  Dens. CP
                </th>
                <th className="text-right px-3 py-2 font-semibold">
                  Dens. dosagem
                </th>
                <th className="text-right px-3 py-2 font-semibold">GC%</th>
                <th className="text-right px-3 py-2 font-semibold">
                  Teor aferido
                </th>
                <th className="text-center px-3 py-2 font-semibold">R5</th>
              </tr>
            </thead>
            <tbody>
              {cps.map((cp) => (
                <tr
                  key={cp.id}
                  className="border-t border-ui-border"
                  data-testid={`ensaio-campo-detalhe-cp-${cp.cp_numero}`}
                >
                  <td className="px-3 py-2 font-medium text-forest-ink">
                    {cp.cp_numero}
                  </td>
                  <td className="px-3 py-2 text-lichen">
                    {formatData(cp.data_extracao)}
                  </td>
                  <td className="px-3 py-2 text-right text-forest-ink">
                    {cp.densidade_cp_extraido != null
                      ? cp.densidade_cp_extraido.toFixed(4)
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-forest-ink">
                    {cp.densidade_dosagem_laboratorio != null
                      ? cp.densidade_dosagem_laboratorio.toFixed(4)
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-forest-ink">
                    {cp.gc_percent != null
                      ? `${cp.gc_percent.toFixed(1)}%`
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-forest-ink">
                    {cp.teor_aferido != null
                      ? `${cp.teor_aferido.toFixed(3)}%`
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {cp.conforme === null ? (
                      <StatusBadge status="rascunho" label="Sem dado" />
                    ) : cp.conforme ? (
                      <StatusBadge status="conforme" label="Conforme" />
                    ) : (
                      <StatusBadge status="reprovado" label="Reprovado" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
