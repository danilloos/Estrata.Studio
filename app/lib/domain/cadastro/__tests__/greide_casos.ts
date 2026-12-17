/**
 * Casos de referência do greide, compartilhados entre o teste de `greide.ts` e o teste de paridade com o SQL
 * (`lib/__tests__/cadastro_paridade_sql.test.ts`). A suíte de acesso (`db/tests/rls_isolation_test.sql`) compara o banco
 * com o MESMO texto de `linhaPiv`, `linhaCelula` e `textoPerfil`: o teste de paridade confere que cada texto está lá.
 *
 * Todo km aqui é km SNV; o trecho SNV vai junto (o km SNV recomeça a cada trecho). No banco de teste, o km da concessão
 * do marco é outro número (T1: concessão 1,0 a 1,8 = SNV 10,0 a 10,8; T2: concessão 2,0 e 2,4 = SNV 10,0 e 10,4).
 */
import type { CelulaGreide, CurvaVertical, MarcoComCotas, Piv, PontoPerfil } from "../greide";

export const fmt3 = (v: number | null): string => (v === null ? "NULO" : v.toFixed(3));

export interface CasoPiv {
  nome: string;
  piv: Piv;
  esperado: CurvaVertical | null;
}

export const CASOS_PIV: CasoPiv[] = [
  {
    nome: "convexa: rampa 2% cai para -3%, curva de 200 m",
    piv: { trecho: "T1", kmPiv: 15, cotaPiv: 100, rampaEntradaPct: 2, rampaSaidaPct: -3, compCurvaM: 200 },
    esperado: { kmPcv: 14.9, kmPtv: 15.1, tipo: "convexa", valorK: 40 },
  },
  {
    nome: "côncava: rampa -4% sobe para +1%, curva de 300 m",
    piv: { trecho: "T1", kmPiv: 20, cotaPiv: 50, rampaEntradaPct: -4, rampaSaidaPct: 1, compCurvaM: 300 },
    esperado: { kmPcv: 19.85, kmPtv: 20.15, tipo: "concava", valorK: 60 },
  },
  {
    nome: "sem curva (comprimento zero)",
    piv: { trecho: "T1", kmPiv: 30, cotaPiv: 70, rampaEntradaPct: 2, rampaSaidaPct: -3, compCurvaM: 0 },
    esperado: null,
  },
  {
    nome: "rampas iguais: não há curva a calcular",
    piv: { trecho: "T1", kmPiv: 5, cotaPiv: 10, rampaEntradaPct: 1, rampaSaidaPct: 1, compCurvaM: 100 },
    esperado: null,
  },
  {
    nome: "K com casas decimais (133,333)",
    piv: { trecho: "T1", kmPiv: 10.2, cotaPiv: 102, rampaEntradaPct: 1, rampaSaidaPct: -0.5, compCurvaM: 200 },
    esperado: { kmPcv: 10.1, kmPtv: 10.3, tipo: "convexa", valorK: 133.333 },
  },
];

/** Texto que o banco tem de produzir para o mesmo PIV: `km_pcv|km_ptv|tipo_curva|valor_k`. */
export const linhaPiv = (e: CurvaVertical | null): string =>
  e === null ? "NULO|NULO|NULO|NULO" : `${fmt3(e.kmPcv)}|${fmt3(e.kmPtv)}|${e.tipo}|${fmt3(e.valorK)}`;

/**
 * Marcos da concessão de teste. T1 tem 5 marcos (um com duas fontes de cota, outro sem cota); T2 recomeça o km SNV no
 * mesmo 10,0 e tem uma lacuna de 400 m; um marco sem km SNV (fora de qualquer trecho) tem cota mas não entra no perfil.
 */
export const MARCOS: MarcoComCotas[] = [
  {
    trechoSnv: "T1",
    kmSnv: 10.0,
    cotas: [
      { fonte: "mdt_anadem", cotaM: 99 },
      { fonte: "topografia_projeto", cotaM: 100 },
    ],
  },
  { trechoSnv: "T1", kmSnv: 10.2, cotas: [{ fonte: "mdt_anadem", cotaM: 102 }] },
  { trechoSnv: "T1", kmSnv: 10.4, cotas: [{ fonte: "mdt_anadem", cotaM: 101 }] },
  { trechoSnv: "T1", kmSnv: 10.6, cotas: [{ fonte: "mdt_anadem", cotaM: 101 }] },
  { trechoSnv: "T1", kmSnv: 10.8, cotas: [] },
  { trechoSnv: "T2", kmSnv: 10.0, cotas: [{ fonte: "mdt_anadem", cotaM: 200 }] },
  { trechoSnv: "T2", kmSnv: 10.4, cotas: [{ fonte: "mdt_anadem", cotaM: 204 }] },
  { trechoSnv: null, kmSnv: null, cotas: [{ fonte: "mdt_anadem", cotaM: 150 }] },
];

export const PERFIL_DE_MARCOS: PontoPerfil[] = [
  { trecho: "T1", km: 10.0, cotaM: 100 },
  { trecho: "T1", km: 10.2, cotaM: 102 },
  { trecho: "T1", km: 10.4, cotaM: 101 },
  { trecho: "T1", km: 10.6, cotaM: 101 },
  { trecho: "T2", km: 10.0, cotaM: 200 },
  { trecho: "T2", km: 10.4, cotaM: 204 },
];

/** Texto que o banco tem de produzir para o perfil carregado: `trecho:km=cota` separados por vírgula, na ordem. */
export const textoPerfil = (perfil: readonly PontoPerfil[]): string =>
  perfil.map((p) => `${p.trecho}:${fmt3(p.km)}=${fmt3(p.cotaM)}`).join(",");

export interface CasoCelula {
  nome: string;
  trecho: string;
  kmIni: number;
  kmFim: number;
  compRealM?: number;
  esperado: CelulaGreide;
}

/** A curva vertical da célula vem do PIV do km SNV 10,2 do T1 (curva de 10,1 a 10,3). */
export const CASOS_CELULA: CasoCelula[] = [
  {
    nome: "célula sobre a curva convexa",
    trecho: "T1",
    kmIni: 10.1,
    kmFim: 10.3,
    esperado: { cotaIni: 101, cotaFim: 101.5, rampaMediaPct: 0.25, rampaMaxPct: 1, curva: "convexa" },
  },
  {
    nome: "célula curta na primeira rampa, fora da curva",
    trecho: "T1",
    kmIni: 10.0,
    kmFim: 10.02,
    esperado: { cotaIni: 100, cotaFim: 100.2, rampaMediaPct: 1, rampaMaxPct: 1, curva: "nao" },
  },
  {
    nome: "máxima com sinal: vale o trecho de maior valor absoluto (-0,5%), e a curva que só encosta não conta",
    trecho: "T1",
    kmIni: 10.3,
    kmFim: 10.5,
    esperado: { cotaIni: 101.5, cotaFim: 101, rampaMediaPct: -0.25, rampaMaxPct: -0.5, curva: "nao" },
  },
  {
    nome: "célula que sai do perfil não tem rampa",
    trecho: "T1",
    kmIni: 10.5,
    kmFim: 10.7,
    esperado: { cotaIni: 101, cotaFim: null, rampaMediaPct: null, rampaMaxPct: null, curva: "nao" },
  },
  {
    nome: "comprimento real medido no eixo (205 m) em vez de 200 m",
    trecho: "T1",
    kmIni: 10.1,
    kmFim: 10.3,
    compRealM: 205,
    esperado: { cotaIni: 101, cotaFim: 101.5, rampaMediaPct: 0.244, rampaMaxPct: 1, curva: "convexa" },
  },
  {
    nome: "T2 recomeça o km SNV no mesmo 10,0 e não se mistura com o T1; 400 m entre dois pontos: sem cota interpolada nem rampa",
    trecho: "T2",
    kmIni: 10.1,
    kmFim: 10.3,
    esperado: { cotaIni: null, cotaFim: null, rampaMediaPct: null, rampaMaxPct: null, curva: "nao" },
  },
  {
    nome: "cota nos próprios pontos aparece, mas a lacuna de 400 m tira a rampa média e a máxima",
    trecho: "T2",
    kmIni: 10.0,
    kmFim: 10.4,
    esperado: { cotaIni: 200, cotaFim: 204, rampaMediaPct: null, rampaMaxPct: null, curva: "nao" },
  },
];

/** Texto que o banco tem de produzir para a mesma célula: `cota_ini|cota_fim|rampa_media|rampa_max|curva`. */
export const linhaCelula = (e: CelulaGreide): string =>
  `${fmt3(e.cotaIni)}|${fmt3(e.cotaFim)}|${fmt3(e.rampaMediaPct)}|${fmt3(e.rampaMaxPct)}|${e.curva}`;
