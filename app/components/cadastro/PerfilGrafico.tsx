"use client";

import { DIST_MAX_PERFIL_KM } from "@/lib/domain/cadastro/greide";
import { passosDoEixo, projetar, type Escala } from "@/lib/domain/cadastro/perfil_desenho";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import type { PontoGreide, PontoTerreno } from "@/lib/cadastro/greide/schema";
import { CENARIOS, CENARIO_ROTULO, type Cenario } from "@/lib/cadastro/status";

/**
 * Desenho SVG do perfil: eixo X = km SNV, eixo Y = cota (m). Terreno levantado e greide de cada cenário. Cada cenário tem
 * cor, traço e forma de marcador próprios (a cor sozinha não distingue). Sem biblioteca de gráfico.
 */
export const LARGURA_SVG = 960;

export const ESTILO_CENARIO: Readonly<Record<Cenario, { cor: string; traco: string | undefined; forma: "circulo" | "quadrado" | "losango" }>> =
  Object.freeze({
    EXISTENTE: { cor: "text-chart-olive", traco: undefined, forma: "circulo" },
    PLANEJADO: { cor: "text-chart-iris", traco: "8 5", forma: "quadrado" },
    EXECUTADO: { cor: "text-chart-saffron", traco: "2 4", forma: "losango" },
  });

export interface PontoAtivo {
  cenario: Cenario;
  km: number;
}

export interface PerfilGraficoProps {
  trecho: string;
  escala: Escala;
  terreno: PontoTerreno[];
  greide: Record<Cenario, PontoGreide[]>;
  visiveis: Record<Cenario, boolean>;
  ativo: PontoAtivo | null;
  onAtivar: (p: PontoAtivo | null) => void;
  /** O trecho não tem nenhuma cota para desenhar: some a régua de cota (os números seriam inventados). */
  semCota?: boolean;
}

const R = 4.5;

function Marcador({ forma, x, y }: { forma: "circulo" | "quadrado" | "losango"; x: number; y: number }) {
  if (forma === "circulo") return <circle cx={x} cy={y} r={R} />;
  if (forma === "quadrado") return <rect x={x - R} y={y - R} width={2 * R} height={2 * R} />;
  return <polygon points={`${x},${y - R - 1} ${x + R + 1},${y} ${x},${y + R + 1} ${x - R - 1},${y}`} />;
}

/** Amostra de legenda: o mesmo traço e marcador que o desenho usa. */
export function AmostraLegenda({ cenario }: { cenario: Cenario }) {
  const e = ESTILO_CENARIO[cenario];
  return (
    <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden className={e.cor}>
      <line
        data-testid={`legenda-traco-${cenario}`}
        x1="1"
        y1="6"
        x2="33"
        y2="6"
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray={e.traco}
      />
      <g fill="currentColor" transform="translate(11 0)">
        <Marcador forma={e.forma} x={6} y={6} />
      </g>
    </svg>
  );
}

/** Linhas do terreno: quebra onde o vão entre dois pontos passa do limite do banco (não interpola no escuro). */
function segmentosDoTerreno(terreno: PontoTerreno[]): PontoTerreno[][] {
  const out: PontoTerreno[][] = [];
  let atual: PontoTerreno[] = [];
  for (const p of terreno) {
    const ult = atual[atual.length - 1];
    if (ult && Math.abs(p.km - ult.km) > DIST_MAX_PERFIL_KM + 1e-9) {
      out.push(atual);
      atual = [];
    }
    atual.push(p);
  }
  if (atual.length) out.push(atual);
  return out;
}

export function PerfilGrafico({ trecho, escala, terreno, greide, visiveis, ativo, onAtivar, semCota = false }: PerfilGraficoProps) {
  const { margem, plotLargura, plotAltura } = escala;
  const xs = passosDoEixo(escala.kmIni, escala.kmFim, 8);
  const ys = semCota ? [] : passosDoEixo(escala.cotaIni, escala.cotaFim, 5);
  const pt = (km: number, cota: number) => projetar(escala, km, cota);
  const idTitulo = `perfil-titulo-${trecho}`;
  const idDesc = `perfil-desc-${trecho}`;

  return (
    <svg
      viewBox={`0 0 ${LARGURA_SVG} ${escala.altura}`}
      className="w-full h-auto"
      role="group"
      aria-labelledby={idTitulo}
      aria-describedby={idDesc}
    >
      <title id={idTitulo}>{`Perfil longitudinal do trecho ${trecho}`}</title>
      <desc id={idDesc}>
        {`Gráfico de linhas. Eixo horizontal: quilômetro SNV, de ${formatDecimal(escala.kmIni, 3)} a ${formatDecimal(escala.kmFim, 3)}. Eixo vertical: cota em metros${semCota ? ", sem dados neste trecho" : `, de ${formatDecimal(escala.cotaIni, 1)} a ${formatDecimal(escala.cotaFim, 1)}`}. Terreno levantado e greide de cada cenário. Os mesmos números estão nas tabelas abaixo.`}
      </desc>

      <g className="text-lichen" fontSize="11" fill="currentColor" aria-hidden>
        {ys.map((v) => {
          const { y } = pt(escala.kmIni, v);
          return (
            <g key={`y${v}`}>
              <line x1={margem.esq} x2={margem.esq + plotLargura} y1={y} y2={y} stroke="currentColor" strokeOpacity="0.2" />
              <text x={margem.esq - 8} y={y + 4} textAnchor="end" className="font-mono">
                {formatDecimalAte(v, 1)}
              </text>
            </g>
          );
        })}
        {xs.map((v) => {
          const { x } = pt(v, escala.cotaIni);
          return (
            <g key={`x${v}`}>
              <line x1={x} x2={x} y1={margem.topo} y2={margem.topo + plotAltura} stroke="currentColor" strokeOpacity="0.12" />
              <text x={x} y={margem.topo + plotAltura + 16} textAnchor="middle" className="font-mono">
                {formatDecimalAte(v, 3)}
              </text>
            </g>
          );
        })}
        <text x={margem.esq + plotLargura / 2} y={escala.altura - 6} textAnchor="middle">
          Km SNV
        </text>
        <text transform={`translate(14 ${margem.topo + plotAltura / 2}) rotate(-90)`} textAnchor="middle">
          Cota (m)
        </text>
      </g>

      {terreno.length > 0 && (
        <g data-testid="serie-terreno" className="text-lichen" fill="none" stroke="currentColor" strokeWidth="1.5">
          {segmentosDoTerreno(terreno).map((seg, i) => (
            <polyline key={i} points={seg.map((p) => `${pt(p.km, p.cota).x},${pt(p.km, p.cota).y}`).join(" ")} />
          ))}
        </g>
      )}

      {CENARIOS.map((c) => {
        const pontos = greide[c];
        if (!visiveis[c] || pontos.length === 0) return null;
        const e = ESTILO_CENARIO[c];
        return (
          <g key={c} data-testid={`serie-${c}`} className={e.cor}>
            <polyline
              points={pontos.map((p) => `${pt(p.km, p.cota).x},${pt(p.km, p.cota).y}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray={e.traco}
            />
            {pontos.map((p) => {
              const { x, y } = pt(p.km, p.cota);
              const marcado = ativo?.cenario === c && ativo.km === p.km;
              return (
                <g
                  key={p.km}
                  role="button"
                  tabIndex={0}
                  aria-label={`${CENARIO_ROTULO[c]}, km ${formatDecimal(p.km, 3)}, cota ${formatDecimal(p.cota, 3)} m`}
                  fill="currentColor"
                  stroke={marcado ? "currentColor" : "none"}
                  strokeWidth="3"
                  strokeOpacity="0.35"
                  className="cursor-pointer outline-none focus-visible:[&>*]:stroke-current"
                  onMouseEnter={() => onAtivar({ cenario: c, km: p.km })}
                  onMouseLeave={() => onAtivar(null)}
                  onFocus={() => onAtivar({ cenario: c, km: p.km })}
                  onBlur={() => onAtivar(null)}
                >
                  {/* alvo de toque maior que o marcador */}
                  <circle cx={x} cy={y} r={12} fill="transparent" />
                  <Marcador forma={e.forma} x={x} y={y} />
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
