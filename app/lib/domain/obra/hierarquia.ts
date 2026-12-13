/**
 * Escolha de obra por níveis: concessão → lote → trecho homogêneo (TH) → obra (T-281).
 * Funções puras; contagens reagem aos filtros, por isso são calculadas aqui e não no SQL.
 *
 * Tokens especiais na URL (`?lote=` e `?th=`):
 * - `lote=sem`        grupo "Sem {rótulo}": obras sem lote (e sem TH com lote).
 * - `lote=concessao`  grupo "Toda a concessão": obra sem TH cujas faixas atravessam mais de um TH.
 *                     Não tem nível de TH (`th` é ignorado).
 * - `th=sem`          grupo "Fora dos trechos homogêneos", dentro de um lote.
 * - `pacote=1`        (T-282) com um TH real: lista os acessos do pacote do TH.
 * Em qualquer outro caso o valor é o uuid do lote / do TH.
 */
import { TIPO_ACESSOS } from "../malha/tipos_obra";
import { filtrarObras, type FiltroEscolha, type ObraEscolha } from "./escolha";
import { compararPorKm } from "./ordem_km";

export const LOTE_SEM = "sem";
export const LOTE_CONCESSAO = "concessao";
export const TH_SEM = "sem";
export const ROTULO_TODA_CONCESSAO = "Toda a concessão";
export const ROTULO_FORA_DE_TH = "Fora dos trechos homogêneos";
/** Resolução da malha (100 m): TH atravessado por menos que isto não conta (igual ao SQL). */
export const TOLERANCIA_KM = 0.1;

/** Categórica em ordem de uso (sem o cinza de contexto); a 9ª cor repete a 1ª. */
export const PALETA_GRUPOS: readonly string[] = [
  "#1d5bbf", "#a36a14", "#7a2251", "#2a4e1c", "#652ea3", "#0891b2", "#92400e", "#515c0b",
];
/** Cinza de contexto: grupo sem lote e linhas esmaecidas. */
export const COR_GRUPO_NEUTRA = "#889494";

export interface ProjetoNivel { id: string; rotulo_lote: string }
export interface LoteNivel { id: string; codigo: string; descricao: string | null; projeto_id: string }
export interface FaixaTh { rodovia: string; km_inicial: number; km_final: number }
export interface ThNivel {
  id: string; codigo: string; projeto_id: string; lote_concessao_id: string | null;
  ordem: number; extensao_km: number | null;
  /** Linha simplificada do TH (GeoJSON). */
  linha: GeoJSON.MultiLineString | null;
  faixas: FaixaTh[];
}
/** Dados dos níveis (lidos pela query da escolha de obra). */
export interface NiveisEscolha { projetos: ProjetoNivel[]; lotes: LoteNivel[]; ths: ThNivel[] }

export interface EstadoNivel { concessao: string | null; lote: string | null; th: string | null; pacote: boolean }
export type NomeNivel = "concessao" | "lote" | "th" | "obra" | "pacote";
export type Enquadramento = [[number, number], [number, number]];

export interface GrupoTh {
  chave: string; projeto_id: string; lote: string; codigo: string | null; rotulo: string;
  ordem: number; extensao_km: number | null; faixas: FaixaTh[];
  /** Após filtros. `n_obras` não inclui acessos; `n_acessos` = acessos ligados a uma obra principal. */
  n_obras: number; n_acessos: number;
  /** Acessos do pacote do TH (sem principal, com TH), após filtros; `n_pacote_provisorios` = os provisórios (T-282). */
  n_pacote: number; n_pacote_provisorios: number;
  /** Sem os filtros (para saber se o grupo existe). */
  total_obras: number; total_pacote: number;
}
export interface GrupoLote {
  chave: string; projeto_id: string; codigo: string | null; descricao: string | null; rotulo: string;
  n_obras: number; n_acessos: number; total_obras: number;
  n_pacote: number; n_pacote_provisorios: number; total_pacote: number;
  /** Trechos homogêneos reais do lote (sem o grupo "fora de TH"). */
  n_ths: number;
  ths: GrupoTh[];
}
export interface GrupoConcessao { projeto_id: string; rotulo: string; n_obras: number; n_acessos: number; n_pacote: number }

type ObraNivel = Pick<ObraEscolha, "projeto_id" | "faixas" | "lote_id" | "th_id">;
interface Posicao { projeto_id: string; lote: string; th: string | null }

// ---------- URL ----------

export function nivelDeParams(p: URLSearchParams): EstadoNivel {
  const concessao = p.get("concessao") || null;
  const lote = p.get("lote") || null;
  const th = lote && lote !== LOTE_CONCESSAO ? p.get("th") || null : null;
  const pacote = p.get("pacote") === "1" && temThReal(th);
  return { concessao, lote, th, pacote };
}

/** Seção real = há `th` e ele não é o grupo "Fora dos trechos homogêneos". */
function temThReal(th: string | null): th is string {
  return th !== null && th !== TH_SEM;
}

export function nivelParaParams(e: EstadoNivel): URLSearchParams {
  const p = new URLSearchParams();
  if (e.concessao) p.set("concessao", e.concessao);
  if (e.lote) p.set("lote", e.lote);
  if (e.lote && e.lote !== LOTE_CONCESSAO && e.th) p.set("th", e.th);
  if (e.lote && e.lote !== LOTE_CONCESSAO && temThReal(e.th) && e.pacote) p.set("pacote", "1");
  return p;
}

type ComAcesso = { tipo_chave?: string | null; principal_id?: string | null; th_id?: string | null };

/**
 * Obra escolhida como obra própria: não-acesso, ou acesso sem principal e sem TH (não há pacote
 * a que pertencer). Acesso com principal abre-se pela principal; acesso sem principal e com TH
 * compõe o pacote de acessos do TH (T-282, DECISÃO-133/134).
 */
export function selecionavel(o: ComAcesso): boolean {
  return o.tipo_chave !== TIPO_ACESSOS || (!o.principal_id && !o.th_id);
}

/** Acesso do pacote de acessos do TH: sem obra principal e com TH. */
export function noPacote(o: ComAcesso): boolean {
  return o.tipo_chave === TIPO_ACESSOS && !o.principal_id && !!o.th_id;
}

/** Entra na contagem da escolha: obra própria ou item do pacote. Acesso com principal fica de fora. */
export function entraNaEscolha(o: ComAcesso): boolean {
  return selecionavel(o) || noPacote(o);
}

/** Rótulo do item único do pacote na seleção ("Acessos do TH20"). */
export function rotuloPacote(codigo: string): string {
  return `Acessos do ${codigo}`;
}

// ---------- posição da obra ----------

interface Indice {
  th: Map<string, ThNivel>;
  lote: Map<string, LoteNivel>;
  thsDoProjeto: Map<string, ThNivel[]>;
  rotulo: Map<string, string>;
}
const CACHE = new WeakMap<NiveisEscolha, Indice>();

function indice(n: NiveisEscolha): Indice {
  const feito = CACHE.get(n);
  if (feito) return feito;
  const thsDoProjeto = new Map<string, ThNivel[]>();
  for (const t of n.ths) thsDoProjeto.set(t.projeto_id, [...(thsDoProjeto.get(t.projeto_id) ?? []), t]);
  const ix: Indice = {
    th: new Map(n.ths.map((t) => [t.id, t])),
    lote: new Map(n.lotes.map((l) => [l.id, l])),
    thsDoProjeto,
    rotulo: new Map(n.projetos.map((p) => [p.id, p.rotulo_lote])),
  };
  CACHE.set(n, ix);
  return ix;
}

const ROTULO_PADRAO = "Lote";

function sobreposicaoKm(a: FaixaTh, b: { rodovia: string; km_inicial: number; km_final: number }): number {
  if (a.rodovia !== b.rodovia) return 0;
  return Math.max(0, Math.min(a.km_final, b.km_final) - Math.max(a.km_inicial, b.km_inicial));
}

/** Quantos THs a obra atravessa (sobreposição acima da resolução da malha). */
function qtdThsAtravessados(o: ObraNivel, ths: readonly ThNivel[]): number {
  let n = 0;
  for (const t of ths) {
    let km = 0;
    for (const fo of o.faixas) for (const ft of t.faixas) km += sobreposicaoKm(ft, fo);
    if (km > TOLERANCIA_KM) n += 1;
  }
  return n;
}

function loteValido(ix: Indice, loteId: string | null | undefined, projeto: string): string {
  const l = loteId ? ix.lote.get(loteId) : undefined;
  return l && l.projeto_id === projeto ? l.id : LOTE_SEM;
}

/** Onde a obra fica na hierarquia (regra de enquadramento do desenho §4). */
export function posicaoDaObra(o: ObraNivel, niveis: NiveisEscolha): Posicao {
  const ix = indice(niveis);
  const th = o.th_id ? ix.th.get(o.th_id) : undefined;
  if (th && th.projeto_id === o.projeto_id) {
    return { projeto_id: o.projeto_id, lote: loteValido(ix, th.lote_concessao_id, o.projeto_id), th: th.id };
  }
  if (qtdThsAtravessados(o, ix.thsDoProjeto.get(o.projeto_id) ?? []) > 1) {
    return { projeto_id: o.projeto_id, lote: LOTE_CONCESSAO, th: null };
  }
  return { projeto_id: o.projeto_id, lote: loteValido(ix, o.lote_id, o.projeto_id), th: TH_SEM };
}

// ---------- agrupamento ----------

type ContagemTh = "n_obras" | "n_acessos" | "n_pacote" | "n_pacote_provisorios" | "total_obras" | "total_pacote";
const CONTAGEM_ZERADA = { n_obras: 0, n_acessos: 0, n_pacote: 0, n_pacote_provisorios: 0, total_obras: 0, total_pacote: 0 };

const porCodigo = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true });

function rotuloLote(rotuloProjeto: string, l: LoteNivel): string {
  return `${rotuloProjeto} ${l.codigo}${l.descricao ? ` · ${l.descricao}` : ""}`;
}

export function agruparNiveis(
  obras: readonly ObraEscolha[], niveis: NiveisEscolha, filtro: FiltroEscolha,
): GrupoLote[] {
  const ix = indice(niveis);
  const visiveis = new Set(filtrarObras(obras, filtro).map((o) => o.id));
  const projetos = [...new Set([...niveis.projetos.map((p) => p.id), ...obras.map((o) => o.projeto_id)])];
  const grupos: GrupoLote[] = [];

  for (const projeto of projetos) {
    const rotulo = ix.rotulo.get(projeto) ?? ROTULO_PADRAO;
    const lotes = new Map<string, GrupoLote>();
    const ths = new Map<string, GrupoTh>();
    const vazioTh = (g: Omit<GrupoTh, ContagemTh>): GrupoTh => ({ ...g, ...CONTAGEM_ZERADA });
    const novoLote = (chave: string, codigo: string | null, descricao: string | null, r: string): GrupoLote => {
      const g: GrupoLote = { chave, projeto_id: projeto, codigo, descricao, rotulo: r, ...CONTAGEM_ZERADA, n_ths: 0, ths: [] };
      lotes.set(chave, g);
      return g;
    };
    const addTh = (g: GrupoLote, t: Omit<GrupoTh, ContagemTh>) => {
      const th = vazioTh(t);
      g.ths.push(th);
      ths.set(`${g.chave}|${t.chave}`, th);
    };

    for (const l of niveis.lotes.filter((x) => x.projeto_id === projeto)) novoLote(l.id, l.codigo, l.descricao, rotuloLote(rotulo, l));
    for (const t of ix.thsDoProjeto.get(projeto) ?? []) {
      const chaveLote = loteValido(ix, t.lote_concessao_id, projeto);
      const g = lotes.get(chaveLote) ?? novoLote(chaveLote, null, null, `Sem ${rotulo}`);
      addTh(g, { chave: t.id, projeto_id: projeto, lote: chaveLote, codigo: t.codigo, rotulo: t.codigo, ordem: t.ordem, extensao_km: t.extensao_km, faixas: t.faixas });
    }

    const obrasDoProjeto = obras.filter((o) => o.projeto_id === projeto);
    for (const o of obrasDoProjeto) {
      const pos = posicaoDaObra(o, niveis);
      const g = lotes.get(pos.lote)
        ?? novoLote(pos.lote, null, null, pos.lote === LOTE_CONCESSAO ? ROTULO_TODA_CONCESSAO : `Sem ${rotulo}`);
      const th = pos.th === null ? undefined : ths.get(`${g.chave}|${pos.th}`)
        ?? (pos.th === TH_SEM
          ? (addTh(g, { chave: TH_SEM, projeto_id: projeto, lote: g.chave, codigo: null, rotulo: ROTULO_FORA_DE_TH, ordem: Number.MAX_SAFE_INTEGER, extensao_km: null, faixas: [] }), ths.get(`${g.chave}|${TH_SEM}`))
          : undefined);
      const doPacote = noPacote(o);
      if (selecionavel(o)) {
        g.total_obras += 1;
        if (th) th.total_obras += 1;
      } else if (doPacote) {
        g.total_pacote += 1;
        if (th) th.total_pacote += 1;
      }
      if (!visiveis.has(o.id)) continue;
      if (selecionavel(o)) {
        g.n_obras += 1;
        if (th) th.n_obras += 1;
      } else if (doPacote) {
        const prov = o.localizacao === "provisoria" ? 1 : 0;
        g.n_pacote += 1;
        g.n_pacote_provisorios += prov;
        if (th) {
          th.n_pacote += 1;
          th.n_pacote_provisorios += prov;
        }
      } else {
        g.n_acessos += 1;
        if (th) th.n_acessos += 1;
      }
    }

    const todos = [...lotes.values()].filter((g) => !(g.chave === LOTE_SEM || g.chave === LOTE_CONCESSAO) || g.total_obras + g.total_pacote > 0 || g.ths.length > 0);
    const reais = todos.filter((g) => g.chave !== LOTE_SEM && g.chave !== LOTE_CONCESSAO)
      .sort((a, b) => porCodigo(a.codigo ?? "", b.codigo ?? ""));
    const concessao = todos.filter((g) => g.chave === LOTE_CONCESSAO);
    const sem = todos.filter((g) => g.chave === LOTE_SEM);
    for (const g of [...reais, ...concessao, ...sem]) {
      g.ths = g.ths
        .filter((t) => t.chave !== TH_SEM || t.total_obras + t.total_pacote > 0)
        .sort((a, b) => a.ordem - b.ordem);
      g.n_ths = g.ths.filter((t) => t.chave !== TH_SEM).length;
      // Grupo especial vazio (só criado por TH sem lote sem obras) continua útil: mostra os THs.
      grupos.push(g);
    }
  }
  return grupos;
}

export function agruparConcessoes(
  obras: readonly ObraEscolha[], niveis: NiveisEscolha, filtro: FiltroEscolha,
): GrupoConcessao[] {
  const ids = [...new Set([...niveis.projetos.map((p) => p.id), ...obras.map((o) => o.projeto_id)])];
  const visiveis = filtrarObras(obras, filtro);
  return ids.map((id) => {
    const doProjeto = visiveis.filter((o) => o.projeto_id === id);
    const nome = obras.find((o) => o.projeto_id === id)?.projeto_nome ?? id;
    return {
      projeto_id: id, rotulo: nome,
      n_obras: doProjeto.filter(selecionavel).length,
      n_acessos: doProjeto.filter((o) => !entraNaEscolha(o)).length,
      n_pacote: doProjeto.filter(noPacote).length,
    };
  });
}

// ---------- nível efetivo ----------

export interface NivelEfetivo {
  estado: EstadoNivel; nivel: NomeNivel; pulados: ("concessao" | "lote" | "th" | "obra")[];
}

/**
 * Nível a mostrar. Nível com um único grupo (com obra ou pacote visível após filtros) é
 * escolhido sozinho e fica em `pulados`; pulados não vão para a URL.
 * Id vencido ou desconhecido na URL é ignorado.
 *
 * Pacote (T-282): num TH escolhido, `estado.pacote` com pacote visível → nível `pacote`; TH sem
 * obras e com pacote → nível `pacote` (o nível "obra" fica em `pulados`). Nunca entra numa obra sozinho.
 */
export function nivelEfetivo(
  obras: readonly ObraEscolha[], niveis: NiveisEscolha, filtro: FiltroEscolha, estado: EstadoNivel,
): NivelEfetivo {
  const pulados: NivelEfetivo["pulados"] = [];
  const todos = [...new Set([...niveis.projetos.map((p) => p.id), ...obras.map((o) => o.projeto_id)])];
  const comObra = [...new Set(filtrarObras(obras, filtro).filter(entraNaEscolha).map((o) => o.projeto_id))];
  const vazio = (concessao: string | null, lote: string | null): EstadoNivel => ({ concessao, lote, th: null, pacote: false });
  const visivel = (g: { n_obras: number; n_pacote: number }) => g.n_obras + g.n_pacote > 0;

  let concessao = estado.concessao && todos.includes(estado.concessao) ? estado.concessao : null;
  if (!concessao) {
    const pool = comObra.length > 0 ? comObra : todos;
    if (pool.length !== 1) return { estado: vazio(null, null), nivel: "concessao", pulados };
    concessao = pool[0];
    pulados.push("concessao");
  }

  const grupos = agruparNiveis(obras, niveis, filtro).filter((g) => g.projeto_id === concessao);
  let lote = estado.lote && grupos.some((g) => g.chave === estado.lote) ? estado.lote : null;
  const loteEscolhido = lote !== null;
  if (!lote) {
    const vis = grupos.filter(visivel);
    if (vis.length !== 1) return { estado: vazio(concessao, null), nivel: "lote", pulados };
    lote = vis[0].chave;
    pulados.push("lote");
  }
  if (lote === LOTE_CONCESSAO) return { estado: { concessao, lote, th: null, pacote: false }, nivel: "obra", pulados };

  const grupoLote = grupos.find((g) => g.chave === lote)!;
  let th = loteEscolhido && estado.th && grupoLote.ths.some((t) => t.chave === estado.th) ? estado.th : null;
  if (!th) {
    const vis = grupoLote.ths.filter(visivel);
    if (vis.length !== 1) return { estado: { ...vazio(concessao, lote) }, nivel: "th", pulados };
    th = vis[0].chave;
    pulados.push("th");
  }

  const grupoTh = grupoLote.ths.find((t) => t.chave === th);
  if (temThReal(th) && grupoTh && grupoTh.n_pacote > 0) {
    if (estado.pacote) return { estado: { concessao, lote, th, pacote: true }, nivel: "pacote", pulados };
    if (grupoTh.n_obras === 0) {
      return { estado: { concessao, lote, th, pacote: true }, nivel: "pacote", pulados: [...pulados, "obra"] };
    }
  }
  return { estado: { concessao, lote, th, pacote: false }, nivel: "obra", pulados };
}

/** Obras (sem acessos, após filtros) que estão no estado dado; partes nulas do estado não restringem. */
function doEstado(
  o: ObraEscolha, niveis: NiveisEscolha, estado: EstadoNivel,
): boolean {
  const pos = posicaoDaObra(o, niveis);
  if (estado.concessao && pos.projeto_id !== estado.concessao) return false;
  if (estado.lote && pos.lote !== estado.lote) return false;
  if (estado.th && pos.th !== estado.th) return false;
  return true;
}

export function obrasDoNivel(
  obras: readonly ObraEscolha[], niveis: NiveisEscolha, filtro: FiltroEscolha, estado: EstadoNivel,
): ObraEscolha[] {
  return filtrarObras(obras, filtro).filter((o) => selecionavel(o) && doEstado(o, niveis, estado));
}

/** Acessos do pacote (sem principal, com TH), após filtros, no estado dado (T-282). */
export function acessosDoPacote(
  obras: readonly ObraEscolha[], niveis: NiveisEscolha, filtro: FiltroEscolha, estado: EstadoNivel,
): ObraEscolha[] {
  const kmDe = (o: ObraEscolha) => ({
    nome: o.nome, km_inicial: o.faixas[0]?.km_inicial ?? null, km_final: o.faixas[0]?.km_final ?? null,
  });
  return filtrarObras(obras, filtro)
    .filter((o) => noPacote(o) && doEstado(o, niveis, estado))
    .sort((a, b) => compararPorKm(kmDe(a), kmDe(b)));
}

// ---------- mapa ----------

/** Caixa que envolve as linhas, juntada a `extra` se houver; sem spread de argumentos (linhas grandes). */
export function enquadramentoLinhas(
  linhas: readonly (GeoJSON.MultiLineString | null)[], extra: Enquadramento | null = null,
): Enquadramento | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  const ponto = (lng: number, lat: number) => {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  };
  for (const l of linhas) {
    if (!l) continue;
    for (const parte of l.coordinates) for (const [lng, lat] of parte) ponto(lng, lat);
  }
  if (extra) {
    ponto(extra[0][0], extra[0][1]);
    ponto(extra[1][0], extra[1][1]);
  }
  return minLng === Infinity ? null : [[minLng, minLat], [maxLng, maxLat]];
}

export function corDoGrupo(ordem: number): string {
  const n = PALETA_GRUPOS.length;
  const i = ((Math.floor(ordem) % n) + n) % n;
  return PALETA_GRUPOS[i];
}

/**
 * Linhas dos THs conforme o nível. Propriedades: thId, thCodigo, loteChave,
 * projetoId, cor, esmaecido (outros lotes, a 30 %) e base (o TH escolhido, fundo cinza).
 * Nível de concessão: cor do lote; nível de lote: cor pela ordem do TH.
 */
export function niveisParaGeoJson(niveis: NiveisEscolha, estado: EstadoNivel): GeoJSON.FeatureCollection {
  const ix = indice(niveis);
  const ordemDoLote = new Map<string, number>();
  for (const p of new Set(niveis.lotes.map((l) => l.projeto_id))) {
    niveis.lotes.filter((l) => l.projeto_id === p).sort((a, b) => porCodigo(a.codigo, b.codigo))
      .forEach((l, i) => ordemDoLote.set(l.id, i));
  }
  const features: GeoJSON.Feature[] = [];
  const add = (t: ThNivel, loteChave: string, cor: string, esmaecido: boolean, base: boolean) => {
    if (!t.linha) return;
    features.push({
      type: "Feature",
      properties: { thId: t.id, thCodigo: t.codigo, loteChave, projetoId: t.projeto_id, cor, esmaecido, base },
      geometry: t.linha,
    });
  };
  if (estado.lote === LOTE_CONCESSAO) return { type: "FeatureCollection", features };
  const ths = niveis.ths.filter((t) => !estado.concessao || t.projeto_id === estado.concessao);
  for (const t of ths) {
    const loteChave = loteValido(ix, t.lote_concessao_id, t.projeto_id);
    if (estado.lote === null) {
      const i = ordemDoLote.get(loteChave);
      add(t, loteChave, i === undefined ? COR_GRUPO_NEUTRA : corDoGrupo(i), false, false);
    } else if (estado.th && estado.th !== TH_SEM) {
      if (t.id === estado.th) add(t, loteChave, COR_GRUPO_NEUTRA, false, true);
    } else if (loteChave === estado.lote) {
      add(t, loteChave, corDoGrupo(t.ordem), false, false);
    } else {
      add(t, loteChave, COR_GRUPO_NEUTRA, true, false);
    }
  }
  return { type: "FeatureCollection", features };
}

// ---------- troca rápida entre obras do mesmo TH ----------

interface ComTh { id: string; th_id?: string | null; principal_id?: string | null; tipo_chave?: string | null }
export interface IrmasDoTh<T> {
  th_id: string;
  obras: { obra: T; acessos: T[] }[];
  /** Acessos do pacote do TH (sem principal, com TH), na ordem de entrada (T-282). */
  pacote: T[];
}

/**
 * Obras do mesmo TH da obra ativa (ou da principal dela, se a ativa é acesso),
 * com os acessos aninhados na principal, e o pacote de acessos do TH à parte.
 * O TH vem da obra ativa (ou da principal); funciona para TH cujo único conteúdo é um pacote.
 * Ordem de entrada preservada.
 */
export function irmasDoTh<T extends ComTh>(obras: readonly T[], ativaId: string): IrmasDoTh<T> | null {
  const ativa = obras.find((o) => o.id === ativaId);
  if (!ativa) return null;
  const principal = ativa.principal_id ? obras.find((o) => o.id === ativa.principal_id) : undefined;
  const thId = principal?.th_id ?? ativa.th_id ?? null;
  if (!thId) return null;
  const doTh = obras.filter((o) => selecionavel(o) && o.th_id === thId);
  const ids = new Set(doTh.map((o) => o.id));
  const acessos = obras.filter((o) => !selecionavel(o) && o.principal_id && ids.has(o.principal_id));
  return {
    th_id: thId,
    obras: doTh.map((obra) => ({ obra, acessos: acessos.filter((a) => a.principal_id === obra.id) })),
    pacote: obras.filter((o) => noPacote(o) && o.th_id === thId),
  };
}
