/**
 * Greide do eixo (cálculo puro): curva vertical parabólica, valor K, cota no km, rampa média e máxima por célula.
 *
 * Medida: todo km aqui é o km da concessão do eixo (crescente e único ao longo do eixo; o km SNV recomeça entre
 * trechos). Rampa em %, com sinal no sentido crescente do km: positiva sobe, negativa desce. Cota e distâncias em
 * metros, km em quilômetros. Não importa banco, ações nem componentes: os dados chegam por parâmetro.
 *
 * Fonte da regra: o banco. Os derivados do PIV saem do gatilho `fn_eixo_greide_piv_derivar` e a célula, da função
 * `cadastro_greide_celula` (migration 0205). Este arquivo é o espelho para a tela e para o teste; os mesmos casos
 * rodam nos dois lados (`lib/__tests__/cadastro_paridade_sql.test.ts`).
 */

export type TipoCurvaVertical = "concava" | "convexa";

/** Fonte de cota que vale mais, quando um marco tem mais de uma (a mesma preferência de `malha_cota_no_km`). */
const FONTE_TOPOGRAFIA_PROJETO = "topografia_projeto";

/** Ponto de inflexão vertical: onde duas rampas se encontram, com curva parabólica opcional. */
export interface Piv {
  kmPiv: number;
  cotaPiv: number;
  /** Nulo no primeiro PIV (não há rampa antes dele). */
  rampaEntradaPct: number | null;
  /** Nulo no último PIV. */
  rampaSaidaPct: number | null;
  /** Comprimento da curva vertical em metros; zero se não houver. */
  compCurvaM: number;
}

export interface CurvaVertical {
  kmPcv: number;
  kmPtv: number;
  tipo: TipoCurvaVertical;
  /** Comprimento da curva / diferença de rampas (m por 1%), sempre positivo. */
  valorK: number;
}

export interface PontoPerfil {
  km: number;
  cotaM: number;
}

/** Marco da malha com as cotas que ele tem (uma por fonte). */
export interface MarcoComCotas {
  km: number;
  cotas: { fonte: string; cotaM: number }[];
}

export type CurvaDaCelula = "nao" | TipoCurvaVertical;

export interface CelulaGreide {
  cotaIni: number | null;
  cotaFim: number | null;
  rampaMediaPct: number | null;
  /** Rampa de maior valor absoluto entre os trechos do perfil que a célula toca, com o sinal dela. */
  rampaMaxPct: number | null;
  curva: CurvaDaCelula;
}

/** Arredonda como o `round` do banco: meio ponto vai para longe do zero. */
export function arredondar(v: number, casas: number): number {
  const f = 10 ** casas;
  return (Math.sign(v) * Math.round(Math.abs(v) * f)) / f;
}

const mm = (v: number): number => arredondar(v, 3);

const naOrdem = <T>(lista: readonly T[], chave: (t: T) => number): T[] => [...lista].sort((a, b) => chave(a) - chave(b));

/** Diferença algébrica entre as rampas: saída menos entrada, em pontos percentuais. */
function diferencaRampas(entrada: number | null, saida: number | null): number | null {
  return entrada === null || saida === null ? null : saida - entrada;
}

/** K = comprimento / |diferença de rampas|. Nulo sem curva, sem rampa nos dois lados ou com rampas iguais. */
export function valorK(compCurvaM: number, rampaEntradaPct: number | null, rampaSaidaPct: number | null): number | null {
  const a = diferencaRampas(rampaEntradaPct, rampaSaidaPct);
  if (a === null || a === 0 || !(compCurvaM > 0)) return null;
  return mm(compCurvaM / Math.abs(a));
}

/** Pontos da curva vertical de um PIV; nulo se o PIV não tem curva (ou as rampas são iguais). */
export function curvaDoPiv(piv: Piv): CurvaVertical | null {
  const k = valorK(piv.compCurvaM, piv.rampaEntradaPct, piv.rampaSaidaPct);
  const a = diferencaRampas(piv.rampaEntradaPct, piv.rampaSaidaPct);
  if (k === null || a === null) return null;
  return {
    kmPcv: mm(piv.kmPiv - piv.compCurvaM / 2000),
    kmPtv: mm(piv.kmPiv + piv.compCurvaM / 2000),
    tipo: a < 0 ? "convexa" : "concava",
    valorK: k,
  };
}

/** Cota do greide de projeto no km: tangente reta entre curvas e parábola dentro delas. Nulo fora do primeiro e do último PIV. */
export function cotaNoGreide(pivs: readonly Piv[], km: number): number | null {
  const lista = naOrdem(pivs, (p) => p.kmPiv);
  if (lista.length === 0 || km < lista[0].kmPiv || km > lista[lista.length - 1].kmPiv) return null;

  for (const p of lista) {
    const c = curvaDoPiv(p);
    if (!c || km < c.kmPcv || km > c.kmPtv) continue;
    const ent = (p.rampaEntradaPct as number) / 100;
    const sai = (p.rampaSaidaPct as number) / 100;
    const cotaPcv = p.cotaPiv - (ent * p.compCurvaM) / 2;
    const x = (km - c.kmPcv) * 1000;
    return mm(cotaPcv + ent * x + ((sai - ent) / (2 * p.compCurvaM)) * x * x);
  }

  let anterior: Piv | null = null;
  for (const p of lista) if (p.kmPiv <= km) anterior = p;
  if (anterior && anterior.kmPiv === km) return mm(anterior.cotaPiv);
  if (!anterior || anterior.rampaSaidaPct === null) return null;
  return mm(anterior.cotaPiv + (anterior.rampaSaidaPct / 100) * (km - anterior.kmPiv) * 1000);
}

/**
 * Perfil levantado a partir das cotas dos marcos da malha (primeira fonte): uma cota por marco, a da topografia de
 * projeto quando existe, senão a única que houver. Marco sem cota fica fora. Na ordem do km.
 */
export function perfilDeMarcos(marcos: readonly MarcoComCotas[]): PontoPerfil[] {
  const pontos: PontoPerfil[] = [];
  for (const m of naOrdem(marcos, (x) => x.km)) {
    const escolhida = m.cotas.find((c) => c.fonte === FONTE_TOPOGRAFIA_PROJETO) ?? m.cotas[0];
    if (escolhida) pontos.push({ km: m.km, cotaM: escolhida.cotaM });
  }
  return pontos;
}

/** Cota no km por interpolação linear entre dois pontos vizinhos do perfil; nulo fora do alcance. */
export function cotaNoPerfil(perfil: readonly PontoPerfil[], km: number): number | null {
  const lista = naOrdem(perfil, (p) => p.km);
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (a.km === km) return mm(a.cotaM);
    const b = lista[i + 1];
    if (!b || km < a.km || km > b.km) continue;
    if (b.km === km) return mm(b.cotaM);
    return mm(a.cotaM + ((b.cotaM - a.cotaM) * (km - a.km)) / (b.km - a.km));
  }
  return null;
}

/**
 * Derivados de uma célula do eixo: cota inicial e final, rampa média `(cota_fim − cota_ini) / comp_real_m × 100`,
 * rampa máxima e curva vertical. `compRealM` é o comprimento medido no eixo; sem ele vale a diferença dos km.
 * A célula que sai do alcance do perfil fica sem rampa (as cotas que existirem aparecem).
 */
export function greideDaCelula(
  perfil: readonly PontoPerfil[],
  pivs: readonly Piv[],
  kmIni: number,
  kmFim: number,
  compRealM?: number
): CelulaGreide {
  const cotaIni = cotaNoPerfil(perfil, kmIni);
  const cotaFim = cotaNoPerfil(perfil, kmFim);
  const comp = compRealM ?? (kmFim - kmIni) * 1000;

  let rampaMediaPct: number | null = null;
  let rampaMaxPct: number | null = null;
  if (cotaIni !== null && cotaFim !== null) {
    if (comp > 0) rampaMediaPct = mm(((cotaFim - cotaIni) / comp) * 100);
    const lista = naOrdem(perfil, (p) => p.km);
    for (let i = 0; i + 1 < lista.length; i++) {
      const a = lista[i];
      const b = lista[i + 1];
      if (!(a.km < kmFim && b.km > kmIni) || b.km === a.km) continue;
      const r = mm(((b.cotaM - a.cotaM) / ((b.km - a.km) * 1000)) * 100);
      if (rampaMaxPct === null || Math.abs(r) > Math.abs(rampaMaxPct)) rampaMaxPct = r;
    }
  }

  let curva: CurvaDaCelula = "nao";
  let maiorSobreposicao = 0;
  for (const p of naOrdem(pivs, (x) => x.kmPiv)) {
    const c = curvaDoPiv(p);
    if (!c || !(c.kmPcv < kmFim && c.kmPtv > kmIni)) continue;
    const sobre = Math.min(c.kmPtv, kmFim) - Math.max(c.kmPcv, kmIni);
    if (sobre > maiorSobreposicao) {
      maiorSobreposicao = sobre;
      curva = c.tipo;
    }
  }

  return { cotaIni, cotaFim, rampaMediaPct, rampaMaxPct, curva };
}
