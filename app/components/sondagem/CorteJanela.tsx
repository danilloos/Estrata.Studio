"use client";

import { useId } from "react";
import { formatDecimalAte } from "@/lib/domain/format";
import { espessuraTotalCm, FUNCAO_PAVIMENTO_ROTULO } from "@/lib/domain/sondagem/janela_pavimento";
import { useLarguraDesenho } from "@/lib/hooks/useLarguraDesenho";
import { Hachura, hachuraDe, nomeMaterial, SUBLEITO, type Material } from "./materiais";

/**
 * Corte em caixa da janela ou do testemunho (protótipo aprovado): camadas na escala, em cm, com a espessura ao lado.
 * O subleito aparece cortado embaixo e não entra na espessura total. Camada sem função ou sem material continua no desenho.
 */
export interface CamadaCorte extends Material {
  /** Profundidades em metros; null enquanto não foram digitadas. */
  de: number | null;
  ate: number | null;
  /** Estados da camada já por extenso. */
  estados?: string[];
}

const FONTE = 12;
const LINHA = 15;
const ESQ = 52;
const FOLGA = 18;
const TOPO = 28;
const ROTULO_MIN = 176;
const PX_POR_CM = 6;
/** Corte mais fundo que isto encolhe a escala, para o desenho caber na tela. */
const ALTURA_MAX = 720;
const SUBLEITO_PX = 46;
const PX_POR_LETRA = 7;

const cm = (m: number) => Math.round(m * 10000) / 100;
const cmTexto = (v: number) => `${formatDecimalAte(v, 1)} cm`;

const nomeFuncao = (c: Material) => (c.funcao ? (FUNCAO_PAVIMENTO_ROTULO[c.funcao] ?? c.funcao) : "Função não informada");

function quebrar(texto: string, max: number): string[] {
  const linhas: string[] = [];
  for (const palavra of texto.split(/\s+/)) {
    const ultima = linhas[linhas.length - 1];
    if (ultima !== undefined && ultima.length + 1 + palavra.length <= max) linhas[linhas.length - 1] = `${ultima} ${palavra}`;
    else linhas.push(palavra);
  }
  return linhas;
}

export function CorteJanela({ codigo, camadas, rascunho = false }: { codigo: string; camadas: readonly CamadaCorte[]; rascunho?: boolean }) {
  const idBase = useId();
  const { ref, largura } = useLarguraDesenho(560, 300);

  const validas = camadas
    .flatMap((c) => (c.de !== null && c.ate !== null && c.ate > c.de ? [{ ...c, de: cm(c.de), ate: cm(c.ate) }] : []))
    .sort((a, b) => a.de - b.de);
  if (validas.length === 0) return <p className="text-app-body text-lichen">Sem camada com profundidade. Preencha a aba Camadas para ver o corte.</p>;

  const caixa = validas.filter((c) => c.funcao !== SUBLEITO);
  const subleito = validas.filter((c) => c.funcao === SUBLEITO);
  const fundo = Math.max(...caixa.map((c) => c.ate), subleito[0]?.de ?? 0);
  const total = espessuraTotalCm(caixa.map((c) => ({ funcao: c.funcao, espessuraCm: c.ate - c.de })));

  const escala = Math.min(PX_POR_CM, ALTURA_MAX / Math.max(fundo, 1));
  const y = (v: number) => TOPO + v * escala;
  const larg = Math.max(110, Math.min(380, largura - ESQ - FOLGA - ROTULO_MIN));
  const xRotulo = ESQ + larg + FOLGA;
  const letras = Math.max(12, Math.floor((largura - xRotulo) / PX_POR_LETRA));
  const passo = escala >= 3 ? 10 : 50;
  const marcas = Array.from({ length: Math.floor(fundo / (passo / 2)) + 1 }, (_, i) => (i * passo) / 2).filter((v) => fundo - v >= FONTE / escala || v % passo !== 0);

  // Cada rótulo fica ao lado da camada; em camada fina ele desce, e a linha de chamada mostra de quem é.
  let livre = TOPO;
  const rotulos = [...caixa.map((c) => ({ c, centro: (y(c.de) + y(c.ate)) / 2, cota: true })), ...subleito.map((c) => ({ c, centro: y(fundo) + SUBLEITO_PX / 2, cota: false }))].map(
    ({ c, centro, cota }) => {
      const linhas = [
        ...quebrar(nomeMaterial(c), letras),
        ...(cota ? [cmTexto(c.ate - c.de)] : []),
        ...(c.estados ?? []).flatMap((e) => quebrar(e, letras)),
      ];
      const altura = (linhas.length + 1) * LINHA;
      const topo = Math.max(centro - altura / 2, livre);
      livre = topo + altura + 8;
      return { titulo: nomeFuncao(c), linhas, topo, centro };
    },
  );
  const descricao = [...caixa, ...subleito]
    .map((c) => [nomeFuncao(c), nomeMaterial(c), ...(c.funcao === SUBLEITO ? [] : [cmTexto(c.ate - c.de)]), ...(c.estados ?? [])].join(", "))
    .join("; ");
  const fimCaixa = y(fundo) + (subleito.length > 0 ? SUBLEITO_PX : 0);
  const altura = Math.max(fimCaixa, livre) + 44;
  const meio = ESQ + larg / 2;
  const yBase = fimCaixa;
  const usadas = [...new Set(validas.map(hachuraDe))];
  const traco = rascunho ? "5 4" : undefined;
  const semFuncao = caixa.some((c) => !c.funcao);
  const fora = camadas.length - validas.length;

  return (
    <div ref={ref} className="min-w-0 max-w-[640px]">
      <div className="overflow-x-auto">
        <svg
          role="img"
          aria-label={`Corte em caixa de ${codigo}. Espessura total: ${cmTexto(total)}.`}
          aria-describedby={`${idBase}-camadas`}
          width={largura}
          height={altura}
          viewBox={`0 0 ${largura} ${altura}`}
          fontSize={FONTE}
          className="block font-sans text-forest-ink"
          fill="currentColor"
        >
          <desc id={`${idBase}-camadas`}>{descricao}</desc>
          <defs>
            {usadas.map((h) => (
              <Hachura key={h} id={`${idBase}-${h}`} material={h} />
            ))}
          </defs>
          <text x={ESQ} y={TOPO - 10}>
            Superfície do pavimento (0 cm)
          </text>
          {marcas.map((v) => (
            <g key={v}>
              <line x1={ESQ - (v % passo === 0 ? 10 : 6)} x2={ESQ} y1={y(v)} y2={y(v)} stroke="currentColor" />
              {v % passo === 0 && (
                <text x={ESQ - 14} y={y(v) + 4} textAnchor="end" className="font-mono tnum">
                  {v}
                </text>
              )}
            </g>
          ))}
          <text x={ESQ - 14} y={y(fundo) + 4} textAnchor="end" fontWeight="700" className="font-mono tnum">
            {formatDecimalAte(fundo, 1)}
          </text>
          <line x1={ESQ - 10} x2={ESQ} y1={y(fundo)} y2={y(fundo)} stroke="currentColor" />
          {caixa.map((c, i) => (
            <rect
              key={i}
              data-camada
              x={ESQ}
              y={y(c.de)}
              width={larg}
              height={(c.ate - c.de) * escala}
              fill={`url(#${idBase}-${hachuraDe(c)})`}
              stroke="currentColor"
              strokeDasharray={traco}
            />
          ))}
          {subleito.length > 0 && (
            <path
              data-subleito
              d={`M${ESQ},${y(fundo)} H${ESQ + larg} V${yBase - 8} L${meio + 10},${yBase - 8} L${meio + 4},${yBase} L${meio - 4},${yBase - 16} L${meio - 10},${yBase - 8} H${ESQ} Z`}
              fill={`url(#${idBase}-${SUBLEITO})`}
              stroke="currentColor"
              strokeDasharray={traco}
            />
          )}
          {rotulos.map((r, i) => (
            <g key={i} data-rotulo>
              <polyline points={`${ESQ + larg},${r.centro} ${ESQ + larg + 8},${r.centro} ${xRotulo - 4},${r.topo + 8}`} fill="none" stroke="currentColor" strokeWidth="0.75" />
              {[r.titulo, ...r.linhas].map((l, j) => (
                <text key={j} x={xRotulo} y={r.topo + 12 + j * LINHA} fontWeight={j === 0 ? 700 : undefined}>
                  {l}
                </text>
              ))}
            </g>
          ))}
          <text x={ESQ} y={altura - 22} fontWeight="700">
            Espessura total: {cmTexto(total)}
          </text>
          <text x={ESQ} y={altura - 6}>
            Soma das camadas, sem o subleito.
          </text>
        </svg>
      </div>
      {semFuncao && <p className="mt-2 text-app-label text-status-warn-text">Há camada sem função: ela não entra na espessura total.</p>}
      {fora > 0 && (
        <p className="mt-2 text-app-label text-status-warn-text">
          {fora === 1 ? "1 camada está fora do desenho" : `${fora} camadas estão fora do desenho`}: faltam as profundidades.
        </p>
      )}
    </div>
  );
}
