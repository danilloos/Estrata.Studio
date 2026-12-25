/**
 * Perfil da rodovia por intervalo de km (cálculo puro).
 *
 * A tela filtra por "Do marco km" e "Até o marco km" (km da concessão, o mesmo dos marcos). O banco guarda terreno, projeto e
 * obras em km SNV por trecho SNV; aqui cada ponto é convertido para o km do marco (interpolação linear entre dois marcos
 * vizinhos do mesmo trecho, a regra de `km.ts`) e cortado no intervalo. O terreno primitivo (topografia) é a base; o projeto
 * é o cenário PLANEJADO do greide. Também: validação do intervalo, corte e aterro entre as duas linhas, rótulo do eixo de cota.
 */

import { DIST_MAX_PERFIL_KM } from "./greide";
import { passosDoEixo } from "./perfil_desenho";
import type { MarcoSnv } from "./km";
import type { ObraDeArte } from "./perfil_obras";
import { formatDecimal } from "../format";

export interface PontoXY {
  km: number;
  cota: number;
  /** Só no terreno: a linha não liga este ponto ao anterior (há um trecho sem medida entre os dois). */
  quebraAntes?: boolean;
}

/** De onde vem o terreno quando é o medido da superfície carregada: nome, data do levantamento (nula = sem data) e se há trecho sem medida. */
export interface TerrenoSuperficie {
  nome: string;
  dtLevantamento: string | null;
  temLacuna: boolean;
}

// ---------------------------------------------------------------------------
// Filtro: leitura e validação do intervalo
// ---------------------------------------------------------------------------

/** Km digitado em pt-BR ("20,5") ou com ponto decimal ("20.5"); vazio ou texto que não é número = `null`. */
export function lerKm(texto: string | undefined | null): number | null {
  const t = (texto ?? "").trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(t)) return null;
  const v = Number(t.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

export interface LimitesKm {
  min: number;
  max: number;
}

/** Maior intervalo (km) que uma consulta carrega, e a largura do intervalo de abertura (sem filtro no URL). */
export const LIMITE_KM_CONSULTA = 30;
export const KM_PADRAO = 10;

export type ResultadoIntervalo = { ok: true; de: number; ate: number; padrao: boolean } | { ok: false; erro: string };

const km3 = (v: number) => formatDecimal(v, 3);

/**
 * Confere "Do marco km" e "Até o marco km". Os dois vazios = o padrão (primeiro trecho). Um só preenchido, número que não é
 * número, `de >= ate` ou fora do que existe nos marcos = erro, com a frase que a tela mostra.
 */
export function validarIntervalo(deTexto: string | undefined, ateTexto: string | undefined, limites: LimitesKm): ResultadoIntervalo {
  const vazio = (t: string | undefined) => (t ?? "").trim() === "";
  if (vazio(deTexto) && vazio(ateTexto)) {
    return { ok: true, de: limites.min, ate: Math.min(limites.min + KM_PADRAO, limites.max), padrao: true };
  }
  if (vazio(deTexto) || vazio(ateTexto)) return { ok: false, erro: "Informe os dois km: o inicial e o final." };
  const de = lerKm(deTexto);
  const ate = lerKm(ateTexto);
  if (de === null || ate === null) return { ok: false, erro: "Km inválido. Digite um número, por exemplo 20,5." };
  if (de >= ate) return { ok: false, erro: "O km inicial precisa ser menor que o km final." };
  if (ate - de > LIMITE_KM_CONSULTA + 1e-9) return { ok: false, erro: `Escolha um intervalo de até ${LIMITE_KM_CONSULTA} km.` };
  if (de < limites.min || ate > limites.max) {
    return { ok: false, erro: `Km fora do que existe. Os marcos vão de ${km3(limites.min)} a ${km3(limites.max)}.` };
  }
  return { ok: true, de, ate, padrao: false };
}

// ---------------------------------------------------------------------------
// Marcos: cobertura por trecho e conversão km SNV -> km do marco
// ---------------------------------------------------------------------------

type MarcoCompleto = MarcoSnv & { kmSnv: number; trechoSnv: string };

const completo = (m: MarcoSnv): m is MarcoCompleto =>
  m.kmSnv !== null && Number.isFinite(m.kmSnv) && m.trechoSnv !== null && m.trechoSnv.trim() !== "";

export interface TrechoCobertura {
  trecho: string;
  kmConcIni: number;
  kmConcFim: number;
}

/** Faixa de km do marco que cada trecho cobre, na ordem dada. Trecho sem marco com km SNV fica de fora. */
export function coberturaPorTrecho(marcos: readonly MarcoSnv[], trechos: readonly string[]): TrechoCobertura[] {
  const out: TrechoCobertura[] = [];
  for (const trecho of trechos) {
    const kms = marcos.filter((m): m is MarcoCompleto => completo(m) && m.trechoSnv === trecho).map((m) => m.kmConc);
    if (kms.length > 0) out.push({ trecho, kmConcIni: Math.min(...kms), kmConcFim: Math.max(...kms) });
  }
  return out;
}

/** Menor e maior km de marco entre os trechos; `null` sem cobertura. */
export function limitesDaCobertura(cobertura: readonly TrechoCobertura[]): LimitesKm | null {
  if (cobertura.length === 0) return null;
  return { min: Math.min(...cobertura.map((c) => c.kmConcIni)), max: Math.max(...cobertura.map((c) => c.kmConcFim)) };
}

const mm = (v: number): number => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------------------
// Zona e trecho homogêneo (atributos dos marcos)
// ---------------------------------------------------------------------------

/** Marco com a zona (Rural, Urbana) e o trecho homogêneo (TH) gravados nos atributos; vazio = não informado. */
export type MarcoPerfil = MarcoSnv & { zona?: string | null; th?: string | null };

/** Faixa contínua de marcos com a mesma zona e o mesmo TH. Valor vazio fica `null` e forma a própria faixa. */
export interface FaixaZonaTh {
  zona: string | null;
  th: string | null;
  kmIni: number;
  kmFim: number;
}

export interface OpcaoTh {
  codigo: string;
  zona: string | null;
  kmIni: number;
  kmFim: number;
}

const textoOuNulo = (v: string | null | undefined): string | null => (v && v.trim() !== "" ? v.trim() : null);

/** Faixas de zona e TH ao longo da rodovia, em ordem de km: uma faixa nova começa quando a zona ou o TH muda. */
export function faixasZonaTh(marcos: readonly MarcoPerfil[]): FaixaZonaTh[] {
  const out: FaixaZonaTh[] = [];
  for (const m of [...marcos].sort((a, b) => a.kmConc - b.kmConc)) {
    const zona = textoOuNulo(m.zona);
    const th = textoOuNulo(m.th);
    const ult = out[out.length - 1];
    if (ult && ult.zona === zona && ult.th === th) ult.kmFim = m.kmConc;
    else out.push({ zona, th, kmIni: m.kmConc, kmFim: m.kmConc });
  }
  return out;
}

/** Um TH por código, do menor ao maior km das faixas dele; a zona é a da primeira faixa. Faixa sem TH não vira opção. */
export function opcoesTh(faixas: readonly FaixaZonaTh[]): OpcaoTh[] {
  const out: OpcaoTh[] = [];
  for (const f of faixas) {
    if (f.th === null) continue;
    const o = out.find((x) => x.codigo === f.th);
    if (o) {
      o.kmIni = Math.min(o.kmIni, f.kmIni);
      o.kmFim = Math.max(o.kmFim, f.kmFim);
    } else out.push({ codigo: f.th, zona: f.zona, kmIni: f.kmIni, kmFim: f.kmFim });
  }
  return out;
}

/** Zonas que existem nas faixas, em ordem alfabética. */
export function zonasPresentes(faixas: readonly FaixaZonaTh[]): string[] {
  return [...new Set(faixas.map((f) => f.zona).filter((z): z is string => z !== null))].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/** Intervalo que um TH preenche nos filtros; maior que o limite da consulta, só os primeiros km (`cortado`). */
export function intervaloDoTh(o: OpcaoTh): { de: number; ate: number; cortado: boolean } {
  const cortado = o.kmFim - o.kmIni > LIMITE_KM_CONSULTA + 1e-9;
  return { de: o.kmIni, ate: cortado ? mm(o.kmIni + LIMITE_KM_CONSULTA) : o.kmFim, cortado };
}

/** Zonas e TH das faixas que o intervalo [de, ate] toca, na ordem do km e sem repetir. */
export function zonaThNoIntervalo(faixas: readonly FaixaZonaTh[], de: number, ate: number): { zonas: string[]; ths: string[] } {
  const tocadas = faixas.filter((f) => f.kmFim >= de - 1e-9 && f.kmIni <= ate + 1e-9);
  const unicos = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => x !== null))];
  return { zonas: unicos(tocadas.map((f) => f.zona)), ths: unicos(tocadas.map((f) => f.th)) };
}

/**
 * Conversor km SNV -> km do marco de um trecho, pronto para muitos pontos (a lista de marcos é lida uma vez). Mesma regra de
 * `kmConcDeKmSnv`: interpolação entre marcos vizinhos do mesmo trecho; km SNV repetido (ponta de trecho) vale o menor km de
 * marco; fora do alcance, `null`.
 */
export function conversorSnvParaMarco(marcos: readonly MarcoSnv[], trecho: string): (kmSnv: number) => number | null {
  const lista = marcos.filter((m): m is MarcoCompleto => completo(m) && m.trechoSnv === trecho).sort((a, b) => a.kmConc - b.kmConc);
  const trechos: { s0: number; s1: number; c0: number; c1: number }[] = [];
  for (let i = 0; i + 1 < lista.length; i++) {
    trechos.push({ s0: lista[i].kmSnv, s1: lista[i + 1].kmSnv, c0: lista[i].kmConc, c1: lista[i + 1].kmConc });
  }
  return (kmSnv) => {
    let melhor: number | null = null;
    for (const m of lista) if (m.kmSnv === kmSnv) melhor = melhor === null ? m.kmConc : Math.min(melhor, m.kmConc);
    for (const s of trechos) {
      if (s.s0 === s.s1) continue;
      const t = (kmSnv - s.s0) / (s.s1 - s.s0);
      if (t < 0 || t > 1) continue;
      const c = s.c0 + t * (s.c1 - s.c0);
      melhor = melhor === null ? c : Math.min(melhor, c);
    }
    return melhor === null ? null : mm(melhor);
  };
}

// ---------------------------------------------------------------------------
// Dados do intervalo
// ---------------------------------------------------------------------------

/** Ponto do terreno no km do marco, com o endereço de origem (o CSV mantém o km SNV e a cota gravados). */
export interface PontoTerrenoIntervalo extends PontoXY {
  trecho: string;
  kmSnv: number;
}

/** Ponto do projeto no km do marco; `kmSnv` e `trecho` servem à edição e à remoção, que são em km SNV. */
export interface PontoProjetoIntervalo extends PontoXY {
  trecho: string;
  kmSnv: number;
  comp_curva_m: number;
  rampa_entrada_pct: number | null;
  rampa_saida_pct: number | null;
}

export type ObraIntervalo = ObraDeArte & { extensaoM?: number | null };

export interface MarcoForaIntervalo {
  trecho: string;
  kmSnv: number;
  kmMarcoUsado: number;
  kmMarcoFora: number;
  cotaFora: number;
}

export interface TrechoNoIntervalo {
  trecho: string;
  kmSnvIni: number;
  kmSnvFim: number;
}

export interface DadosIntervalo {
  de: number;
  ate: number;
  /** Trechos SNV que o intervalo toca, na ordem do eixo. Só informação, e o trecho da edição. */
  trechos: TrechoNoIntervalo[];
  /** Terreno primitivo (topografia da malha), ou o medido da superfície carregada quando `terrenoSuperficie` existe; em ordem de km. */
  terreno: PontoTerrenoIntervalo[];
  /** Presente só quando o terreno vem da superfície carregada (ver `mesclarTerrenoComSuperficie`): de qual, de quando e se há trecho sem medida. */
  terrenoSuperficie?: TerrenoSuperficie;
  /**
   * Existe superfície publicada, mas o terreno desenhado é o antigo: `indisponivel` = a leitura falhou; `nao_cobre` = a leitura deu certo e
   * nenhuma amostra do intervalo tem medida. A tela diz isso (nunca em silêncio). Ausente = sem superfície publicada, ou terreno medido.
   */
  superficieAviso?: "indisponivel" | "nao_cobre";
  /** Projeto a executar (cenário PLANEJADO do greide), em ordem de km. */
  projeto: PontoProjetoIntervalo[];
  obras: ObraIntervalo[];
  marcosFora: MarcoForaIntervalo[];
  terrenoDesatualizados: number;
  /** Datum vertical gravado nos pontos do terreno (sem repetir). */
  datums: string[];
}

interface PontoGreideSnv extends PontoXY {
  comp_curva_m: number;
  rampa_entrada_pct: number | null;
  rampa_saida_pct: number | null;
}

/** O que a carga de um trecho SNV devolve, no que interessa aqui. */
export interface EntradaTrecho {
  trecho: string;
  kmSnvIni: number;
  kmSnvFim: number;
  topografia?: PontoXY[];
  planejado: PontoGreideSnv[];
  obras?: (ObraDeArte & { extensaoM?: number | null })[];
  marcosFora?: { kmSnv: number; kmMarcoUsado: number; kmMarcoFora: number; cotaFora: number }[];
  topografiaDesatualizados?: number;
}

const porKm = <T extends { km: number }>(a: T, b: T) => a.km - b.km;

/** Converte os pontos de cada trecho para o km do marco e corta no intervalo [de, ate]. */
export function montarIntervalo(p: {
  marcos: readonly MarcoSnv[];
  trechos: readonly EntradaTrecho[];
  de: number;
  ate: number;
  datums?: readonly string[];
}): DadosIntervalo {
  const dentro = (km: number) => km >= p.de - 1e-9 && km <= p.ate + 1e-9;
  const out: DadosIntervalo = {
    de: p.de,
    ate: p.ate,
    trechos: [],
    terreno: [],
    projeto: [],
    obras: [],
    marcosFora: [],
    terrenoDesatualizados: 0,
    datums: [...(p.datums ?? [])],
  };
  for (const t of p.trechos) {
    const conv = conversorSnvParaMarco(p.marcos, t.trecho);
    out.trechos.push({ trecho: t.trecho, kmSnvIni: t.kmSnvIni, kmSnvFim: t.kmSnvFim });
    for (const q of t.topografia ?? []) {
      const km = conv(q.km);
      if (km !== null && dentro(km)) out.terreno.push({ km, cota: q.cota, trecho: t.trecho, kmSnv: q.km });
    }
    for (const g of t.planejado) {
      const km = conv(g.km);
      if (km === null || !dentro(km)) continue;
      out.projeto.push({
        km,
        cota: g.cota,
        trecho: t.trecho,
        kmSnv: g.km,
        comp_curva_m: g.comp_curva_m,
        rampa_entrada_pct: g.rampa_entrada_pct,
        rampa_saida_pct: g.rampa_saida_pct,
      });
    }
    for (const o of t.obras ?? []) {
      const a = conv(o.kmInicial);
      const b = conv(o.kmFinal);
      if (a === null || b === null) continue;
      const ini = Math.min(a, b);
      const fim = Math.max(a, b);
      if (fim < p.de || ini > p.ate) continue;
      out.obras.push({ ...o, kmInicial: Math.max(ini, p.de), kmFinal: Math.min(fim, p.ate) });
    }
    for (const m of t.marcosFora ?? []) {
      if (dentro(m.kmMarcoFora)) out.marcosFora.push({ trecho: t.trecho, ...m });
    }
    out.terrenoDesatualizados += t.topografiaDesatualizados ?? 0;
  }
  out.terreno.sort(porKm);
  out.projeto.sort(porKm);
  out.obras.sort((a, b) => a.kmInicial - b.kmInicial);
  return out;
}

// ---------------------------------------------------------------------------
// Corte e aterro
// ---------------------------------------------------------------------------

/** Ponto do projeto; o trecho SNV, quando conhecido, evita ligar pontos de trechos diferentes e distantes. */
export type PontoProjeto = PontoXY & { trecho?: string };

/** Cota do projeto no km, em linha reta entre os dois pontos vizinhos (a linha que o desenho traça); fora do projeto, `null`. */
export function projetoNoKm(projeto: readonly PontoProjeto[], km: number): number | null {
  if (projeto.length < 2) return null;
  const ord = [...projeto].sort(porKm);
  if (km < ord[0].km - 1e-9 || km > ord[ord.length - 1].km + 1e-9) return null;
  for (let i = 0; i + 1 < ord.length; i++) {
    const a = ord[i];
    const b = ord[i + 1];
    if (km < a.km - 1e-9 || km > b.km + 1e-9) continue;
    // Pontos de trechos SNV diferentes, longe um do outro: não há projeto ligando os dois (sem salto falso entre trechos).
    if (a.trecho !== undefined && b.trecho !== undefined && a.trecho !== b.trecho && b.km - a.km > DIST_MAX_PERFIL_KM + 1e-9) return null;
    if (b.km === a.km) return a.cota;
    return a.cota + ((km - a.km) / (b.km - a.km)) * (b.cota - a.cota);
  }
  return null;
}

export type LeituraDiferenca = "corte" | "aterro" | "no greide";

/** Terreno menos projeto: positivo = terreno acima do projeto = corte; negativo = aterro; menos de 5 mm = no greide. */
export function lerDiferenca(terreno: number, projeto: number): { diferenca: number; leitura: LeituraDiferenca } {
  const diferenca = terreno - projeto;
  if (Math.abs(diferenca) < 0.005) return { diferenca: 0, leitura: "no greide" };
  return { diferenca, leitura: diferenca > 0 ? "corte" : "aterro" };
}

export interface LinhaTerreno {
  km: number;
  terreno: number;
  /** Só onde há projeto naquele km. */
  projeto: number | null;
  diferenca: number | null;
  leitura: LeituraDiferenca | null;
}

/** Linhas da tabela: cada ponto do terreno com o projeto no mesmo km, a diferença e a leitura. Sem projeto no km, só terreno. */
export function linhasDaTabela(terreno: readonly PontoXY[], projeto: readonly PontoProjeto[]): LinhaTerreno[] {
  return terreno.map((t) => {
    const p = projetoNoKm(projeto, t.km);
    if (p === null) return { km: t.km, terreno: t.cota, projeto: null, diferenca: null, leitura: null };
    return { km: t.km, terreno: t.cota, projeto: p, ...lerDiferenca(t.cota, p) };
  });
}

export interface PontoFaixa {
  km: number;
  terreno: number;
  projeto: number;
}

export interface FaixaCorteAterro {
  tipo: "corte" | "aterro";
  /** Do terreno e do projeto no mesmo km, em ordem de km; a faixa fecha entre as duas linhas. */
  pontos: PontoFaixa[];
}

const EPS = 1e-9;

/**
 * Faixas entre o terreno e o projeto: corte onde o terreno está acima, aterro onde está abaixo. Só onde os dois existem no
 * mesmo km (o projeto é interpolado em linha reta). A faixa quebra onde há vão maior que o do banco entre dois pontos do
 * terreno e nos km que `excluir` aponta (sob ponte ou viaduto, o terreno é do vale e não vale como terreno). A troca de
 * corte para aterro acontece no cruzamento exato das linhas.
 */
export function faixasCorteAterro(
  terreno: readonly PontoXY[],
  projeto: readonly PontoProjeto[],
  excluir?: (km: number) => boolean
): FaixaCorteAterro[] {
  const pts: PontoFaixa[] = [];
  // Pontos depois de um trecho sem medida (`quebraAntes`): a faixa não atravessa o vão, mesmo curto. Se o ponto da quebra não tem projeto, a quebra vai para o próximo que tem.
  const aposVao = new Set<PontoFaixa>();
  let vaoPendente = false;
  for (const t of [...terreno].sort(porKm)) {
    if (t.quebraAntes) vaoPendente = true;
    const p = projetoNoKm(projeto, t.km);
    if (p === null) continue;
    const q: PontoFaixa = { km: t.km, terreno: t.cota, projeto: p };
    pts.push(q);
    if (vaoPendente) aposVao.add(q);
    vaoPendente = false;
  }
  const tipoDe = (q: PontoFaixa): "corte" | "aterro" | null => {
    const d = q.terreno - q.projeto;
    return d > EPS ? "corte" : d < -EPS ? "aterro" : null;
  };
  const out: FaixaCorteAterro[] = [];
  let atual: FaixaCorteAterro | null = null;
  const fecha = () => {
    if (atual && atual.pontos.length >= 2) out.push(atual);
    atual = null;
  };
  let ant: PontoFaixa | null = null;
  for (const q of pts) {
    if (excluir?.(q.km)) {
      fecha();
      ant = null;
      continue;
    }
    if (ant && (aposVao.has(q) || q.km - ant.km > DIST_MAX_PERFIL_KM + 1e-9)) {
      fecha();
      ant = null;
    }
    const t = tipoDe(q);
    if (ant && t) {
      const ta = tipoDe(ant);
      if (ta && ta !== t) {
        const da = ant.terreno - ant.projeto;
        const dq = q.terreno - q.projeto;
        const f = da / (da - dq);
        const c: PontoFaixa = {
          km: ant.km + f * (q.km - ant.km),
          terreno: ant.terreno + f * (q.terreno - ant.terreno),
          projeto: ant.projeto + f * (q.projeto - ant.projeto),
        };
        (atual as FaixaCorteAterro | null)?.pontos.push(c);
        fecha();
        atual = { tipo: t, pontos: [c] };
      }
    }
    if (t) {
      const a = atual as FaixaCorteAterro | null;
      if (a && a.tipo !== t) {
        // virou de lado passando por um ponto exatamente no greide
        const ult = a.pontos[a.pontos.length - 1];
        fecha();
        atual = { tipo: t, pontos: [ult] };
      } else if (!a) {
        atual = { tipo: t, pontos: ant ? [ant] : [] };
      }
    }
    (atual as FaixaCorteAterro | null)?.pontos.push(q);
    ant = q;
  }
  fecha();
  return out;
}

// ---------------------------------------------------------------------------
// Eixo de cota
// ---------------------------------------------------------------------------

/**
 * Rótulo do eixo vertical. "altitude elipsoidal" só quando o datum gravado nos pontos mostrados é `elipsoidal`; outro valor,
 * o próprio valor gravado; sem datum gravado, só "Cota (m)".
 */
export function rotuloEixoCota(datums: readonly string[]): string {
  const vistos: string[] = [];
  for (const d of datums) {
    const v = d.trim();
    if (v !== "" && !vistos.some((x) => x.toLowerCase() === v.toLowerCase())) vistos.push(v);
  }
  if (vistos.length === 0) return "Cota (m)";
  if (vistos.length === 1 && vistos[0].toLowerCase() === "elipsoidal") return "Cota (m), altitude elipsoidal";
  return `Cota (m), ${vistos.join(" / ")}`;
}

/** Marcas do eixo com no mínimo `minimo` marcas: se o passo redondo deixar menos, pede mais marcas até chegar lá. */
export function passosDoEixoMinimo(min: number, max: number, alvo: number, minimo: number): number[] {
  let marcas = passosDoEixo(min, max, alvo);
  for (let a = Math.max(alvo, 1) + 1; marcas.length < minimo && a <= alvo + 12; a++) marcas = passosDoEixo(min, max, a);
  return marcas;
}

export interface RotuloParaPosicionar {
  /** x do centro desejado, em px do desenho. */
  centro: number;
  largura: number;
  ativo: boolean;
}

/**
 * Posição final dos rótulos das obras: prende cada um dentro de [xMin, xMax] e esconde os que colidem. O ativo vence;
 * entre os demais fica o primeiro. Rótulo mais largo que a área também some.
 */
export function posicionarRotulos(
  rotulos: RotuloParaPosicionar[],
  { xMin, xMax }: { xMin: number; xMax: number },
  folga = 4,
): { visivel: boolean; x: number }[] {
  const out = rotulos.map((r) => ({
    visivel: false,
    x: r.largura <= xMax - xMin ? Math.min(Math.max(r.centro, xMin + r.largura / 2), xMax - r.largura / 2) : r.centro,
  }));
  const colocados: [number, number][] = [];
  const ordem = rotulos.map((_, i) => i).sort((a, b) => Number(rotulos[b].ativo) - Number(rotulos[a].ativo) || a - b);
  for (const i of ordem) {
    const l = rotulos[i].largura;
    if (l > xMax - xMin) continue;
    const ini = out[i].x - l / 2 - folga / 2;
    const fim = out[i].x + l / 2 + folga / 2;
    if (colocados.some(([a, b]) => ini < b && fim > a)) continue;
    colocados.push([ini, fim]);
    out[i].visivel = true;
  }
  return out;
}
