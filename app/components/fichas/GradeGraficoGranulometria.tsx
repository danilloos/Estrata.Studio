"use client";

import { useId, type ReactNode } from "react";
import { FE09_PENEIRAS, type PontoGranulometria } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";
import {
  BASE, DIR, ESQ, MM_NO_EIXO, PCT_NO_EIXO, TOPO, contornoDaFaixa, fmtMm, fmtPct, limiteFurado, linhaDaAmostra, textoForaDaFaixa, x, y,
} from "@/lib/ficha/grafico_granulometria";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

/**
 * Gráfico "Distribuição granulométrica" da FE09 (T-232, RF017): % passando × abertura da peneira (mm, escala
 * logarítmica, maior abertura à esquerda, como na ficha impressa). Uma linha por peneira com o nome em cima, a
 * faixa de trabalho preenchida e o ponto fora da faixa em quadrado hachurado, com o limite escrito na legenda.
 * Os dados vêm calculados do painel; aqui só desenha. A tabela abaixo repete os pontos para leitor de tela e
 * conferência (o gráfico não é o único canal da informação).
 */
export interface GradeGraficoGranulometriaProps {
  pontos: readonly PontoGranulometria[];
  /** Material/procedência, para o título (ex.: Brita 3/4"). */
  titulo?: string;
}

function ItemLegenda({ children, texto }: { children: ReactNode; texto: string }) {
  return (
    <li className="inline-flex items-center gap-2">
      <svg viewBox="0 0 24 14" width="24" height="14" aria-hidden="true">
        {children}
      </svg>
      {texto}
    </li>
  );
}

export function GradeGraficoGranulometria({ pontos, titulo }: GradeGraficoGranulometriaProps) {
  const idHachura = `${useId()}-fora`;
  const temFaixa = pontos.some((p) => p.min !== null || p.max !== null);
  const fora = pontos.filter((p) => limiteFurado(p) !== null);
  const faixa = contornoDaFaixa(pontos);

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-4 space-y-3"
      data-testid="grade-grafico-granulometria"
      aria-label="Distribuição granulométrica"
    >
      <h3 className="font-sans font-bold text-forest-ink text-sm">
        Distribuição granulométrica{titulo ? ` — ${titulo}` : ""}
      </h3>
      {pontos.length === 0 ? (
        <p className="text-app-body text-lichen">Preencha o retido acumulado das peneiras para ver o gráfico.</p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-app-label text-lichen">
            <ItemLegenda texto="Amostra">
              <path d="M0 7H24" stroke={CHART_COLORS.chartTeal} strokeWidth="2.4" />
              <circle cx="12" cy="7" r="3.2" fill="white" stroke={CHART_COLORS.chartTeal} strokeWidth="2" />
            </ItemLegenda>
            {temFaixa && (
              <ItemLegenda texto="Faixa de trabalho">
                <rect width="24" height="14" fill={CHART_COLORS.chartTeal} fillOpacity="0.16" />
                <path d="M6 1H18M6 13H18" stroke={CHART_COLORS.mist} strokeWidth="1.6" />
              </ItemLegenda>
            )}
          </ul>
          {fora.length > 0 && (
            <div className="text-app-label text-status-block-text">
              <p className="font-semibold">Fora da faixa de trabalho</p>
              <ul>
                {fora.map((p) => (
                  <li key={p.mm}>{textoForaDaFaixa(p)}</li>
                ))}
              </ul>
            </div>
          )}
          {/* No celular o desenho rola de lado para o nome das peneiras não ficar menor que 12px. */}
          <div
            className="overflow-x-auto"
            role="group"
            tabIndex={0}
            aria-label="Gráfico de distribuição granulométrica. Os valores estão na tabela abaixo."
          >
            <svg
              viewBox="0 0 640 350"
              className="block w-full min-w-[640px] max-w-[960px]"
              fontSize="12"
              fill={CHART_COLORS.lichen}
              aria-hidden="true"
              data-testid="grade-grafico-granulometria-desenho"
            >
              <defs>
                <pattern id={idHachura} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="5" height="5" fill="white" />
                  <rect width="2.4" height="5" fill={CHART_COLORS.blockDot} />
                </pattern>
              </defs>
              {PCT_NO_EIXO.map((pct) => (
                <g key={pct}>
                  <path d={`M${ESQ} ${y(pct)}H${DIR}`} stroke={CHART_COLORS.dataBorder} />
                  <text x={ESQ - 8} y={y(pct) + 4} textAnchor="end">
                    {pct}
                  </text>
                </g>
              ))}
              {/* Nomes em duas alturas: peneiras vizinhas ficam perto demais na escala logarítmica. */}
              {FE09_PENEIRAS.map(({ row, mm }, i) => (
                <path key={row} d={`M${x(mm)} ${i % 2 ? 20 : 36}V${BASE}`} stroke={CHART_COLORS.dataBorder} />
              ))}
              {FE09_PENEIRAS.map(({ row, mm, rotulo }, i) => (
                <text key={row} x={x(mm)} y={i % 2 ? 16 : 32} textAnchor="middle" fontWeight="600" fill={CHART_COLORS.forestInk} stroke="white" strokeWidth="4" paintOrder="stroke">
                  {rotulo}
                </text>
              ))}
              {MM_NO_EIXO.map((mm) => (
                <text key={mm} x={x(mm)} y={BASE + 17} textAnchor="middle">
                  {fmtMm(mm)}
                </text>
              ))}
              <text x={(ESQ + DIR) / 2} y={BASE + 38} textAnchor="middle">
                Abertura das peneiras (mm)
              </text>
              <text transform={`translate(13 ${(TOPO + BASE) / 2}) rotate(-90)`} textAnchor="middle">
                % passando
              </text>
              {faixa && <polygon points={faixa} fill={CHART_COLORS.chartTeal} fillOpacity="0.16" />}
              {pontos.flatMap((p) =>
                [p.min, p.max].map((lim, i) =>
                  lim === null ? null : (
                    <path key={`${p.mm}-${i}`} d={`M${x(p.mm) - 6} ${y(lim)}h12`} stroke={CHART_COLORS.mist} strokeWidth="1.6" />
                  )
                )
              )}
              <polyline points={linhaDaAmostra(pontos)} fill="none" stroke={CHART_COLORS.chartTeal} strokeWidth="2.4" />
              {pontos.map((p) =>
                limiteFurado(p) ? (
                  <rect
                    key={p.mm}
                    x={x(p.mm) - 6}
                    y={y(p.passante) - 6}
                    width="12"
                    height="12"
                    fill={`url(#${idHachura})`}
                    stroke={CHART_COLORS.blockDot}
                    strokeWidth="1.6"
                    data-testid="ponto-fora-da-faixa"
                  />
                ) : (
                  <circle key={p.mm} cx={x(p.mm)} cy={y(p.passante)} r="3.2" fill="white" stroke={CHART_COLORS.chartTeal} strokeWidth="2" />
                )
              )}
            </svg>
          </div>
          <table className="w-full text-[13px] border-collapse" data-testid="grade-grafico-granulometria-tabela">
            <caption className="sr-only">Pontos do gráfico de distribuição granulométrica</caption>
            <thead>
              <tr className="text-left text-lichen">
                <th scope="col">Peneira</th>
                <th scope="col">Abertura (mm)</th>
                <th scope="col">% passando</th>
                {temFaixa && <th scope="col">Faixa (%)</th>}
              </tr>
            </thead>
            <tbody>
              {pontos.map((p) => (
                <tr key={p.mm} className={limiteFurado(p) ? "text-status-block-text font-semibold" : undefined}>
                  <th scope="row" className="text-left font-medium">{p.rotulo}</th>
                  <td>{fmtMm(p.mm)}</td>
                  <td>{fmtPct(p.passante)}</td>
                  {temFaixa && (
                    <td>
                      {p.min === null && p.max === null
                        ? "—"
                        : `${fmtPct(p.min)} a ${fmtPct(p.max)}${limiteFurado(p) ? ", fora da faixa" : ""}`}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
