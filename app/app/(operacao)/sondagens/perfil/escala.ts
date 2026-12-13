/**
 * Geometria → pixels do perfil longitudinal (SPECS §Sondagens §6). Puro.
 * x = km (cresce para a direita), y = cota em m (cresce para cima; no modo
 * profundidade o motor já entrega y = −prof). O exagero vertical é exato:
 * px por metro vertical = EV × px por metro horizontal. Para manter o desenho
 * legível, a escala HORIZONTAL se ajusta (largura cresce num trecho longo e
 * raso, encolhe num par de furos próximos e fundos), nunca a razão.
 */

export interface Dominio {
  kmMin: number;
  kmMax: number;
  yMin: number;
  yMax: number;
}

export interface OpcoesEscala {
  exagero: number;
  /** Canto superior esquerdo da área de plotagem, em unidades do viewBox. */
  origem: { x: number; y: number };
  larguraAlvo?: number;
}

export interface Escala {
  x: (km: number) => number;
  y: (v: number) => number;
  /** Área de plotagem. */
  largura: number;
  altura: number;
  ticksKm: number[];
  ticksY: number[];
  passoY: number;
}

const LARGURA_ALVO = 1040;
const LARGURA_MIN = 360;
const LARGURA_MAX = 16000;
const ALTURA_MIN = 220;
const ALTURA_MAX = 640;
const PX_ENTRE_TICKS_KM = 110;
const PX_ENTRE_TICKS_Y = 40;
const JANELA_MIN_KM = 0.1; // um furo só: janela de 100 m
const FOLGA_KM = 0.04;
const FOLGA_KM_MIN = 0.01;

const limpo = (v: number) => Math.round(v * 1e9) / 1e9;

/** 1·2·5 × 10^k: o menor passo "redondo" que cabe `alvo` vezes no intervalo. */
export function passoBonito(intervalo: number, alvo: number): number {
  const bruto = intervalo / Math.max(1, alvo);
  const mag = 10 ** Math.floor(Math.log10(bruto));
  for (const m of [1, 2, 5, 10]) if (m * mag >= bruto - 1e-12) return limpo(m * mag);
  return limpo(10 * mag);
}

export function ticks(min: number, max: number, passo: number): number[] {
  const out: number[] = [];
  for (let i = Math.ceil(limpo(min / passo)); limpo(i * passo) <= max + 1e-9; i++) out.push(limpo(i * passo));
  return out;
}

/** Domínio com folga a partir dos furos (topo = cota da boca ou 0 no modo profundidade). */
export function dominioDoPerfil(furos: { km: number; topo: number; profFinal: number }[]): Dominio {
  const kms = furos.map((f) => f.km);
  let kmMin = Math.min(...kms);
  let kmMax = Math.max(...kms);
  if (kmMax - kmMin < JANELA_MIN_KM) {
    const meio = (kmMin + kmMax) / 2;
    kmMin = meio - JANELA_MIN_KM / 2;
    kmMax = meio + JANELA_MIN_KM / 2;
  }
  const folgaKm = Math.max((kmMax - kmMin) * FOLGA_KM, FOLGA_KM_MIN);
  const yMax = Math.max(...furos.map((f) => f.topo));
  const yMin = Math.min(...furos.map((f) => f.topo - Math.max(f.profFinal, 0.5)));
  const folgaY = Math.max((yMax - yMin) * 0.06, 0.5);
  return { kmMin: Math.max(0, kmMin - folgaKm), kmMax: kmMax + folgaKm, yMin: yMin - folgaY, yMax: yMax + folgaY };
}

export function criarEscala(dom: Dominio, { exagero, origem, larguraAlvo = LARGURA_ALVO }: OpcoesEscala): Escala {
  const vaoM = (dom.kmMax - dom.kmMin) * 1000;
  const alturaM = dom.yMax - dom.yMin;
  let h = larguraAlvo / vaoM; // px por metro horizontal
  if (alturaM * h * exagero < ALTURA_MIN) h = Math.min(ALTURA_MIN / (alturaM * exagero), LARGURA_MAX / vaoM);
  else if (alturaM * h * exagero > ALTURA_MAX) h = Math.max(ALTURA_MAX / (alturaM * exagero), LARGURA_MIN / vaoM);
  const v = h * exagero;
  const largura = vaoM * h;
  const altura = alturaM * v;

  const passoKm = Math.max(0.01, passoBonito(dom.kmMax - dom.kmMin, largura / PX_ENTRE_TICKS_KM));
  const passoY = passoBonito(alturaM, altura / PX_ENTRE_TICKS_Y);
  return {
    x: (km) => origem.x + (km - dom.kmMin) * 1000 * h,
    y: (val) => origem.y + (dom.yMax - val) * v,
    largura,
    altura,
    ticksKm: ticks(dom.kmMin, dom.kmMax, passoKm),
    ticksY: ticks(dom.yMin, dom.yMax, passoY),
    passoY,
  };
}

const fmts = new Map<number, Intl.NumberFormat>();
/** Rótulo do eixo vertical: cota (m) ou, no modo profundidade, a profundidade positiva. */
export function rotuloCota(v: number, modo: "cota" | "profundidade", passo: number): string {
  const casas = passo >= 1 ? 0 : passo >= 0.1 ? 1 : 2;
  let f = fmts.get(casas);
  if (!f) {
    f = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
    fmts.set(casas, f);
  }
  const valor = modo === "profundidade" ? -v : v;
  return f.format(valor === 0 ? 0 : valor); // sem "-0"
}

const fmt2 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Profundidade/cota com 2 casas pt-BR; 0 é dado (o formatDecimal do projeto troca 0 por "—"). */
export const metros = (v: number) => fmt2.format(v);
