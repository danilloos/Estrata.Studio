/**
 * Medidas e regras do gráfico "Distribuição granulométrica" da FE09, iguais na tela
 * (`components/fichas/GradeGraficoGranulometria`) e no laudo (`lib/export/pdf/GraficoGranulometriaPdf`).
 */
import { FE09_PENEIRAS, type PontoGranulometria } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";

/** Percentual com 1 casa, como no cálculo. */
export const fmtPct = (n: number | null) => (n === null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
/** Abertura com até 3 casas: com 1 casa, 0,075 mm aparecia como 0,1. */
export const fmtMm = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/** Mesma regra do status da ficha: só avalia com mínimo e máximo; o limite está incluído. */
export function limiteFurado(p: PontoGranulometria): string | null {
  if (p.min === null || p.max === null) return null;
  if (p.passante < p.min) return `mín. ${fmtPct(p.min)} %`;
  if (p.passante > p.max) return `máx. ${fmtPct(p.max)} %`;
  return null;
}

export const textoForaDaFaixa = (p: PontoGranulometria) => `Peneira ${p.rotulo}: ${fmtPct(p.passante)} %, ${limiteFurado(p)}`;

// Área de desenho, em unidades do viewBox (640 × 350): cabe inteiro na coluna da ficha em tela de 1366 px.
export const ESQ = 52;
export const DIR = 612;
export const TOPO = 44;
export const BASE = 304;
const MM_MAX = FE09_PENEIRAS[0].mm;
const MM_MIN = FE09_PENEIRAS[FE09_PENEIRAS.length - 1].mm;
export const MM_NO_EIXO = [76.2, 19.1, 9.5, 4.8, 2.4, 1.2, 0.6, 0.3, 0.15, 0.075];
export const PCT_NO_EIXO = [0, 20, 40, 60, 80, 100];

export const x = (mm: number) => Number((ESQ + ((DIR - ESQ) * Math.log(MM_MAX / mm)) / Math.log(MM_MAX / MM_MIN)).toFixed(1));
export const y = (pct: number) => Number((BASE - ((BASE - TOPO) * pct) / 100).toFixed(1));

const linha = (pts: readonly (readonly [number, number])[]) => pts.map(([mm, pct]) => `${x(mm)},${y(pct)}`).join(" ");
export const linhaDaAmostra = (pontos: readonly PontoGranulometria[]) => linha(pontos.map((p) => [p.mm, p.passante] as const));

/** Contorno da faixa de trabalho; `null` com menos de duas peneiras de mínimo e máximo. */
export function contornoDaFaixa(pontos: readonly PontoGranulometria[]): string | null {
  const comFaixa = pontos.filter((p) => p.min !== null && p.max !== null);
  if (comFaixa.length < 2) return null;
  return linha([
    ...comFaixa.map((p) => [p.mm, p.max as number] as const),
    ...[...comFaixa].reverse().map((p) => [p.mm, p.min as number] as const),
  ]);
}
