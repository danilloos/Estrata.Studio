/**
 * Conversão entre o km da concessão e o km SNV (cálculo puro).
 *
 * Os dois endereços de um lugar da rodovia convertem-se por interpolação linear entre dois marcos
 * vizinhos do mesmo trecho SNV. O km SNV recomeça entre trechos, então o trecho SNV faz parte do
 * endereço. Fora do alcance dos marcos, ou entre marcos de trechos diferentes, não há valor.
 * O passo do SNV pode diferir do passo da concessão (pontas de trecho, janelas curtas): não há
 * corte nem correção; o comprimento real da célula é medido no eixo, não aqui.
 *
 * A lista de marcos chega por parâmetro (uma rodovia por vez), na ordem que vier.
 * A SQL `cadastro_km_snv` e `cadastro_km_conc` (migration 0203) segue as mesmas regras.
 */

export interface MarcoSnv {
  /** Km da concessão do marco. */
  kmConc: number;
  /** Km SNV do marco; nulo = marco sem km SNV. */
  kmSnv: number | null;
  /** Código do trecho SNV; nulo = marco sem trecho SNV. */
  trechoSnv: string | null;
}

export interface EnderecoSnv {
  trechoSnv: string;
  kmSnv: number;
}

/** Km em milímetros, como as colunas `numeric(10,3)`. */
const mm = (v: number): number => Math.round(v * 1000) / 1000;

const porKm = (marcos: readonly MarcoSnv[]): MarcoSnv[] => [...marcos].sort((a, b) => a.kmConc - b.kmConc);

function completo(m: MarcoSnv): m is MarcoSnv & { kmSnv: number; trechoSnv: string } {
  return m.kmSnv !== null && Number.isFinite(m.kmSnv) && m.trechoSnv !== null && m.trechoSnv.trim() !== "";
}

/** Km SNV e trecho SNV de um km da concessão; nulo fora do alcance. */
export function kmSnvDeKmConc(marcos: readonly MarcoSnv[], kmConc: number): EnderecoSnv | null {
  const lista = porKm(marcos);
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (a.kmConc === kmConc) {
      return completo(a) ? { trechoSnv: a.trechoSnv, kmSnv: mm(a.kmSnv) } : null;
    }
    const b = lista[i + 1];
    if (!b || kmConc < a.kmConc || kmConc > b.kmConc) continue;
    if (b.kmConc === kmConc) continue;
    if (!completo(a) || !completo(b) || a.trechoSnv !== b.trechoSnv) return null;
    const t = (kmConc - a.kmConc) / (b.kmConc - a.kmConc);
    return { trechoSnv: a.trechoSnv, kmSnv: mm(a.kmSnv + t * (b.kmSnv - a.kmSnv)) };
  }
  return null;
}

/**
 * Km da concessão de um km SNV dentro de um trecho SNV; nulo fora do alcance.
 * Com o km SNV repetido (ponta de trecho), vale o primeiro marco na ordem da concessão.
 */
export function kmConcDeKmSnv(marcos: readonly MarcoSnv[], trechoSnv: string, kmSnv: number): number | null {
  const lista = porKm(marcos);
  const candidatos: number[] = [];
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (completo(a) && a.trechoSnv === trechoSnv && a.kmSnv === kmSnv) candidatos.push(a.kmConc);
    const b = lista[i + 1];
    if (!b || !completo(a) || !completo(b)) continue;
    if (a.trechoSnv !== trechoSnv || b.trechoSnv !== trechoSnv || a.kmSnv === b.kmSnv) continue;
    const t = (kmSnv - a.kmSnv) / (b.kmSnv - a.kmSnv);
    if (t >= 0 && t <= 1) candidatos.push(a.kmConc + t * (b.kmConc - a.kmConc));
  }
  return candidatos.length === 0 ? null : mm(Math.min(...candidatos));
}
