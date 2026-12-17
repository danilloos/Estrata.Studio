/**
 * Casos de referência do greide, compartilhados entre o teste de `greide.ts` e o teste de paridade com o SQL
 * (`lib/__tests__/cadastro_paridade_sql.test.ts`). A suíte de acesso (`db/tests/rls_isolation_test.sql`) compara o banco
 * com o MESMO texto de `linhaPiv` e `linhaCelula`: o teste de paridade confere que cada texto está lá.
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
    piv: { kmPiv: 10, cotaPiv: 100, rampaEntradaPct: 2, rampaSaidaPct: -3, compCurvaM: 200 },
    esperado: { kmPcv: 9.9, kmPtv: 10.1, tipo: "convexa", valorK: 40 },
  },
  {
    nome: "côncava: rampa -4% sobe para +1%, curva de 300 m",
    piv: { kmPiv: 20, cotaPiv: 50, rampaEntradaPct: -4, rampaSaidaPct: 1, compCurvaM: 300 },
    esperado: { kmPcv: 19.85, kmPtv: 20.15, tipo: "concava", valorK: 60 },
  },
  {
    nome: "sem curva (comprimento zero)",
    piv: { kmPiv: 30, cotaPiv: 70, rampaEntradaPct: 2, rampaSaidaPct: -3, compCurvaM: 0 },
    esperado: null,
  },
  {
    nome: "rampas iguais: não há curva a calcular",
    piv: { kmPiv: 5, cotaPiv: 10, rampaEntradaPct: 1, rampaSaidaPct: 1, compCurvaM: 100 },
    esperado: null,
  },
  {
    nome: "K com casas decimais (133,333)",
    piv: { kmPiv: 1.2, cotaPiv: 102, rampaEntradaPct: 1, rampaSaidaPct: -0.5, compCurvaM: 200 },
    esperado: { kmPcv: 1.1, kmPtv: 1.3, tipo: "convexa", valorK: 133.333 },
  },
];

/** Texto que o banco tem de produzir para o mesmo PIV: `km_pcv|km_ptv|tipo_curva|valor_k`. */
export const linhaPiv = (e: CurvaVertical | null): string =>
  e === null ? "NULO|NULO|NULO|NULO" : `${fmt3(e.kmPcv)}|${fmt3(e.kmPtv)}|${e.tipo}|${fmt3(e.valorK)}`;

/** Marcos da concessão de teste: dois deles com mais de uma fonte de cota (vale a topografia de projeto). */
export const MARCOS: MarcoComCotas[] = [
  {
    km: 1.0,
    cotas: [
      { fonte: "mdt_anadem", cotaM: 99 },
      { fonte: "topografia_projeto", cotaM: 100 },
    ],
  },
  { km: 1.2, cotas: [{ fonte: "mdt_anadem", cotaM: 102 }] },
  { km: 1.4, cotas: [{ fonte: "mdt_anadem", cotaM: 101 }] },
  { km: 1.6, cotas: [{ fonte: "mdt_anadem", cotaM: 101 }] },
  { km: 1.8, cotas: [] },
];

export const PERFIL_DE_MARCOS: PontoPerfil[] = [
  { km: 1.0, cotaM: 100 },
  { km: 1.2, cotaM: 102 },
  { km: 1.4, cotaM: 101 },
  { km: 1.6, cotaM: 101 },
];

export interface CasoCelula {
  nome: string;
  kmIni: number;
  kmFim: number;
  compRealM?: number;
  esperado: CelulaGreide;
}

/** A curva vertical da célula vem do PIV do km 1,200 (curva de 1,100 a 1,300). */
export const CASOS_CELULA: CasoCelula[] = [
  {
    nome: "célula sobre a curva convexa",
    kmIni: 1.1,
    kmFim: 1.3,
    esperado: { cotaIni: 101, cotaFim: 101.5, rampaMediaPct: 0.25, rampaMaxPct: 1, curva: "convexa" },
  },
  {
    nome: "célula curta na primeira rampa, fora da curva",
    kmIni: 1.0,
    kmFim: 1.02,
    esperado: { cotaIni: 100, cotaFim: 100.2, rampaMediaPct: 1, rampaMaxPct: 1, curva: "nao" },
  },
  {
    nome: "máxima com sinal: vale o trecho de maior valor absoluto (-0,5%), e a curva que só encosta não conta",
    kmIni: 1.3,
    kmFim: 1.5,
    esperado: { cotaIni: 101.5, cotaFim: 101, rampaMediaPct: -0.25, rampaMaxPct: -0.5, curva: "nao" },
  },
  {
    nome: "célula que sai do perfil não tem rampa",
    kmIni: 1.5,
    kmFim: 1.7,
    esperado: { cotaIni: 101, cotaFim: null, rampaMediaPct: null, rampaMaxPct: null, curva: "nao" },
  },
  {
    nome: "comprimento real medido no eixo (205 m) em vez de 200 m",
    kmIni: 1.1,
    kmFim: 1.3,
    compRealM: 205,
    esperado: { cotaIni: 101, cotaFim: 101.5, rampaMediaPct: 0.244, rampaMaxPct: 1, curva: "convexa" },
  },
];

/** Texto que o banco tem de produzir para a mesma célula: `cota_ini|cota_fim|rampa_media|rampa_max|curva`. */
export const linhaCelula = (e: CelulaGreide): string =>
  `${fmt3(e.cotaIni)}|${fmt3(e.cotaFim)}|${fmt3(e.rampaMediaPct)}|${fmt3(e.rampaMaxPct)}|${e.curva}`;
