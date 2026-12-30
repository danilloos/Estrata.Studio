"use client";

import { useId, useState } from "react";
import { DIST_MAX_PERFIL_KM } from "@/lib/domain/cadastro/greide";
import { passosDoEixo, projetar, type Escala } from "@/lib/domain/cadastro/perfil_desenho";
import { cortarTerrenoPorObras, obraNoKm, TIPOS_OBRA_QUE_INTERROMPEM, type ObraDeArte } from "@/lib/domain/cadastro/perfil_obras";
import { passosDoEixoMinimo, posicionarRotulos, type FaixaCorteAterro, type PontoProjetoIntervalo, type PontoXY } from "@/lib/domain/cadastro/perfil_intervalo";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import type { ObraDoTrecho } from "@/lib/cadastro/greide/schema";
import { TIPO_OBRA_ARTE_ROTULO, type TipoObraArte } from "@/lib/cadastro/status";

/**
 * Desenho SVG do perfil: eixo X = km do marco, eixo Y = cota (m). O terreno primitivo (topografia) é a base: linha contínua
 * `chart-teal` sobre área `chart-cyan` translúcida. O projeto a executar vai por cima, em `chart-iris` tracejado. Entre as duas
 * linhas, a faixa de corte (terreno acima) e de aterro (terreno abaixo), com padrão além de cor. Ponte e viaduto em
 * `chart-plum` com contorno contínuo; passarela em `chart-saffron` com contorno tracejado. Sem biblioteca de gráfico. Todo
 * texto tem 12 px ou mais; a largura vem da escala (o contêiner decide), então 1 unidade do desenho é 1 px na tela.
 */
export const LARGURA_SVG = 960;

/** Estilo do projeto a executar: cor, traço e forma do marcador (a cor sozinha não distingue). */
export const ESTILO_PROJETO = Object.freeze({ cor: "text-chart-iris", traco: "8 5" as string | undefined });

/** Terreno primitivo: linha contínua. Sob ponte ou viaduto vai tracejado curto. */
export const ESTILO_TERRENO = Object.freeze({ cor: "text-chart-teal", largura: 2, tracoSobObra: "2 4" });

/** Faixas de corte e aterro: cor e padrão próprios. */
export const ESTILO_FAIXA = Object.freeze({
  corte: { cor: "text-chart-olive", rotulo: "Corte" },
  aterro: { cor: "text-chart-forest", rotulo: "Aterro" },
});

const FONTE = 12;
const R = 4.5;
const ALTURA_BARRA = 18;
/** Área de toque mínima de uma barra de obra, em px. */
const ALVO_TOQUE = 44;
/** Largura de uma letra de 12 px (aproximada), para decidir se o texto da obra cabe. */
const LARGURA_POR_LETRA = 7;

/** Amostra de legenda do terreno: linha contínua sobre a área. */
export function AmostraTerreno() {
  return (
    <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden>
      <rect x="1" y="6" width="32" height="7" className="text-chart-cyan" fill="currentColor" fillOpacity="0.3" />
      <line data-testid="legenda-traco-terreno" x1="1" y1="6" x2="33" y2="6" className={ESTILO_TERRENO.cor} stroke="currentColor" strokeWidth={ESTILO_TERRENO.largura} />
    </svg>
  );
}

/** Amostra de legenda do projeto: o mesmo traço e marcador que o desenho usa. */
export function AmostraProjeto() {
  return (
    <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden className={ESTILO_PROJETO.cor}>
      <line data-testid="legenda-traco-projeto" x1="1" y1="6" x2="33" y2="6" stroke="currentColor" strokeWidth="2" strokeDasharray={ESTILO_PROJETO.traco} />
      <rect x={17 - R} y={6 - R} width={2 * R} height={2 * R} fill="currentColor" />
    </svg>
  );
}

/** Amostra de legenda de uma barra de obra: o mesmo contorno, cor e traço da barra real. */
export function AmostraObra({ interrompe }: { interrompe: boolean }) {
  return (
    <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden className={interrompe ? "text-chart-plum" : "text-chart-saffron"}>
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

function PadraoFaixa({ id, tipo }: { id: string; tipo: "corte" | "aterro" }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform={tipo === "corte" ? "rotate(45)" : undefined} className={ESTILO_FAIXA[tipo].cor}>
      <rect width="6" height="6" fill="currentColor" fillOpacity={tipo === "corte" ? 0.18 : 0.3} />
      {tipo === "corte" ? (
        <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="1.5" />
      ) : (
        <circle cx="3" cy="3" r="1.5" fill="currentColor" />
      )}
    </pattern>
  );
}

/** Amostra de legenda de corte ou aterro: o mesmo padrão e cor da faixa. */
export function AmostraFaixa({ tipo }: { tipo: "corte" | "aterro" }) {
  const id = useId();
  return (
    <svg width="34" height="14" viewBox="0 0 34 14" aria-hidden className={ESTILO_FAIXA[tipo].cor}>
      <defs>
        <PadraoFaixa id={id} tipo={tipo} />
      </defs>
      <rect x="1" y="1" width="32" height="12" fill={`url(#${id})`} stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export interface PerfilGraficoProps {
  /** Texto do intervalo para o título acessível (ex.: "km 10,000 a 20,000"). */
  rotulo: string;
  escala: Escala;
  /** Terreno primitivo (topografia) no km do marco. */
  topografia: PontoXY[];
  /** Projeto a executar no km do marco. */
  projeto: PontoProjetoIntervalo[];
  mostrarProjeto: boolean;
  /** Faixas de corte e aterro; vazio = não desenha. */
  faixas: FaixaCorteAterro[];
  /** Índice do ponto do projeto em foco. */
  ativo: number | null;
  onAtivar: (i: number | null) => void;
  /** Nada a desenhar: some a régua de cota (os números seriam inventados). */
  semCota?: boolean;
  obras?: ObraDoTrecho[];
  /** Título do eixo vertical. */
  rotuloCota?: string;
}

function Marcador({ x, y }: { x: number; y: number }) {
  return <rect x={x - R} y={y - R} width={2 * R} height={2 * R} />;
}

/** Linhas do terreno: quebra onde o vão entre dois pontos passa do limite do banco, ou onde o ponto marca `quebraAntes` (sem medida no meio; não interpola no escuro). */
function segmentosDoTerreno<T extends PontoXY>(terreno: T[]): T[][] {
  const out: T[][] = [];
  let atual: T[] = [];
  for (const p of terreno) {
    const ult = atual[atual.length - 1];
    if (ult && (p.quebraAntes || Math.abs(p.km - ult.km) > DIST_MAX_PERFIL_KM + 1e-9)) {
      out.push(atual);
      atual = [];
    }
    atual.push(p);
  }
  if (atual.length) out.push(atual);
  return out;
}

/** Projeto em partes: só quebra entre pontos de trechos SNV diferentes e distantes (sem salto falso entre trechos). */
function segmentosDoProjeto(pontos: PontoProjetoIntervalo[]): PontoProjetoIntervalo[][] {
  const out: PontoProjetoIntervalo[][] = [];
  let atual: PontoProjetoIntervalo[] = [];
  for (const p of pontos) {
    const ult = atual[atual.length - 1];
    if (ult && ult.trecho !== p.trecho && p.km - ult.km > DIST_MAX_PERFIL_KM + 1e-9) {
      out.push(atual);
      atual = [];
    }
    atual.push(p);
  }
  if (atual.length) out.push(atual);
  return out;
}

/** Pontos sob ponte ou viaduto, em sequências, cada uma com o ponto vizinho de cada lado para a linha tracejada ligar à cheia. */
function trechosSobObra(pontos: PontoXY[], obras: ObraDeArte[]): PontoXY[][] {
  const out: PontoXY[][] = [];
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

export function PerfilGrafico({
  rotulo,
  escala,
  topografia,
  projeto,
  mostrarProjeto,
  faixas,
  ativo,
  onAtivar,
  semCota = false,
  obras = [],
  rotuloCota = "Cota (m)",
}: PerfilGraficoProps) {
  const { margem, plotLargura, plotAltura } = escala;
  const largura = margem.esq + plotLargura + margem.dir;
  const xs = passosDoEixoMinimo(escala.kmIni, escala.kmFim, Math.max(2, Math.floor(plotLargura / 90)), 3);
  const ys = semCota ? [] : passosDoEixo(escala.cotaIni, escala.cotaFim, 5);
  const pt = (km: number, cota: number) => projetar(escala, km, cota);
  const pts = (seg: PontoXY[]) => seg.map((p) => `${pt(p.km, p.cota).x},${pt(p.km, p.cota).y}`).join(" ");
  const idBase = useId();
  const idTitulo = `${idBase}-titulo`;
  const idDesc = `${idBase}-desc`;
  const yBase = margem.topo + plotAltura;
  // Barra em foco, passada pelo mouse ou tocada: mostra o nome completo mesmo onde ele não cabia.
  const [obraAtiva, setObraAtiva] = useState<number | null>(null);

  const solidos = cortarTerrenoPorObras(topografia, obras).segmentos.flatMap(segmentosDoTerreno).filter((s) => s.length > 0);
  // A área é contínua sob ponte e viaduto; só a linha do terreno vai tracejada ali.
  const areaTerreno = segmentosDoTerreno(topografia);
  const sob = trechosSobObra(topografia, obras).flatMap(segmentosDoTerreno);
  const caminhoFaixa = (f: FaixaCorteAterro) => {
    const cima = f.pontos.map((p) => pt(p.km, p.terreno));
    const baixo = [...f.pontos].reverse().map((p) => pt(p.km, p.projeto));
    return `M${[...cima, ...baixo].map((q) => `${q.x},${q.y}`).join(" L")} Z`;
  };

  // Texto de cada obra e posição final: dentro da área do desenho e sem sobrepor (o ativo vence).
  const textosObras = obras.map((o, i) => {
    const x1 = pt(o.kmInicial, escala.cotaIni).x;
    const x2 = pt(o.kmFinal, escala.cotaIni).x;
    const c = x1 + Math.max(x2 - x1, 2) / 2;
    const tipoRotulo = TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo;
    const ext = o.extensaoM == null ? "" : ` · ${formatDecimal(Math.round(o.extensaoM), 0)} m`;
    const textoCompleto = `${o.nome || tipoRotulo}${ext}`;
    const textoCurto = `${tipoRotulo}${ext}`;
    // O espaço vai até a borda do desenho e até a metade do caminho para o centro da obra vizinha.
    const centro = (o2: (typeof obras)[number]) =>
      (pt(o2.kmInicial, escala.cotaIni).x + Math.max(pt(o2.kmFinal, escala.cotaIni).x, pt(o2.kmInicial, escala.cotaIni).x + 2)) / 2;
    const vizinhas = obras.filter((_, j) => j !== i).map((o2) => Math.abs(centro(o2) - c) / 2 - 3);
    const meioLivre = Math.min(c - margem.esq, margem.esq + plotLargura - c, ...vizinhas);
    const cabe = (t: string) => (t.length * LARGURA_POR_LETRA) / 2 <= meioLivre;
    const ativa = obraAtiva === i;
    // Nome e extensão se couberem; senão tipo e extensão; senão nada (o título acessível diz tudo).
    const texto = ativa ? textoCompleto : cabe(textoCompleto) ? textoCompleto : cabe(textoCurto) ? textoCurto : null;
    return { c, texto, ativa };
  });
  const posicoes = posicionarRotulos(
    textosObras.map((t) => ({ centro: t.c, largura: (t.texto?.length ?? 0) * LARGURA_POR_LETRA, ativo: t.ativa })),
    { xMin: margem.esq, xMax: margem.esq + plotLargura },
  );

  return (
    <svg viewBox={`0 0 ${largura} ${escala.altura}`} className="block h-auto w-full" role="group" aria-labelledby={idTitulo} aria-describedby={idDesc}>
      <title id={idTitulo}>{`Perfil longitudinal, ${rotulo}`}</title>
      <desc id={idDesc}>
        {`Gráfico de linhas. Eixo horizontal: quilômetro do marco, de ${formatDecimal(escala.kmIni, 3)} a ${formatDecimal(escala.kmFim, 3)}. Eixo vertical: cota em metros${semCota ? ", sem dados neste intervalo" : `, de ${formatDecimal(escala.cotaIni, 1)} a ${formatDecimal(escala.cotaFim, 1)}`}. Terreno primitivo e projeto a executar.${topografia.length > 0 ? ` Terreno: ${topografia.length} ${topografia.length === 1 ? "ponto" : "pontos"}.` : ""} Os mesmos números estão nas tabelas abaixo.`}
      </desc>

      <defs>
        <PadraoFaixa id={`${idBase}-corte`} tipo="corte" />
        <PadraoFaixa id={`${idBase}-aterro`} tipo="aterro" />
      </defs>

      <g className="text-lichen" fontSize={FONTE} fill="currentColor" aria-hidden>
        {ys.map((v) => {
          const { y } = pt(escala.kmIni, v);
          return (
            <g key={`y${v}`}>
              <line x1={margem.esq} x2={margem.esq + plotLargura} y1={y} y2={y} stroke="currentColor" strokeOpacity="0.2" />
              <text x={margem.esq - 6} y={y + 4} textAnchor="end" className="font-mono">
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
          Km do marco
        </text>
        <text transform={`translate(${FONTE} ${margem.topo + plotAltura / 2}) rotate(-90)`} textAnchor="middle">
          {rotuloCota}
        </text>
      </g>

      {topografia.length > 0 && (
        <g data-testid="area-terreno" className="text-chart-cyan">
          {areaTerreno
            .filter((s) => s.length >= 2)
            .map((s, i) => {
              const a = pt(s[0].km, s[0].cota);
              const b = pt(s[s.length - 1].km, s[s.length - 1].cota);
              return <path key={i} d={`M${a.x},${yBase} L${s.map((p) => `${pt(p.km, p.cota).x},${pt(p.km, p.cota).y}`).join(" L")} L${b.x},${yBase} Z`} fill="currentColor" fillOpacity="0.3" stroke="none" />;
            })}
        </g>
      )}

      {(["corte", "aterro"] as const).map((tipo) => {
        const lista = faixas.filter((f) => f.tipo === tipo);
        if (lista.length === 0) return null;
        return (
          <g key={tipo} data-testid={`faixa-${tipo}`} className={ESTILO_FAIXA[tipo].cor}>
            {lista.map((f, i) => (
              <path key={i} d={caminhoFaixa(f)} fill={`url(#${idBase}-${tipo})`} stroke="none" />
            ))}
          </g>
        );
      })}

      {topografia.length > 0 && (
        <g data-testid="serie-topografia" className={ESTILO_TERRENO.cor} fill="none" stroke="currentColor" strokeWidth={ESTILO_TERRENO.largura}>
          {solidos.map((seg, i) => (
            <polyline key={i} points={pts(seg)} />
          ))}
          {/* o levantamento passou sobre a ponte ou viaduto: o trecho não some, vai tracejado */}
          {sob.map((seg, i) => (
            <polyline key={`sob${i}`} data-sob-obra points={pts(seg)} strokeDasharray={ESTILO_TERRENO.tracoSobObra} />
          ))}
        </g>
      )}

      {obras.map((o, i) => {
        const x1 = pt(o.kmInicial, escala.cotaIni).x;
        const x2 = pt(o.kmFinal, escala.cotaIni).x;
        const larguraBarra = Math.max(x2 - x1, 2);
        const tipoRotulo = TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo;
        const interrompe = TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo);
        const { c, texto } = textosObras[i];
        const { visivel, x: xTexto } = posicoes[i];
        const rotuloObra = `${tipoRotulo}${o.nome ? `: ${o.nome}` : ""}${
          o.extensaoM == null ? "" : `, extensão ${formatDecimal(Math.round(o.extensaoM), 0)} m`
        }, km ${formatDecimal(o.kmInicial, 3)} a ${formatDecimal(o.kmFinal, 3)}. ${
          interrompe ? "Terreno interrompido." : "Terreno não interrompido."
        }`;
        const larguraToque = Math.max(larguraBarra, ALVO_TOQUE);
        return (
          <g
            key={i}
            data-testid={`barra-obra-${i}`}
            className={`${interrompe ? "text-chart-plum" : "text-chart-saffron"} outline-none focus-visible:[&>rect]:stroke-[3]`}
            role="img"
            tabIndex={0}
            aria-label={rotuloObra}
            onFocus={() => setObraAtiva(i)}
            onBlur={() => setObraAtiva(null)}
            onMouseEnter={() => setObraAtiva(i)}
            onMouseLeave={() => setObraAtiva(null)}
            onClick={() => setObraAtiva(i)}
          >
            <title>{rotuloObra}</title>
            <rect
              x={x1}
              y={margem.topo}
              width={larguraBarra}
              height={ALTURA_BARRA}
              fill="currentColor"
              fillOpacity="0.15"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray={interrompe ? undefined : "5 3"}
              className="transition-[stroke-width] duration-state ease-lattice motion-reduce:transition-none"
            />
            {/* área de toque de 44 px, transparente: a barra desenhada é fina */}
            <rect
              data-alvo-toque
              x={c - larguraToque / 2}
              y={margem.topo + ALTURA_BARRA / 2 - ALVO_TOQUE / 2}
              width={larguraToque}
              height={ALVO_TOQUE}
              fill="transparent"
              stroke="none"
            />
            {texto && visivel && (
              <text x={xTexto} y={margem.topo - 5} textAnchor="middle" fontSize={FONTE} fill="currentColor" aria-hidden>
                {texto}
              </text>
            )}
          </g>
        );
      })}

      {mostrarProjeto && projeto.length > 0 && (
        <g data-testid="serie-projeto" className={ESTILO_PROJETO.cor}>
          {segmentosDoProjeto(projeto).map((seg, i) => (
            <polyline key={i} points={pts(seg)} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={ESTILO_PROJETO.traco} />
          ))}
          {projeto.map((p, i) => {
            const { x, y } = pt(p.km, p.cota);
            const marcado = ativo === i;
            return (
              <g
                key={`${p.trecho}-${p.kmSnv}`}
                role="button"
                tabIndex={0}
                aria-label={`Projeto a executar, km ${formatDecimal(p.km, 3)}, cota ${formatDecimal(p.cota, 3)} m`}
                fill="currentColor"
                stroke={marcado ? "currentColor" : "none"}
                strokeWidth="3"
                strokeOpacity="0.35"
                className="cursor-pointer outline-none focus-visible:[&>*]:stroke-current"
                onMouseEnter={() => onAtivar(i)}
                onMouseLeave={() => onAtivar(null)}
                onFocus={() => onAtivar(i)}
                onBlur={() => onAtivar(null)}
                onClick={() => onAtivar(i)}
              >
                {/* alvo de toque maior que o marcador */}
                <circle cx={x} cy={y} r={20} fill="transparent" />
                <Marcador x={x} y={y} />
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
