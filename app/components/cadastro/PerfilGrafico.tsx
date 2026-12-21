"use client";

import { DIST_MAX_PERFIL_KM } from "@/lib/domain/cadastro/greide";
import { passosDoEixo, projetar, type Escala } from "@/lib/domain/cadastro/perfil_desenho";
import { useState } from "react";
import { cortarTerrenoPorObras, obraNoKm, TIPOS_OBRA_QUE_INTERROMPEM, type ObraDeArte } from "@/lib/domain/cadastro/perfil_obras";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import type { ObraDoTrecho, PontoGreide, PontoTerreno } from "@/lib/cadastro/greide/schema";
import { CENARIOS_GREIDE, CENARIO_ROTULO, TIPO_OBRA_ARTE_ROTULO, type CenarioGreide, type TipoObraArte } from "@/lib/cadastro/status";

/**
 * Desenho SVG do perfil: eixo X = km SNV, eixo Y = cota (m). Terreno primitivo, relevo estimado e greide de cada cenário
 * (planejado e executado). Cada cenário tem cor, traço e forma de marcador próprios (a cor sozinha não distingue). Sem
 * biblioteca de gráfico.
 */
export const LARGURA_SVG = 960;

export const ESTILO_CENARIO: Readonly<Record<CenarioGreide, { cor: string; traco: string | undefined; forma: "circulo" | "quadrado" | "losango" }>> =
  Object.freeze({
    PLANEJADO: { cor: "text-chart-iris", traco: "8 5", forma: "quadrado" },
    EXECUTADO: { cor: "text-chart-saffron", traco: "2 4", forma: "losango" },
  });

/**
 * As duas linhas de terreno. A topografia (terreno primitivo) tem ~50 pontos por km, por isso é só uma linha (sem marcador
 * nem foco por ponto). Distinção sem depender de cor: o relevo estimado (marcos) em tracejado curto, o terreno primitivo
 * em traço-ponto, e cores diferentes.
 */
export const ESTILO_TERRENO = Object.freeze({
  marcos: { cor: "text-lichen", traco: "4 3" as string | undefined, largura: 1.5 },
  topografia: { cor: "text-chart-teal", traco: "10 3 2 3", largura: 2 },
});

/** Amostra de legenda de uma linha de terreno: o mesmo traço e cor que o desenho usa. */
export function AmostraTerreno({ fonte }: { fonte: keyof typeof ESTILO_TERRENO }) {
  const e = ESTILO_TERRENO[fonte];
  return (
    <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden className={e.cor}>
      <line
        data-testid={`legenda-traco-terreno-${fonte}`}
        x1="1"
        y1="6"
        x2="33"
        y2="6"
        stroke="currentColor"
        strokeWidth={e.largura}
        strokeDasharray={e.traco}
      />
    </svg>
  );
}

/** Amostra de legenda de uma barra de obra: o mesmo contorno, preenchimento e traço da barra real. */
export function AmostraObra({ interrompe }: { interrompe: boolean }) {
  return (
    <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden className="text-forest-ink">
      <rect
        x="1"
        y="1"
        width="32"
        height="12"
        fill="currentColor"
        fillOpacity="0.15"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={interrompe ? undefined : "5 3"}
      />
    </svg>
  );
}

export interface PontoAtivo {
  cenario: CenarioGreide;
  km: number;
}

export interface PerfilGraficoProps {
  trecho: string;
  escala: Escala;
  terreno: PontoTerreno[];
  greide: Record<CenarioGreide, PontoGreide[]>;
  visiveis: Record<CenarioGreide, boolean>;
  ativo: PontoAtivo | null;
  onAtivar: (p: PontoAtivo | null) => void;
  /** O trecho não tem nenhuma cota para desenhar: some a régua de cota (os números seriam inventados). */
  semCota?: boolean;
  /** Terreno da topografia; ausente ou vazio = nada a desenhar. */
  topografia?: PontoTerreno[];
  /** Liga e desliga cada linha de terreno. Padrão: ligadas. */
  mostrarMarcos?: boolean;
  mostrarTopografia?: boolean;
  /** Obras de arte do trecho: no intervalo de cada uma a linha do terreno é interrompida e entra uma barra com o nome. Padrão: nenhuma. */
  obras?: ObraDoTrecho[];
}

const R = 4.5;
const ALTURA_BARRA = 18;
/** Largura mínima da barra para caber o texto acima dela (12 px de fonte, ~7 px por letra); abaixo disso o texto encurta ou some. */
const LARGURA_POR_LETRA = 7;

function Marcador({ forma, x, y }: { forma: "circulo" | "quadrado" | "losango"; x: number; y: number }) {
  if (forma === "circulo") return <circle cx={x} cy={y} r={R} />;
  if (forma === "quadrado") return <rect x={x - R} y={y - R} width={2 * R} height={2 * R} />;
  return <polygon points={`${x},${y - R - 1} ${x + R + 1},${y} ${x},${y + R + 1} ${x - R - 1},${y}`} />;
}

/** Amostra de legenda: o mesmo traço e marcador que o desenho usa. */
export function AmostraLegenda({ cenario }: { cenario: CenarioGreide }) {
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

/** Pontos sob ponte ou viaduto, em sequências, cada uma com o ponto vizinho de cada lado para a linha tracejada ligar à cheia. */
function trechosSobObra(pontos: PontoTerreno[], obras: ObraDeArte[]): PontoTerreno[][] {
  const out: PontoTerreno[][] = [];
  let ini = -1;
  const fecha = (fim: number) => {
    if (ini >= 0) out.push(pontos.slice(Math.max(ini - 1, 0), Math.min(fim + 2, pontos.length)));
    ini = -1;
  };
  pontos.forEach((p, i) => {
    if (obraNoKm(p.km, obras)) {
      if (ini < 0) ini = i;
    } else fecha(i - 1);
  });
  fecha(pontos.length - 1);
  return out;
}

function LinhaTerreno({ id, fonte, pontos, pt, obras }: {
  id: string;
  fonte: keyof typeof ESTILO_TERRENO;
  pontos: PontoTerreno[];
  pt: (km: number, cota: number) => { x: number; y: number };
  obras: ObraDeArte[];
}) {
  const e = ESTILO_TERRENO[fonte];
  const desenha = (seg: PontoTerreno[]) => seg.map((p) => `${pt(p.km, p.cota).x},${pt(p.km, p.cota).y}`).join(" ");
  // Terreno primitivo: o levantamento passou sobre a obra, então o trecho sob ponte ou viaduto não some; vai tracejado.
  const sob = fonte === "topografia" ? trechosSobObra(pontos, obras).flatMap(segmentosDoTerreno) : [];
  return (
    <g data-testid={id} className={e.cor} fill="none" stroke="currentColor" strokeWidth={e.largura} strokeDasharray={e.traco}>
      {cortarTerrenoPorObras(pontos, obras).segmentos.flatMap(segmentosDoTerreno).map((seg, i) => (
        <polyline key={i} points={desenha(seg)} />
      ))}
      {sob.map((seg, i) => (
        <polyline key={`sob${i}`} data-sob-obra points={desenha(seg)} strokeDasharray="2 4" />
      ))}
    </g>
  );
}

export function PerfilGrafico({
  trecho,
  escala,
  terreno,
  greide,
  visiveis,
  ativo,
  onAtivar,
  semCota = false,
  topografia = [],
  mostrarMarcos = true,
  mostrarTopografia = true,
  obras = [],
}: PerfilGraficoProps) {
  const { margem, plotLargura, plotAltura } = escala;
  const xs = passosDoEixo(escala.kmIni, escala.kmFim, 8);
  const ys = semCota ? [] : passosDoEixo(escala.cotaIni, escala.cotaFim, 5);
  const pt = (km: number, cota: number) => projetar(escala, km, cota);
  const idTitulo = `perfil-titulo-${trecho}`;
  const idDesc = `perfil-desc-${trecho}`;
  // Barra em foco, passada pelo mouse ou tocada: mostra o nome completo mesmo onde ele não cabia.
  const [obraAtiva, setObraAtiva] = useState<number | null>(null);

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
        {`Gráfico de linhas. Eixo horizontal: quilômetro SNV, de ${formatDecimal(escala.kmIni, 3)} a ${formatDecimal(escala.kmFim, 3)}. Eixo vertical: cota em metros${semCota ? ", sem dados neste trecho" : `, de ${formatDecimal(escala.cotaIni, 1)} a ${formatDecimal(escala.cotaFim, 1)}`}. Terreno primitivo e greide de cada cenário.${topografia.length > 0 ? ` Terreno da topografia: ${topografia.length} ${topografia.length === 1 ? "ponto" : "pontos"}.` : ""} Os mesmos números estão nas tabelas abaixo.`}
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

      {mostrarMarcos && terreno.length > 0 && (
        <LinhaTerreno id="serie-terreno" fonte="marcos" pontos={terreno} pt={pt} obras={obras} />
      )}
      {mostrarTopografia && topografia.length > 0 && (
        <LinhaTerreno id="serie-topografia" fonte="topografia" pontos={topografia} pt={pt} obras={obras} />
      )}

      {obras.map((o, i) => {
        const x1 = pt(o.kmInicial, escala.cotaIni).x;
        const x2 = pt(o.kmFinal, escala.cotaIni).x;
        const largura = Math.max(x2 - x1, 2);
        const tipoRotulo = TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo;
        const interrompe = TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo);
        const ext = o.extensaoM == null ? "" : ` · ${formatDecimal(Math.round(o.extensaoM), 0)} m`;
        const textoCompleto = `${o.nome || tipoRotulo}${ext}`;
        const textoCurto = `${tipoRotulo}${ext}`;
        // O texto fica acima da barra e pode ser mais largo que ela: o espaço vai até a borda do desenho e até a metade
        // do caminho para o centro da obra vizinha.
        const centro = (o2: (typeof obras)[number]) => (pt(o2.kmInicial, escala.cotaIni).x + Math.max(pt(o2.kmFinal, escala.cotaIni).x, pt(o2.kmInicial, escala.cotaIni).x + 2)) / 2;
        const c = x1 + largura / 2;
        const vizinhas = obras.filter((_, j) => j !== i).map((o2) => Math.abs(centro(o2) - c) / 2 - 3);
        const meioLivre = Math.min(c - margem.esq, margem.esq + plotLargura - c, ...vizinhas);
        const cabe = (t: string) => (t.length * LARGURA_POR_LETRA) / 2 <= meioLivre;
        // Nome e extensão se couberem; senão tipo e extensão; senão nada (o título acessível diz tudo).
        const ativa = obraAtiva === i;
        const texto = ativa ? textoCompleto : cabe(textoCompleto) ? textoCompleto : cabe(textoCurto) ? textoCurto : null;
        const meioTexto = ((texto?.length ?? 0) * LARGURA_POR_LETRA) / 2;
        const xTexto = ativa ? Math.min(Math.max(c, margem.esq + meioTexto), margem.esq + plotLargura - meioTexto) : c;
        const rotulo = `${tipoRotulo}${o.nome ? `: ${o.nome}` : ""}${
          o.extensaoM == null ? "" : `, extensão ${formatDecimal(Math.round(o.extensaoM), 0)} m`
        }, km ${formatDecimal(o.kmInicial, 3)} a ${formatDecimal(o.kmFinal, 3)}. ${
          interrompe ? "Terreno interrompido." : "Terreno não interrompido."
        }`;
        return (
          <g key={i} data-testid={`barra-obra-${i}`} className="text-forest-ink outline-none focus-visible:[&>rect]:stroke-[3]" role="img"
            tabIndex={0}
            aria-label={rotulo}
            onFocus={() => setObraAtiva(i)}
            onBlur={() => setObraAtiva(null)}
            onMouseEnter={() => setObraAtiva(i)}
            onMouseLeave={() => setObraAtiva(null)}
            onClick={() => setObraAtiva(i)}
          >
            <title>{rotulo}</title>
            <rect
              x={x1}
              y={margem.topo}
              width={largura}
              height={ALTURA_BARRA}
              fill="currentColor"
              fillOpacity="0.15"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray={interrompe ? undefined : "5 3"}
            />
            {texto && (
              <text
                x={xTexto}
                y={margem.topo - 5}
                textAnchor="middle"
                fontSize="12"
                fill="currentColor"
                aria-hidden
              >
                {texto}
              </text>
            )}
          </g>
        );
      })}

      {CENARIOS_GREIDE.map((c) => {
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
