import { useId } from "react";
import { ROTULO_CIMENTO, resistenciaEsperada, type ClasseCimento } from "@/lib/domain/concreto/curva_resistencia";
import { formatDecimalAte } from "@/lib/domain/format";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

export interface Rompimento {
  idadeDias: number;
  mpa: number;
}

const ESQ = 48;
const DIR = 624;
const TOPO = 20;
const BASE = 240;
const IDADES_DO_EIXO = [1, 3, 7, 14, 28, 63, 91, 180, 365];
const IDADES_DA_TABELA = [3, 7, 14, 21, 28];

const mpa = (n: number) => `${formatDecimalAte(n, 1)} MPa`;

/**
 * Curva da resistência esperada até 28 dias, com os rompimentos já lançados. A escala do tempo é pela raiz da idade, para os
 * primeiros dias não ficarem espremidos. A tabela repete os números: o desenho não é o único canal da informação.
 */
export function CurvaResistencia({ fck, cimento, rompimentos }: { fck: number; cimento: ClasseCimento; rompimentos: readonly Rompimento[] }) {
  const id = useId();
  if (!(fck > 0)) return null;
  const esperado = (idade: number) => resistenciaEsperada(fck, idade, cimento);
  const pontos = rompimentos
    .flatMap((r) => {
      const alvo = esperado(r.idadeDias);
      return alvo === null ? [] : [{ ...r, alvo, abaixo: Math.round(r.mpa * 10) / 10 < alvo }];
    })
    .sort((a, b) => a.idadeDias - b.idadeDias);

  const idadeMax = Math.max(28, ...pontos.map((p) => p.idadeDias));
  const passo = fck > 40 ? 20 : 10;
  const teto = Math.ceil(Math.max(fck * 1.15, ...pontos.map((p) => p.mpa * 1.05)) / passo) * passo;
  const x = (dias: number) => Number((ESQ + ((DIR - ESQ) * (Math.sqrt(dias) - 1)) / (Math.sqrt(idadeMax) - 1)).toFixed(1));
  const y = (v: number) => Number((BASE - ((BASE - TOPO) * v) / teto).toFixed(1));
  const dias = Array.from({ length: 28 }, (_, i) => i + 1);
  if (idadeMax > 28) dias.push(idadeMax);
  const curva = dias.map((d) => `${x(d)},${y(esperado(d) ?? 0)}`).join(" ");
  const idades = [...new Set([...IDADES_DA_TABELA, ...pontos.map((p) => p.idadeDias)])].sort((a, b) => a - b);

  return (
    <section className="bg-paper border border-subtle rounded-md p-4 space-y-3" aria-labelledby={id} data-testid="curva-resistencia">
      <h2 id={id} className="font-display text-app-card text-forest-ink">
        Resistência esperada no tempo
      </h2>
      <p className="text-app-body text-lichen max-w-[70ch]">
        fck {mpa(fck)}. Endurecimento do cimento: {ROTULO_CIMENTO[cimento]}. Antes de 28 dias o resultado
        é um alerta: o concreto é aceito pelo rompimento aos 28 dias.
      </p>
      <div className="overflow-x-auto" role="group" tabIndex={0} aria-label="Gráfico da resistência esperada. Os valores estão na tabela abaixo.">
        <svg viewBox="0 0 640 290" className="block w-full min-w-[560px] max-w-[640px]" fontSize="13" fill={CHART_COLORS.lichen} aria-hidden="true">
          {Array.from({ length: teto / passo + 1 }, (_, i) => i * passo).map((v) => (
            <g key={v}>
              <path d={`M${ESQ} ${y(v)}H${DIR}`} stroke={CHART_COLORS.dataBorder} />
              <text x={ESQ - 8} y={y(v) + 4} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          {IDADES_DO_EIXO.filter((d) => d <= idadeMax).map((d) => (
            <text key={d} x={x(d)} y={BASE + 19} textAnchor="middle">
              {d}
            </text>
          ))}
          <text x={(ESQ + DIR) / 2} y={BASE + 42} textAnchor="middle">
            Idade do concreto (dias)
          </text>
          <text transform={`translate(13 ${(TOPO + BASE) / 2}) rotate(-90)`} textAnchor="middle">
            Resistência (MPa)
          </text>
          <polyline points={curva} fill="none" stroke={CHART_COLORS.chartTeal} strokeWidth="2.4" />
          {pontos.map((p, i) =>
            p.abaixo ? (
              <rect key={i} x={x(p.idadeDias) - 5.5} y={y(p.mpa) - 5.5} width="11" height="11" fill={CHART_COLORS.blockDot} stroke="white" strokeWidth="1.5" data-testid="rompimento-abaixo" />
            ) : (
              <circle key={i} cx={x(p.idadeDias)} cy={y(p.mpa)} r="5.5" fill={CHART_COLORS.okDot} stroke="white" strokeWidth="1.5" data-testid="rompimento-ok" />
            )
          )}
        </svg>
      </div>
      <table className="w-full max-w-[560px] text-app-body border-collapse">
        <caption className="sr-only">Resistência esperada e resultados por idade</caption>
        <thead>
          <tr className="text-left text-lichen border-b border-subtle">
            <th scope="col" className="py-1.5 pr-3 font-semibold">Idade</th>
            <th scope="col" className="py-1.5 pr-3 font-semibold">Esperado</th>
            <th scope="col" className="py-1.5 font-semibold">Resultado</th>
          </tr>
        </thead>
        <tbody>
          {idades.map((d) => {
            const doDia = pontos.filter((p) => p.idadeDias === d);
            const alvo = esperado(d);
            return (
              <tr key={d} className="border-b border-subtle last:border-0 align-top">
                <th scope="row" className="py-1.5 pr-3 text-left font-medium whitespace-nowrap">
                  {d} {d === 1 ? "dia" : "dias"}
                </th>
                <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">{alvo === null ? "—" : mpa(alvo)}</td>
                <td className="py-1.5 tabular-nums">
                  {doDia.length === 0
                    ? "—"
                    : doDia.map((p, i) => (
                        <span key={i} className={`block ${p.abaixo ? "text-status-block-text font-semibold" : ""}`}>
                          {mpa(p.mpa)}
                          {p.abaixo ? ", abaixo do esperado" : ""}
                        </span>
                      ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
