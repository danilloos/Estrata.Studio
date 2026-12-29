import { abasPorTipo, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { ESTADO_OUTRO, estadosDaCamada } from "@/lib/domain/sondagem/janela_pavimento";
import { lerNumero } from "@/lib/domain/malha/numeros";
import { formatKm } from "@/lib/trecho/format";
import { COTA_ORIGENS_INFORMADAS, type SondagemDetalhe } from "@/lib/sondagem/schema";

/**
 * Estado do cadastro de sondagem — SPECS §Sondagens §3/§4/§7.
 *
 * Tudo é texto como o técnico digitou ("12,45", "56+300"): a conversão
 * pt-BR é do zod no servidor (`lib/sondagem/schema.ts`), nunca daqui.
 * O único número calculado na tela é o N-SPT de conferência visual.
 *
 * Modo edição: `estadoDeDetalhe` converte o furo lido (`getSondagem`) de volta
 * para texto pt-BR; colunas que o formulário não mostra (hrb, sucs, método de
 * avanço…) viajam em `extras` para a substituição integral não apagá-las.
 */

export type Aba = ReturnType<typeof abasPorTipo>[number];
export type ModoPosicao = "km" | "utm" | "latlng";

export const ABA_ROTULO: Record<Aba, string> = {
  localizacao: "Localização",
  execucao: "Execução",
  camadas: "Camadas",
  spt: "SPT",
  na: "NA",
  manobras: "Manobras",
  dcp: "DCP",
  janela: "Janela",
  anexos: "Anexos",
};

/** Abas com lista própria gravada por substituição integral (salvar*Action). */
export const ABAS_FILHAS = ["camadas", "spt", "na", "manobras", "dcp"] as const;
export type AbaFilha = (typeof ABAS_FILHAS)[number];

export const CAMPOS_EXECUCAO = [
  "finalidade", "executora", "laboratorio", "responsavel_tecnico", "crea", "art", "sondador",
  "documento_numero", "documento_revisao", "os_contrato", "data_inicio", "data_fim",
  "prof_programada_m", "criterio_paralisacao", "paralisacao_obs",
  "revestimento_diam_mm", "revestimento_comp_m", "amostrador_de_mm", "amostrador_di_mm",
  "martelo_kg", "queda_cm", "sistema", "diametro_trado_pol", "sondagem_origem_id", "observacao",
  "origem_dado", "origem_ref", "data_documento",
] as const;
export type CampoExecucao = (typeof CAMPOS_EXECUCAO)[number];

export interface Posicao {
  modo: ModoPosicao;
  rodovia: string;
  km: string;
  lado: string;
  afastamento_m: string;
  utm_e: string;
  utm_n: string;
  utm_fuso: string;
  datum: string;
  lat: string;
  lng: string;
}

export interface CamadaLinha {
  chave: number;
  prof_de_m: string;
  prof_ate_m: string;
  descricao: string;
  cor: string;
  consistencia_compacidade: string;
  origem: string;
  funcao_pavimento: string;
  material_pavimento: string;
  material_pavimento_cod: string;
  /** Tipo da camada, só quando o material é "Outro". */
  tipo_camada_outro: string;
  estados_pavimento: string[];
  /** Descrição do estado, só com "Outro" marcado. */
  estado_outro_texto: string;
  /** Estados vistos a olho, que pedem confirmação em ensaio. */
  estados_visuais: string[];
  unidade_id: string;
  lente: boolean;
  amostra_codigo: string;
  /** Camada já gravada (modo edição): com o id, corrigir a profundidade mantém a camada e a letra dela. */
  id?: string;
  /** Letra da camada do testemunho (A, B…): só leitura, quem dá é o banco. */
  sufixo?: string;
  /** Colunas gravadas que o formulário não edita (modo edição). */
  extras?: Record<string, unknown>;
}

export interface SptLinha {
  chave: number;
  prof_m: string;
  golpes_1: string;
  golpes_2: string;
  golpes_3: string;
  pen_1_cm: string;
  pen_2_cm: string;
  pen_3_cm: string;
  extras?: Record<string, unknown>;
}

export interface NaLinha {
  chave: number;
  tipo: string;
  data: string;
  hora: string;
  nao_encontrado: boolean;
  prof_na_m: string;
  prof_furo_m: string;
}

export interface ManobraLinha {
  chave: number;
  prof_de_m: string;
  prof_ate_m: string;
  diametro: string;
  recuperacao_pct: string;
  rqd_pct: string;
  grau_alteracao: string;
  grau_fraturamento: string;
  observacao: string;
}

/** Leitura do DCP: penetração acumulada (mm) após a série de golpes. */
export interface DcpLinha {
  chave: number;
  prof_mm: string;
  golpes: string;
}

/** Rastreabilidade com o projeto e qualidade da posição (T-195, §11). */
export interface Rastreio {
  estaca: string;
  estaqueamento: string;
  km_snv: string;
  km_estimado: boolean;
  datum_inferido: boolean;
}

/** Local da janela ou do testemunho no pavimento (migration 0224): via, tipo de pista, faixa e sentido. */
export const CAMPOS_LOCAL = ["pav_pista", "pav_tipo_pista", "pav_faixa", "pav_sentido"] as const;
export type CampoLocal = (typeof CAMPOS_LOCAL)[number];
export type LocalPavimento = Record<CampoLocal, string>;

/** Tamanho da abertura e defeitos da superfície: só da janela de pavimento. */
export interface DadosJanela {
  janela_comprimento_cm: string;
  janela_largura_cm: string;
  janela_defeitos: string[];
}

export interface EstadoSondagem {
  codigo: string;
  tipo: TipoSondagem;
  prof_final_m: string;
  execucao: Record<CampoExecucao, string>;
  local: LocalPavimento;
  janela: DadosJanela;
  posicao: Posicao;
  cota_boca_m: string;
  cota_origem: string;
  rastreio: Rastreio;
  camadas: CamadaLinha[];
  spt: SptLinha[];
  na: NaLinha[];
  manobras: ManobraLinha[];
  dcp: DcpLinha[];
}

export function estadoInicial(): EstadoSondagem {
  return {
    codigo: "",
    tipo: "spt",
    prof_final_m: "",
    execucao: Object.fromEntries(CAMPOS_EXECUCAO.map((c) => [c, ""])) as Record<CampoExecucao, string>,
    local: { pav_pista: "", pav_tipo_pista: "", pav_faixa: "", pav_sentido: "" },
    janela: { janela_comprimento_cm: "", janela_largura_cm: "", janela_defeitos: [] },
    posicao: {
      modo: "km", rodovia: "", km: "", lado: "", afastamento_m: "",
      utm_e: "", utm_n: "", utm_fuso: "", datum: "sirgas2000", lat: "", lng: "",
    },
    cota_boca_m: "",
    cota_origem: "",
    rastreio: { estaca: "", estaqueamento: "", km_snv: "", km_estimado: false, datum_inferido: false },
    camadas: [],
    spt: [],
    na: [],
    manobras: [],
    dcp: [],
  };
}

let proximaChave = 1;
/** Chave estável de linha (React key) — linhas são inseridas e removidas no meio. */
export const novaChave = () => proximaChave++;

export function novaCamada(anteriores: CamadaLinha[]): CamadaLinha {
  const ultima = anteriores[anteriores.length - 1];
  return {
    chave: novaChave(),
    prof_de_m: ultima ? ultima.prof_ate_m : "0",
    prof_ate_m: "", descricao: "", cor: "", consistencia_compacidade: "", origem: "",
    funcao_pavimento: "", material_pavimento: "", material_pavimento_cod: "", tipo_camada_outro: "",
    estados_pavimento: [], estado_outro_texto: "", estados_visuais: [], unidade_id: "", lente: false, amostra_codigo: "",
  };
}

/** Tira os estados que não valem para a função e o material da camada (e a marca visual e o texto que ficariam soltos). */
export function comEstadosValidos(l: CamadaLinha): CamadaLinha {
  const validos = new Set([...estadosDaCamada(l.funcao_pavimento, l.material_pavimento_cod, l.tipo_camada_outro).map((e) => e.codigo), ESTADO_OUTRO]);
  const estados = l.estados_pavimento.filter((e) => validos.has(e));
  return {
    ...l,
    estados_pavimento: estados,
    estado_outro_texto: estados.includes(ESTADO_OUTRO) ? l.estado_outro_texto : "",
    estados_visuais: l.estados_visuais.filter((e) => estados.includes(e)),
  };
}

/** NBR 6484: um ensaio por metro — a linha nova sugere o metro seguinte. */
export function novaLinhaSpt(anteriores: SptLinha[]): SptLinha {
  const ultima = lerNumero(anteriores[anteriores.length - 1]?.prof_m ?? "");
  const prof = ultima === null ? 1 : Math.floor(ultima) + 1;
  return {
    chave: novaChave(),
    prof_m: String(prof),
    golpes_1: "", golpes_2: "", golpes_3: "",
    pen_1_cm: "15", pen_2_cm: "15", pen_3_cm: "15",
  };
}

export function novaLinhaNa(anteriores: NaLinha[]): NaLinha {
  return {
    chave: novaChave(),
    tipo: anteriores.length === 0 ? "inicial" : "24h",
    data: "", hora: "", nao_encontrado: false, prof_na_m: "", prof_furo_m: "",
  };
}

export function novaManobra(anteriores: ManobraLinha[]): ManobraLinha {
  const ultima = anteriores[anteriores.length - 1];
  return {
    chave: novaChave(),
    prof_de_m: ultima ? ultima.prof_ate_m : "",
    prof_ate_m: "", diametro: "", recuperacao_pct: "", rqd_pct: "",
    grau_alteracao: "", grau_fraturamento: "", observacao: "",
  };
}

export function novaLinhaDcp(anteriores: DcpLinha[]): DcpLinha {
  return { chave: novaChave(), prof_mm: anteriores.length === 0 ? "0" : "", golpes: anteriores.length === 0 ? "1" : "" };
}

const PEN_COMPLETA_CM = 15;

/**
 * N-SPT de conferência (o servidor grava o seu, coluna gerada): golpes do 2º
 * + 3º segmento, só quando os dois penetraram os 15 cm. Penetração parcial
 * (impenetrável) não tem N-SPT comparável → null, exibido como "—".
 */
export function nsptAoVivo(l: Pick<SptLinha, "golpes_2" | "golpes_3" | "pen_2_cm" | "pen_3_cm">): number | null {
  const pen = (v: string) => (v.trim() === "" ? PEN_COMPLETA_CM : lerNumero(v));
  const g2 = lerNumero(l.golpes_2);
  const g3 = lerNumero(l.golpes_3);
  if (g2 === null || g3 === null) return null;
  if (pen(l.pen_2_cm) !== PEN_COMPLETA_CM || pen(l.pen_3_cm) !== PEN_COMPLETA_CM) return null;
  return g2 + g3;
}

/** Só os campos do modo escolhido vão para o servidor (união discriminada do zod). */
function montarPosicao(p: Posicao, tipo: TipoSondagem) {
  // Por coordenada, só a janela e o testemunho levam o lado digitado; nos outros tipos ele é sempre o calculado.
  const lado = temLocal(tipo) ? { lado: p.lado } : {};
  if (p.modo === "km") {
    return { modo: p.modo, rodovia: p.rodovia, km: p.km, lado: p.lado, afastamento_m: p.afastamento_m };
  }
  if (p.modo === "utm") {
    return { modo: p.modo, utm_e: p.utm_e, utm_n: p.utm_n, utm_fuso: p.utm_fuso, datum: p.datum, rodovia: p.rodovia, km: p.km, ...lado };
  }
  return { modo: p.modo, lat: p.lat, lng: p.lng, rodovia: p.rodovia, km: p.km, ...lado };
}

/** Equipamento de percussão (SPT/mista/rotativa) — seção de Execução que depende do tipo. */
export const CAMPOS_PERCUSSAO = [
  "revestimento_diam_mm", "revestimento_comp_m", "amostrador_de_mm", "amostrador_di_mm",
  "martelo_kg", "queda_cm", "sistema",
] as const satisfies readonly CampoExecucao[];

export const temPercussao = (tipo: TipoSondagem) => tipo === "spt" || tipo === "mista" || tipo === "rotativa";
export const ehTestemunho = (tipo: TipoSondagem) => tipo === "testemunho";
/** Tipos com via, pista, faixa e sentido (mesma lista da restrição do banco). */
export const temLocal = (tipo: TipoSondagem) => tipo === "pavimento" || ehTestemunho(tipo);
export const temPavimento = (tipo: TipoSondagem) => tipo === "pavimento" || tipo === "poco_inspecao" || ehTestemunho(tipo);

/**
 * Campo escondido pelo tipo vai vazio (o servidor grava null), mas o estado
 * guarda o que foi digitado: voltar ao tipo anterior devolve o valor.
 */
function execucaoDoTipo(tipo: TipoSondagem, ex: Record<CampoExecucao, string>): Record<CampoExecucao, string> {
  const ocultos = new Set<CampoExecucao>([
    ...(temPercussao(tipo) ? [] : CAMPOS_PERCUSSAO),
    ...(tipo === "trado" ? [] : (["diametro_trado_pol"] as const)),
  ]);
  return Object.fromEntries(CAMPOS_EXECUCAO.map((c) => [c, ocultos.has(c) ? "" : ex[c]])) as Record<CampoExecucao, string>;
}

export function montarSondagem(e: EstadoSondagem) {
  return {
    codigo: e.codigo,
    tipo: e.tipo,
    prof_final_m: e.prof_final_m,
    ...execucaoDoTipo(e.tipo, e.execucao),
    ...(temLocal(e.tipo) ? e.local : {}),
    ...(e.tipo === "pavimento" ? { ...e.janela, janela_defeitos: e.janela.janela_defeitos.length > 0 ? e.janela.janela_defeitos : undefined } : {}),
    cota_boca_m: e.cota_boca_m,
    cota_origem: e.cota_origem,
    estaca: e.rastreio.estaca,
    estaqueamento: e.rastreio.estaqueamento,
    km_snv: e.rastreio.km_snv,
    // Vale para qualquer km informado (no modo UTM/latlng o km é opcional); sem km = falso.
    km_estimado: e.posicao.km.trim() !== "" && e.rastreio.km_estimado,
    datum_inferido: e.posicao.modo === "utm" && e.rastreio.datum_inferido,
    posicao: montarPosicao(e.posicao, e.tipo),
  };
}


/**
 * Linhas de uma filha prontas para `salvar*Action`: sem a chave de React, com
 * as colunas não editadas (`extras`) de volta e sem os campos de pavimento
 * quando o tipo não os mostra.
 */
export function montarFilha(e: EstadoSondagem, filha: AbaFilha): Record<string, unknown>[] {
  return (e[filha] as { chave: number; id?: string; sufixo?: string; extras?: Record<string, unknown> }[]).map(({ chave: _c, id, sufixo: _s, extras, ...campos }) => {
    const linha: Record<string, unknown> = { ...extras, ...campos };
    // O id da camada só viaja no testemunho (peça com letra e remessa); nos outros tipos o intervalo casa a camada.
    if (filha === "camadas" && id && ehTestemunho(e.tipo)) linha.id = id;
    if (filha === "camadas") for (const c of CAMPOS_ESTADO) if (!temPavimento(e.tipo) || (linha[c] as string | string[]).length === 0) delete linha[c];
    if (filha === "camadas" && !temPavimento(e.tipo)) {
      linha.funcao_pavimento = "";
      linha.material_pavimento = "";
      linha.material_pavimento_cod = "";
      linha.tipo_camada_outro = "";
    }
    return linha;
  });
}

// ---------------------------------------------------------------------------
// Modo edição — furo lido do banco → texto como o técnico digitaria
// ---------------------------------------------------------------------------

/** Número → "12,45" (sem separador de milhar: "1.234" seria lido como 1,234). */
function txt(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "";
  return String(v);
}

/** Só o que tem valor: o servidor grava null para a coluna ausente. */
function extrasDe(linha: Record<string, unknown>, colunas: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(colunas.filter((c) => linha[c] !== null && linha[c] !== undefined).map((c) => [c, linha[c]]));
}

const CAMPOS_ESTADO = ["estados_pavimento", "estado_outro_texto", "estados_visuais"] as const;
const EXTRAS_CAMADA = ["hrb", "sucs", "mct", "umidade_pct", "observacao"] as const;
const EXTRAS_SPT = ["amostra_codigo", "metodo_avanco"] as const;

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

function posicaoDe(s: SondagemDetalhe): Posicao {
  const d = s.dados;
  const vazia = estadoInicial().posicao;
  const kmTexto = s.km !== null ? formatKm(s.km) : "";
  const origem = d.coord_origem;
  if (origem === "utm" || origem === "latlng") {
    // Km projetado pelo servidor não volta como digitado: ele reprojeta ao salvar.
    const informado = d.km_origem === "informado" || d.km_origem === "estimado";
    const ref = { rodovia: informado ? (s.rodovia ?? "") : "", km: informado ? kmTexto : "", lado: temLocal(s.tipo) ? (s.lado ?? "") : "" };
    if (origem === "utm") {
      return {
        ...vazia, modo: "utm", ...ref,
        utm_e: txt(d.utm_e), utm_n: txt(d.utm_n), utm_fuso: txt(d.utm_fuso), datum: txt(d.datum) || vazia.datum,
      };
    }
    return { ...vazia, modo: "latlng", ...ref, lat: txt(s.latitude), lng: txt(s.longitude) };
  }
  return { ...vazia, modo: "km", rodovia: s.rodovia ?? "", km: kmTexto, lado: s.lado ?? "", afastamento_m: txt(d.afastamento_m) };
}

const COORDENADA = ["lat", "lng", "utm_e", "utm_n", "utm_fuso", "datum"] as const;

/**
 * Mudança na posição. O lado gravado de um furo por coordenada pode ter sido calculado: se a coordenada muda e ninguém trocou o
 * lado, ele volta a ficar em branco, e o servidor calcula de novo.
 */
export function mudarPosicao(atual: Posicao, mudanca: Partial<Posicao>, gravado?: SondagemDetalhe): Posicao {
  const porCoordenada = gravado?.dados.coord_origem === "utm" || gravado?.dados.coord_origem === "latlng";
  const recalcula = porCoordenada && atual.lado === gravado.lado && COORDENADA.some((c) => c in mudanca);
  return { ...atual, ...(recalcula && { lado: "" }), ...mudanca };
}

export function estadoDeDetalhe(s: SondagemDetalhe): EstadoSondagem {
  const d = s.dados;
  const cotaInformada = (COTA_ORIGENS_INFORMADAS as readonly string[]).includes(s.cota_origem ?? "");
  return {
    codigo: s.codigo,
    tipo: s.tipo,
    prof_final_m: txt(s.prof_final_m),
    execucao: Object.fromEntries(CAMPOS_EXECUCAO.map((c) => [c, txt(d[c])])) as Record<CampoExecucao, string>,
    local: Object.fromEntries(CAMPOS_LOCAL.map((c) => [c, txt(d[c])])) as LocalPavimento,
    janela: { janela_comprimento_cm: txt(d.janela_comprimento_cm), janela_largura_cm: txt(d.janela_largura_cm), janela_defeitos: lista(d.janela_defeitos) },
    posicao: posicaoDe(s),
    // Cota estimada (MDT/topografia) fica em branco: o servidor reestima ao salvar.
    cota_boca_m: cotaInformada ? txt(s.cota_boca_m) : "",
    cota_origem: cotaInformada ? (s.cota_origem ?? "") : "",
    rastreio: {
      estaca: txt(d.estaca),
      estaqueamento: txt(d.estaqueamento),
      km_snv: txt(d.km_snv),
      km_estimado: d.km_origem === "estimado",
      datum_inferido: d.datum_inferido === true,
    },
    camadas: s.camadas.map((c) => ({
      chave: novaChave(),
      id: txt(c.id) || undefined, sufixo: txt(c.sufixo) || undefined,
      prof_de_m: txt(c.prof_de_m), prof_ate_m: txt(c.prof_ate_m), descricao: txt(c.descricao), cor: txt(c.cor),
      consistencia_compacidade: txt(c.consistencia_compacidade), origem: txt(c.origem),
      funcao_pavimento: txt(c.funcao_pavimento), material_pavimento: txt(c.material_pavimento),
      material_pavimento_cod: txt(c.material_pavimento_cod), tipo_camada_outro: txt(c.tipo_camada_outro),
      estados_pavimento: lista(c.estados_pavimento), estado_outro_texto: txt(c.estado_outro_texto), estados_visuais: lista(c.estados_visuais),
      unidade_id: txt(c.unidade_id), lente: c.lente === true, amostra_codigo: txt(c.amostra_codigo),
      extras: extrasDe(c, EXTRAS_CAMADA),
    })),
    spt: s.spt.map((r) => ({
      chave: novaChave(),
      prof_m: txt(r.prof_m), golpes_1: txt(r.golpes_1), golpes_2: txt(r.golpes_2), golpes_3: txt(r.golpes_3),
      pen_1_cm: txt(r.pen_1_cm), pen_2_cm: txt(r.pen_2_cm), pen_3_cm: txt(r.pen_3_cm),
      extras: extrasDe(r, EXTRAS_SPT),
    })),
    na: s.na.map((r) => ({
      chave: novaChave(),
      tipo: txt(r.tipo), data: txt(r.data),
      hora: txt(r.hora).slice(0, 5), // time do Postgres chega "08:30:00"; o schema pede HH:MM
      nao_encontrado: r.nao_encontrado === true, prof_na_m: txt(r.prof_na_m), prof_furo_m: txt(r.prof_furo_m),
    })),
    manobras: s.manobras.map((m) => ({
      chave: novaChave(),
      prof_de_m: txt(m.prof_de_m), prof_ate_m: txt(m.prof_ate_m), diametro: txt(m.diametro),
      recuperacao_pct: txt(m.recuperacao_pct), rqd_pct: txt(m.rqd_pct), grau_alteracao: txt(m.grau_alteracao),
      grau_fraturamento: txt(m.grau_fraturamento), observacao: txt(m.observacao),
    })),
    dcp: s.dcp.map((r) => ({ chave: novaChave(), prof_mm: txt(r.prof_mm), golpes: txt(r.golpes) })),
  };
}

const CAMPOS_RASTREIO: readonly string[] = ["estaca", "estaqueamento", "km_snv", "km_estimado", "datum_inferido"];

/** Aba onde mora cada campo da sondagem — para marcar a aba do erro devolvido pela action. */
export function abaDoCampo(campo: string): Aba | null {
  const raiz = campo.split(".")[0];
  if (["posicao", "cota_boca_m", "cota_origem", ...CAMPOS_RASTREIO, ...CAMPOS_LOCAL].includes(raiz)) return "localizacao";
  if (raiz.startsWith("janela_")) return "janela";
  if ((CAMPOS_EXECUCAO as readonly string[]).includes(raiz)) return "execucao";
  if ((ABAS_FILHAS as readonly string[]).includes(raiz)) return raiz as Aba;
  return null; // código, tipo e prof. final ficam no cabeçalho, fora das abas
}
