/**
 * Greide do eixo (cálculo puro): curva vertical parabólica, valor K, cota no km, rampa média e máxima por célula.
 *
 * Medida: todo km aqui é o km SNV (cadastro federal), que recomeça a cada trecho SNV; por isso o ponto do perfil e o PIV
 * levam o código do trecho junto, e cada conta olha só os pontos do trecho pedido. A conversão entre o km da
 * concessão e o km SNV é de `km.ts` / `cadastro_km_snv` (0203), não daqui. Rampa em %, com sinal no sentido crescente
 * do km: positiva sobe, negativa desce. Cota e distâncias em metros, km em quilômetros. Dois pontos do perfil a mais
 * de 200 m um do outro não são ligados: sem cota interpolada nem rampa média ou máxima. Não importa banco, ações nem
 * componentes: os dados chegam por parâmetro.
 *
 * Fonte da regra: o banco. Os derivados do PIV saem do gatilho `fn_eixo_greide_piv_derivar` e a célula, da função
 * `cadastro_greide_celula` (migration 0205). Este arquivo é o espelho para a tela e para o teste; os mesmos casos
 * rodam nos dois lados (`lib/__tests__/cadastro_paridade_sql.test.ts`).
 *
 * Desde a 0206 a rampa do PIV não é dado de entrada: o banco a calcula da cota e do km dos pontos vizinhos
 * (`fn_greide_recalcular`) e a escrita só passa por `cadastro_greide_gravar`. `rampasDosPontos` e `pivsDosPontos` espelham
 * essa conta; a tela e o app nunca enviam rampa.
 */

export type TipoCurvaVertical = "concava" | "convexa";

/** Fonte de cota que vale mais, quando um marco tem mais de uma (a mesma preferência de `malha_cota_no_km`). */
const FONTE_TOPOGRAFIA_PROJETO = "topografia_projeto";

/** Distância máxima, em km, entre dois pontos vizinhos do perfil para ligá-los (a mesma regra das cotas da malha). */
export const DIST_MAX_PERFIL_KM = 0.2;

/** Ponto de inflexão vertical: onde duas rampas se encontram, com curva parabólica opcional. */
export interface Piv {
  /** Trecho SNV do `kmPiv`. */
  trecho: string;
  /** Km SNV. */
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
  trecho: string;
  /** Km SNV. */
  km: number;
  cotaM: number;
}

/** Marco da malha com o trecho e o km SNV dele (nulos se o marco não os tem) e as cotas que ele tem (uma por fonte). */
export interface MarcoComCotas {
  trechoSnv: string | null;
  kmSnv: number | null;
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

export interface PontoDoGreide {
  km: number;
  cota: number;
  /** Comprimento da curva vertical em metros; ausente vale zero. */
  compCurvaM?: number;
}

export interface RampasDoPonto {
  rampaEntradaPct: number | null;
  rampaSaidaPct: number | null;
}

/**
 * Rampas de cada ponto de um trecho e cenário, na ordem do km, como o banco as calcula: entrada com o vizinho de trás,
 * saída com o da frente, `(cota − cota do vizinho) / distância em m × 100`, 4 casas. Primeiro ponto sem entrada, último
 * sem saída; dois pontos no mesmo km não geram rampa entre si.
 */
export function rampasDosPontos(pontos: readonly Pick<PontoDoGreide, "km" | "cota">[]): RampasDoPonto[] {
  const p = naOrdem(pontos, (x) => x.km);
  const rampa = (de: { km: number; cota: number }, para: { km: number; cota: number }): number | null =>
    para.km > de.km ? arredondar(((para.cota - de.cota) / ((para.km - de.km) * 1000)) * 100, 4) : null;
  return p.map((x, i) => ({
    rampaEntradaPct: i > 0 ? rampa(p[i - 1], x) : null,
    rampaSaidaPct: i + 1 < p.length ? rampa(x, p[i + 1]) : null,
  }));
}

/** Os pontos de um trecho como PIVs, com as rampas calculadas dos vizinhos. */
export function pivsDosPontos(trecho: string, pontos: readonly PontoDoGreide[]): Piv[] {
  const p = naOrdem(pontos, (x) => x.km);
  const r = rampasDosPontos(p);
  return p.map((x, i) => ({
    trecho,
    kmPiv: x.km,
    cotaPiv: x.cota,
    rampaEntradaPct: r[i].rampaEntradaPct,
    rampaSaidaPct: r[i].rampaSaidaPct,
    compCurvaM: x.compCurvaM ?? 0,
  }));
}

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
export function cotaNoGreide(pivs: readonly Piv[], trecho: string, km: number): number | null {
  const lista = naOrdem(
    pivs.filter((p) => p.trecho === trecho),
    (p) => p.kmPiv
  );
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
 * projeto quando existe, senão a única que houver. Marco sem cota, ou sem trecho e km SNV, fica fora. Por trecho
 * e, dentro dele, na ordem do km SNV.
 */
export function perfilDeMarcos(marcos: readonly MarcoComCotas[]): PontoPerfil[] {
  const pontos: PontoPerfil[] = [];
  for (const m of marcos) {
    if (m.trechoSnv === null || m.kmSnv === null) continue;
    const escolhida = m.cotas.find((c) => c.fonte === FONTE_TOPOGRAFIA_PROJETO) ?? m.cotas[0];
    if (escolhida) pontos.push({ trecho: m.trechoSnv, km: m.kmSnv, cotaM: escolhida.cotaM });
  }
  return pontos.sort((a, b) => (a.trecho === b.trecho ? a.km - b.km : a.trecho < b.trecho ? -1 : 1));
}

/** Os dois pontos do trecho que cercam o km (iguais se o km cai num ponto); nulo se o km sai do alcance. */
function vizinhos(perfil: readonly PontoPerfil[], trecho: string, km: number): [PontoPerfil, PontoPerfil] | null {
  const lista = naOrdem(
    perfil.filter((p) => p.trecho === trecho),
    (p) => p.km
  );
  const exato = lista.find((p) => p.km === km);
  if (exato) return [exato, exato];
  for (let i = 0; i + 1 < lista.length; i++) {
    if (lista[i].km < km && km < lista[i + 1].km) return [lista[i], lista[i + 1]];
  }
  return null;
}

/** Os dois pontos estão ligados se ficam a no máximo 200 m um do outro (medido em metros inteiros, sem erro de ponto flutuante). */
const ligados = (a: PontoPerfil, b: PontoPerfil): boolean => mm(b.km - a.km) <= DIST_MAX_PERFIL_KM;

/**
 * Cota no km SNV do trecho por interpolação linear entre dois pontos vizinhos do perfil. Nulo fora do alcance e
 * quando os vizinhos estão a mais de 200 m um do outro; num ponto do perfil a cota é a dele.
 */
export function cotaNoPerfil(perfil: readonly PontoPerfil[], trecho: string, km: number): number | null {
  const v = vizinhos(perfil, trecho, km);
  if (!v) return null;
  const [a, b] = v;
  if (a === b) return mm(a.cotaM);
  if (!ligados(a, b)) return null;
  return mm(a.cotaM + ((b.cotaM - a.cotaM) * (km - a.km)) / (b.km - a.km));
}

/**
 * Derivados de uma célula do eixo: cota inicial e final, rampa média `(cota_fim − cota_ini) / comp_real_m × 100`,
 * rampa máxima e curva vertical, no trecho SNV e entre os km SNV pedidos. `compRealM` é o comprimento medido no eixo;
 * sem ele vale a diferença dos km. A célula que sai do alcance do perfil fica sem rampa (as cotas que existirem
 * aparecem). A célula que toca dois pontos do perfil a mais de 200 m um do outro também fica sem rampa média e sem
 * rampa máxima.
 */
export function greideDaCelula(
  perfil: readonly PontoPerfil[],
  pivs: readonly Piv[],
  trecho: string,
  kmIni: number,
  kmFim: number,
  compRealM?: number
): CelulaGreide {
  const cotaIni = cotaNoPerfil(perfil, trecho, kmIni);
  const cotaFim = cotaNoPerfil(perfil, trecho, kmFim);
  const comp = compRealM ?? (kmFim - kmIni) * 1000;

  const lista = naOrdem(
    perfil.filter((p) => p.trecho === trecho),
    (p) => p.km
  );
  const tocados: [PontoPerfil, PontoPerfil][] = [];
  for (let i = 0; i + 1 < lista.length; i++) {
    if (lista[i].km < kmFim && lista[i + 1].km > kmIni) tocados.push([lista[i], lista[i + 1]]);
  }
  const comLacuna = tocados.some(([a, b]) => !ligados(a, b));

  let rampaMediaPct: number | null = null;
  let rampaMaxPct: number | null = null;
  if (cotaIni !== null && cotaFim !== null && !comLacuna) {
    if (comp > 0) rampaMediaPct = mm(((cotaFim - cotaIni) / comp) * 100);
    for (const [a, b] of tocados) {
      const r = mm(((b.cotaM - a.cotaM) / ((b.km - a.km) * 1000)) * 100);
      if (rampaMaxPct === null || Math.abs(r) > Math.abs(rampaMaxPct)) rampaMaxPct = r;
    }
  }

  let curva: CurvaDaCelula = "nao";
  let maiorSobreposicao = 0;
  for (const p of naOrdem(
    pivs.filter((x) => x.trecho === trecho),
    (x) => x.kmPiv
  )) {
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
