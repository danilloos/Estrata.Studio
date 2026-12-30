/**
 * Leitura e validação da planilha-modelo de sondagens — SPECS-Pavicycle.studio.md
 * §Sondagens §7. Mesmo contrato da malha (§T-169-Malha §2.2): um erro por linha (o
 * primeiro); erro bloqueia o furo INTEIRO (pai ou filha), aviso não. Puro, sem I/O:
 * recebe linhas já extraídas do xlsx (`lib/sondagem/planilha_xlsx.ts`).
 */
import { formatDecimal } from "@/lib/domain/format";
import { lerKm, lerNumero, lerRodovia } from "@/lib/domain/malha/numeros";
import { verificarCamadas } from "@/lib/domain/sondagem/camadas";
import {
  DEFEITOS_CODIGOS, ESTADOS_CAMADA, ESTADO_OUTRO, ESTADOS_VISUAIS, MATERIAIS_PAVIMENTO, SENTIDOS_PAV, TIPOS_CAMADA, nomeDoDefeito,
} from "@/lib/domain/sondagem/janela_pavimento";
import { CONSISTENCIAS, CRITERIOS_PARALISACAO, TIPOS_SONDAGEM, abasPorTipo, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import {
  CAMADA_FORM_SCHEMA,
  DCP_FORM_SCHEMA,
  LAB_FORM_SCHEMA,
  MANOBRA_FORM_SCHEMA,
  NA_FORM_SCHEMA,
  PAV_FAIXAS,
  SONDAGEM_FORM_SCHEMA,
  SPT_FORM_SCHEMA,
  type CamadaForm,
  type DcpForm,
  type LabForm,
  type ManobraForm,
  type NaForm,
  type SondagemForm,
  type SptForm,
} from "@/lib/sondagem/schema";
import { COLUNAS, ABAS_PLANILHA, type AbaPlanilha } from "./planilha_colunas";

export { ABAS_PLANILHA, COLUNAS, cabecalhoDaColuna, MAX_FILHAS_IMPORTACAO, MAX_FUROS_IMPORTACAO } from "./planilha_colunas";
export type { AbaPlanilha } from "./planilha_colunas";

export interface LinhaBruta {
  aba: AbaPlanilha;
  /** Número da linha na planilha (1 = cabeçalho). */
  linha: number;
  /** Cabeçalho (texto original da célula) → valor como texto. */
  valores: Record<string, string>;
}

export type CodigoImport =
  | "obrigatorio_ausente"
  | "tipo_invalido"
  | "numero_ilegivel"
  | "km_ilegivel"
  | "data_ilegivel"
  | "data_improvavel"
  | "utm_fora_da_faixa"
  | "fuso_ausente"
  | "furo_inexistente"
  | "camada_sobreposta"
  | "duplicado"
  | "spt_penetracao_invalida"
  | "valor_invalido"
  | "aba_incompativel"
  | "linha_exemplo"
  | "coluna_ausente"
  | "unidade_desconhecida"
  | "km_generico"
  | "codigo_parecido"
  | "spt_incremento_incompleto"
  | "amostra_inexistente"
  | "km_sem_malha";

/** Recusa de furo posicionado por km onde não há malha (a mesma frase do salvar: `resolverPosicao`). */
export const MENSAGEM_KM_SEM_MALHA = "Não há malha cadastrada neste intervalo";

/** Chave rodovia+km dos furos por km, para o conjunto `kmsSemMalha` de `OpcoesLeitura`. */
export const chaveKm = (rodovia: string, km: number): string => `${rodovia}|${km}`;

export interface ProblemaImport {
  aba: AbaPlanilha;
  linha: number;
  /** Código do furo da linha, quando legível (usado para excluir o furo inteiro). */
  furo?: string;
  nivel: "erro" | "aviso";
  codigo: CodigoImport;
  mensagem: string;
}

/** Campos das camadas criados depois da primeira planilha-modelo; cada grupo vale pela sua primeira coluna. */
const GRUPOS_NOVOS_CAMADA = [
  ["material_pavimento_cod", "tipo_camada_outro"],
  ["estados_pavimento", "estado_outro_texto", "estados_visuais"],
] as const;
export type CampoMantido = (typeof GRUPOS_NOVOS_CAMADA)[number][number];
const CAMPOS_NOVOS_CAMADA: readonly CampoMantido[] = GRUPOS_NOVOS_CAMADA.flat();

export interface FuroImport {
  codigo: string;
  loca: SondagemForm;
  camadas: CamadaForm[];
  /** Código da unidade geotécnica de cada camada (mesmo índice); undefined = "não classificada". */
  unidadeCodigos: (string | undefined)[];
  /** Campos da camada cuja coluna a planilha não tem: na atualização, fica o valor já gravado. */
  manterCamada: CampoMantido[];
  spt: SptForm[];
  na: NaForm[];
  manobras: ManobraForm[];
  /** Leituras do penetrômetro dinâmico (aba DPRB). */
  dcp: DcpForm[];
  /** Laboratório por amostra (aba LAB); a amostra casa com `amostra_codigo` de uma camada do furo. */
  lab: LabForm[];
}

export interface ResultadoLeitura {
  furos: FuroImport[];
  problemas: ProblemaImport[];
  /** Linhas não vazias da aba LOCA; `furosNoArquivo - furos.length` = furos excluídos por erro. */
  furosNoArquivo: number;
  /** Linhas das abas-filhas cujo furo não existe na LOCA (já são erro por linha). */
  linhasSemFuro: number;
}

export interface OpcoesLeitura {
  /** Códigos do catálogo de unidades da concessão. Ausente = não valida (nem resolve) unidades. */
  unidades?: Iterable<string>;
  /** `chaveKm` dos pares rodovia+km (furos por km) que a concessão não tem na malha; vira erro por furo. */
  kmsSemMalha?: ReadonlySet<string>;
  /** "Hoje" para o aviso de data improvável (teste fixa; padrão = agora). */
  hoje?: Date;
}

// Faixas plausíveis — as MESMAS da função SQL de localização (mig 0097).
export const UTM_E_MIN = 100_000;
export const UTM_E_MAX = 900_000;
export const UTM_N_MIN = 6_000_000;
export const UTM_N_MAX = 10_000_000;
export const FUSO_MIN = 18;
export const FUSO_MAX = 25;
/** Mais furos que isto com o mesmo km (mesma rodovia), qualquer coordenada = km genérico (achado do xlsx real). */
const LIMITE_KM_GENERICO = 5;
const PREFIXO_EXEMPLO = /^exemplo/i;

/**
 * Dois códigos escritos diferentes que provavelmente são o mesmo furo: só diferem por caixa,
 * hífen/espaço/separador ou zeros à esquerda da parte numérica (`SP-1` ~ `SP-01` ~ `sp01`).
 * Letra de sufixo (`SP-01A`, furo deslocado) e números diferentes (`SP-10`) NÃO casam.
 */
export function codigosParecidos(a: string, b: string): boolean {
  if (a === b) return false;
  // Sequência de tokens (letras / dígitos): ignora caixa, separadores ENTRE tokens e zeros à
  // esquerda DENTRO de um token numérico. Grupos numéricos separados nunca se fundem (P-1-2 ≠ P-12).
  const tokens = (c: string) =>
    (c.toUpperCase().match(/\p{L}+|\d+/gu) ?? []).map((t) => (/^\d/.test(t) ? t.replace(/^0+(?=\d)/, "") : t));
  const ta = tokens(a);
  const tb = tokens(b);
  return ta.length > 0 && ta.length === tb.length && ta.every((t, i) => t === tb[i]);
}

/** Incremento com golpes mas sem penetração, junto de outro incremento com penetração ≠ 15 cm. */
function sptIncrementoIncompleto(v: Celulas): boolean {
  const pens = [1, 2, 3].map((i) => v[`pen_${i}_cm`]);
  return [1, 2, 3].some((i) => {
    if (v[`golpes_${i}`] === undefined || pens[i - 1] !== undefined) return false;
    return pens.some((p) => p !== undefined && (lerNumero(p) as number) !== 15);
  });
}

class ErroLinha extends Error {
  constructor(
    readonly codigo: CodigoImport,
    mensagem: string
  ) {
    super(mensagem);
  }
}
function falha(codigo: CodigoImport, mensagem: string): never {
  throw new ErroLinha(codigo, mensagem);
}

// ---------------------------------------------------------------------------
// Cabeçalho → chave
// ---------------------------------------------------------------------------

const sem = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const chaveEnum = (s: string) => sem(s).replace(/[\s_-]+/g, "");

const AGS4_NO_FIM = /\(([A-Za-z0-9_]+)\)\s*$/;

/** Casa o cabeçalho pelo código AGS4 entre parênteses; sem ele, pelo rótulo ou pela chave. */
function resolverChave(aba: AbaPlanilha, cabecalho: string): string | null {
  const colunas = COLUNAS[aba];
  const ags4 = AGS4_NO_FIM.exec(cabecalho)?.[1]?.toUpperCase();
  if (ags4) {
    const col = colunas.find((c) => c.ags4 === ags4);
    if (col) return col.chave;
  }
  const limpo = sem(cabecalho.replace(AGS4_NO_FIM, ""));
  return colunas.find((c) => sem(c.rotulo) === limpo || c.chave === limpo)?.chave ?? null;
}

type Celulas = Record<string, string>;

function celulasDaLinha(l: LinhaBruta, cache: Map<string, string | null>): Celulas {
  const out: Celulas = {};
  for (const [h, v] of Object.entries(l.valores)) {
    const ck = `${l.aba}|${h}`;
    let chave = cache.get(ck);
    if (chave === undefined) {
      chave = resolverChave(l.aba, h);
      cache.set(ck, chave);
    }
    const t = (v ?? "").trim();
    if (chave && t !== "" && out[chave] === undefined) out[chave] = t;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Leitores de valor
// ---------------------------------------------------------------------------

const rotuloDe = (aba: AbaPlanilha, chave: string): string => {
  const col = COLUNAS[aba].find((c) => c.chave === chave);
  return col ? `${col.rotulo} (${col.ags4})` : chave;
};

type Tabela = Record<string, string[]>;

function casar(valor: string, tabela: Tabela): string | null {
  const k = chaveEnum(valor);
  for (const [canonico, aliases] of Object.entries(tabela)) {
    if ([canonico, ...aliases].some((a) => chaveEnum(a) === k)) return canonico;
  }
  return null;
}
const simples = (valores: readonly string[]): Tabela => Object.fromEntries(valores.map((v) => [v, []]));

const TIPOS: Tabela = {
  spt: ["sp", "percussao"],
  trado: ["tr"],
  poco_inspecao: ["pi", "poco de inspecao", "poco"],
  pavimento: ["pp", "sondagem de pavimento"],
  rotativa: ["rt"],
  mista: ["mi"],
  dcp: ["pdl", "penetrometro dinamico", "cone dinamico"],
};
const LADOS: Tabela = {
  LD: ["direito", "direita"],
  LE: ["esquerdo", "esquerda"],
  eixo: [],
  canteiro: ["canteiro central"],
};
const DATUNS: Tabela = { sirgas2000: ["sirgas"], sad69: [], wgs84: [] };
const rotulada = (pares: Iterable<readonly [string, string]>): Tabela => Object.fromEntries([...pares].map(([k, r]) => [k, [r]]));
const ESTADOS: readonly (readonly [string, string])[] = [...ESTADOS_CAMADA.map((e) => [e.codigo, e.rotulo] as const), [ESTADO_OUTRO, "Outro"]];
const ENUMS: Record<string, Tabela> = {
  pav_pista: rotulada(Object.entries(TRECHO_PISTA_LABEL)),
  pav_tipo_pista: rotulada(Object.entries(SEGMENTO_TIPO_PISTA_LABEL)),
  pav_faixa: simples(PAV_FAIXAS),
  pav_sentido: simples(SENTIDOS_PAV),
  janela_defeitos: rotulada(DEFEITOS_CODIGOS.map((d) => [d, nomeDoDefeito(d) ?? d])),
  material_pavimento_cod: rotulada(MATERIAIS_PAVIMENTO.map((m) => [m.codigo, m.rotulo])),
  tipo_camada_outro: simples(TIPOS_CAMADA),
  estados_pavimento: rotulada(ESTADOS),
  estados_visuais: rotulada(ESTADOS.filter(([codigo]) => ESTADOS_VISUAIS.includes(codigo))),
  sistema: simples(["manual", "automatico"]),
  cota_origem: { levantamento_rn: [], arbitraria: [], boletim: ["cota do boletim", "do boletim"] },
  energia: simples(["normal", "intermediaria", "modificada"]),
  origem_dado: {
    concessao: ["concessão", "propria", "própria"],
    acervo_dnit: ["acervo DNIT", "DNIT", "projetos do DNIT", "projeto DNIT"],
    acervo_terceiro: ["acervo de terceiro", "terceiro", "terceiros"],
  },
  criterio_paralisacao: Object.fromEntries(CRITERIOS_PARALISACAO.map((c) => [c.valor, [c.rotulo]])),
  consistencia_compacidade: simples(CONSISTENCIAS.map((c) => c.valor)),
  origem: simples(["aterro", "transportado", "residual", "saprolito", "rocha_alterada", "rocha_sa", "pavimento"]),
  funcao_pavimento: simples(["revestimento", "base", "sub_base", "reforco", "subleito"]),
  metodo_avanco: simples(["TC", "TH", "lavagem"]),
  diametro: simples(["NX", "HX", "BX", "HQ", "NQ"]),
  grau_alteracao: simples(["A1", "A2", "A3", "A4"]),
  grau_fraturamento: simples(["F1", "F2", "F3", "F4", "F5"]),
  tipo_na: simples(["inicial", "24h", "outro"]),
};

function lerEnum(aba: AbaPlanilha, chave: string, valor: string, tabela: Tabela): string {
  const r = casar(valor, tabela);
  if (r === null) {
    const aceitos = Object.keys(tabela).join(", ");
    return falha("valor_invalido", `${rotuloDe(aba, chave)}: "${valor}" não é um valor aceito (${aceitos}).`);
  }
  return r;
}
const enumOpc = (aba: AbaPlanilha, chave: string, valor: string | undefined, tabela: Tabela = ENUMS[chave]) =>
  valor === undefined ? undefined : lerEnum(aba, chave, valor, tabela);

/** Vários valores numa célula, separados por ponto e vírgula. */
const listaOpc = (aba: AbaPlanilha, chave: string, valor: string | undefined) =>
  valor?.split(";").map((x) => x.trim()).filter(Boolean).map((x) => lerEnum(aba, chave, x, ENUMS[chave]));

function lerData(aba: AbaPlanilha, chave: string, valor: string | undefined): string | undefined {
  if (valor === undefined) return undefined;
  let iso: string | null = null;
  const a = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(valor);
  const b = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(valor);
  if (a) iso = `${a[1]}-${a[2]}-${a[3]}`;
  else if (b) iso = `${b[3]}-${b[2].padStart(2, "0")}-${b[1].padStart(2, "0")}`;
  const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
  if (!iso || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) {
    return falha("data_ilegivel", `${rotuloDe(aba, chave)}: data "${valor}" ilegível (use dd/mm/aaaa).`);
  }
  return iso;
}

function lerHora(aba: AbaPlanilha, chave: string, valor: string | undefined): string | undefined {
  if (valor === undefined) return undefined;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(valor);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    return falha("data_ilegivel", `${rotuloDe(aba, chave)}: hora "${valor}" ilegível (use HH:MM).`);
  }
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

function lerSimNaoCelula(aba: AbaPlanilha, chave: string, valor: string | undefined): boolean {
  if (valor === undefined) return false;
  const v = sem(valor);
  if (v === "sim") return true;
  if (v === "nao") return false;
  return falha("valor_invalido", `${rotuloDe(aba, chave)}: use Sim ou Não.`);
}

const NUMERICAS: Record<AbaPlanilha, string[]> = {
  LOCA: [
    "prof_programada_m", "prof_final_m", "revestimento_diam_mm", "revestimento_comp_m", "amostrador_de_mm",
    "amostrador_di_mm", "martelo_kg", "queda_cm", "diametro_trado_pol", "afastamento_m",
    "utm_e", "utm_n", "lat", "lng", "cota_boca_m", "janela_comprimento_cm", "janela_largura_cm",
  ],
  GEOL: ["prof_de_m", "prof_ate_m", "umidade_pct"],
  ISPT: ["prof_m", "golpes_1", "golpes_2", "golpes_3", "pen_1_cm", "pen_2_cm", "pen_3_cm"],
  WSTG: ["prof_na_m", "prof_furo_m"],
  CORE: ["prof_de_m", "prof_ate_m", "recuperacao_pct", "rqd_pct"],
  DPRB: ["prof_mm", "golpes"],
  LAB: [
    "p_2pol", "p_1pol", "p_3_4pol", "p_3_8pol", "p_n4", "p_n10", "p_n40", "p_n200", "ig",
    "dens_max_g_cm3", "umid_otima_pct", "isc_pct", "expansao_pct", "dens_in_situ_g_cm3", "umid_in_situ_pct", "gc_pct",
  ],
};
/** Colunas da LAB que trazem resultado: linha sem nenhuma delas não é ensaio. */
const RESULTADOS_LAB = [...NUMERICAS.LAB, "ll_pct", "ip_pct", "hrb"];

/** Obrigatórios vazios e números/km ilegíveis, na ordem das colunas. */
function validarBasico(aba: AbaPlanilha, v: Celulas): void {
  for (const col of COLUNAS[aba]) {
    if (col.obrigatoria && v[col.chave] === undefined) {
      falha("obrigatorio_ausente", `Campo obrigatório vazio: ${col.rotulo} (${col.ags4}).`);
    }
  }
  for (const chave of NUMERICAS[aba]) {
    if (v[chave] !== undefined && lerNumero(v[chave]) === null) {
      falha("numero_ilegivel", `${rotuloDe(aba, chave)}: "${v[chave]}" não é um número (use vírgula decimal).`);
    }
  }
  for (const chave of aba === "LOCA" ? ["km", "km_snv"] : []) {
    if (v[chave] !== undefined && lerKm(v[chave]) === null) {
      falha("km_ilegivel", `${rotuloDe(aba, chave)}: "${v[chave]}" ilegível (use 56+300 ou 56,3).`);
    }
  }
}

interface IssueZod {
  path: PropertyKey[];
  message: string;
}

function validarComZod<T>(aba: AbaPlanilha, schema: { safeParse(i: unknown): { success: boolean; data?: unknown; error?: { issues: IssueZod[] } } }, entrada: unknown): T {
  const r = schema.safeParse(entrada);
  if (!r.success) {
    const issue = r.error!.issues[0];
    const chave = [...issue.path].reverse().find((p) => typeof p === "string" && COLUNAS[aba].some((c) => c.chave === p));
    return falha("valor_invalido", chave ? `${rotuloDe(aba, String(chave))}: ${issue.message}` : issue.message);
  }
  return r.data as T;
}

// ---------------------------------------------------------------------------
// LOCA
// ---------------------------------------------------------------------------

function montarPosicao(v: Celulas, tipo: TipoSondagem): Record<string, unknown> {
  const rodovia = v.rodovia !== undefined ? lerRodovia(v.rodovia) : null;
  if (v.rodovia !== undefined && !rodovia) {
    falha("valor_invalido", `${rotuloDe("LOCA", "rodovia")}: "${v.rodovia}" fora do formato BR-116/BA.`);
  }
  const base = {
    rodovia: rodovia?.rodovia,
    km: v.km,
    // Por coordenada, o lado escrito só vale na janela (mesma regra do formulário).
    ...(tipo === "pavimento" && { lado: enumOpc("LOCA", "lado", v.lado, LADOS) }),
  };

  if (v.utm_e !== undefined || v.utm_n !== undefined) {
    if (v.utm_e === undefined || v.utm_n === undefined) {
      return falha("obrigatorio_ausente", "Informe UTM leste e UTM norte juntos.");
    }
    const e = lerNumero(v.utm_e) as number;
    const n = lerNumero(v.utm_n) as number;
    const f = (x: number) => x.toLocaleString("pt-BR");
    if (e < UTM_E_MIN || e > UTM_E_MAX) {
      falha("utm_fora_da_faixa", `UTM leste ${v.utm_e} fora da faixa plausível (${f(UTM_E_MIN)} a ${f(UTM_E_MAX)} m): a vírgula decimal pode ter sido perdida.`);
    }
    if (n < UTM_N_MIN || n > UTM_N_MAX) {
      falha("utm_fora_da_faixa", `UTM norte ${v.utm_n} fora da faixa plausível (${f(UTM_N_MIN)} a ${f(UTM_N_MAX)} m): a vírgula decimal pode ter sido perdida.`);
    }
    if (v.utm_fuso === undefined || v.datum === undefined) {
      falha("fuso_ausente", "Coordenada UTM sem zona (fuso) ou sem datum: informe os dois.");
    }
    const fuso = /^(\d{1,2})\s*[A-Za-z]?$/.exec(v.utm_fuso)?.[1];
    if (fuso === undefined) falha("valor_invalido", `${rotuloDe("LOCA", "utm_fuso")}: "${v.utm_fuso}" ilegível (ex.: 23).`);
    if (Number(fuso) < FUSO_MIN || Number(fuso) > FUSO_MAX) {
      falha("utm_fora_da_faixa", `Zona UTM ${fuso} fora da faixa ${FUSO_MIN} a ${FUSO_MAX}.`);
    }
    return { modo: "utm", utm_e: v.utm_e, utm_n: v.utm_n, utm_fuso: fuso, datum: lerEnum("LOCA", "datum", v.datum, DATUNS), ...base };
  }
  if (v.lat !== undefined || v.lng !== undefined) {
    if (v.lat === undefined || v.lng === undefined) return falha("obrigatorio_ausente", "Informe latitude e longitude juntas.");
    return { modo: "latlng", lat: v.lat, lng: v.lng, ...base };
  }
  if (v.km !== undefined) {
    if (!rodovia) return falha("obrigatorio_ausente", "Km informado sem rodovia (ex.: BR-116/BA).");
    return {
      modo: "km",
      rodovia: rodovia.rodovia,
      km: v.km,
      lado: enumOpc("LOCA", "lado", v.lado, LADOS),
      afastamento_m: v.afastamento_m,
    };
  }
  return falha("obrigatorio_ausente", "Informe a posição: km com rodovia, coordenada UTM (com zona e datum) ou latitude/longitude.");
}

interface EntradaLoca {
  linha: number;
  codigo: string;
  tipo?: TipoSondagem;
  form?: SondagemForm;
}

const CAMPOS_JANELA = [
  "pav_pista", "pav_tipo_pista", "pav_faixa", "pav_sentido", "janela_comprimento_cm", "janela_largura_cm", "janela_defeitos",
] as const;

/** Campos da janela. Coluna fora da planilha fica fora do resultado: na atualização, o valor gravado não é apagado. */
function lerJanela(v: Celulas, tipo: TipoSondagem | null, colunas: ReadonlySet<string>): Record<string, unknown> {
  if (tipo !== "pavimento") {
    const usado = CAMPOS_JANELA.find((c) => v[c] !== undefined);
    if (usado) falha("valor_invalido", `${rotuloDe("LOCA", usado)}: só vale para janela de pavimento (tipo PP).`);
    return {};
  }
  const { pav_pista, pav_tipo_pista, pav_faixa, pav_sentido, janela_defeitos } = v;
  const lidos: Record<string, unknown> = {
    pav_pista: enumOpc("LOCA", "pav_pista", pav_pista),
    pav_tipo_pista: enumOpc("LOCA", "pav_tipo_pista", pav_tipo_pista),
    pav_faixa: enumOpc("LOCA", "pav_faixa", pav_faixa),
    pav_sentido: enumOpc("LOCA", "pav_sentido", pav_sentido),
    janela_comprimento_cm: v.janela_comprimento_cm,
    janela_largura_cm: v.janela_largura_cm,
    janela_defeitos: listaOpc("LOCA", "janela_defeitos", janela_defeitos),
  };
  return Object.fromEntries(Object.entries(lidos).filter(([c]) => colunas.has(c)));
}

function lerLoca(v: Celulas, colunas: ReadonlySet<string>): { form: SondagemForm; tipo: TipoSondagem } {
  validarBasico("LOCA", v);
  if (PREFIXO_EXEMPLO.test(v.codigo)) {
    falha("linha_exemplo", `"${v.codigo}" é uma linha de exemplo do modelo: apague-a ou troque o código.`);
  }
  const tipo = casar(v.tipo, TIPOS) as TipoSondagem | null;
  if (!tipo && /testemunho/i.test(String(v.tipo))) {
    falha("tipo_invalido", "O testemunho de pavimento não entra pela planilha: ele se cadastra pela tela, com o código da etiqueta.");
  }
  if (!tipo) {
    const aceitos = TIPOS_SONDAGEM.filter((t) => t !== "testemunho").join(", ");
    falha("tipo_invalido", `Tipo "${v.tipo}" desconhecido (aceitos: SP, TR, PI, PP, RT, MI ou ${aceitos}).`);
  }

  const data_inicio = lerData("LOCA", "data_inicio", v.data_inicio);
  const data_fim = lerData("LOCA", "data_fim", v.data_fim);
  const data_documento = lerData("LOCA", "data_documento", v.data_documento);
  const posicao = montarPosicao(v, tipo as TipoSondagem);

  const form = validarComZod<SondagemForm>("LOCA", SONDAGEM_FORM_SCHEMA, {
    codigo: v.codigo,
    tipo,
    finalidade: v.finalidade,
    executora: v.executora,
    laboratorio: v.laboratorio,
    responsavel_tecnico: v.responsavel_tecnico,
    crea: v.crea,
    art: v.art,
    sondador: v.sondador,
    documento_numero: v.documento_numero,
    documento_revisao: v.documento_revisao,
    os_contrato: v.os_contrato,
    data_inicio,
    data_fim,
    prof_programada_m: v.prof_programada_m,
    prof_final_m: v.prof_final_m,
    criterio_paralisacao: enumOpc("LOCA", "criterio_paralisacao", v.criterio_paralisacao),
    paralisacao_obs: v.paralisacao_obs,
    revestimento_diam_mm: v.revestimento_diam_mm,
    revestimento_comp_m: v.revestimento_comp_m,
    amostrador_de_mm: v.amostrador_de_mm,
    amostrador_di_mm: v.amostrador_di_mm,
    martelo_kg: v.martelo_kg,
    queda_cm: v.queda_cm,
    sistema: enumOpc("LOCA", "sistema", v.sistema),
    diametro_trado_pol: v.diametro_trado_pol,
    posicao,
    cota_boca_m: v.cota_boca_m,
    cota_origem: enumOpc("LOCA", "cota_origem", v.cota_origem),
    estaca: v.estaca,
    estaqueamento: v.estaqueamento,
    km_snv: v.km_snv,
    km_estimado: lerSimNaoCelula("LOCA", "km_estimado", v.km_estimado),
    datum_inferido: lerSimNaoCelula("LOCA", "datum_inferido", v.datum_inferido),
    origem_dado: enumOpc("LOCA", "origem_dado", v.origem_dado),
    origem_ref: v.origem_ref,
    data_documento,
    observacao: v.observacao,
    ...lerJanela(v, tipo, colunas),
  });
  return { form, tipo };
}

// ---------------------------------------------------------------------------
// Filhas
// ---------------------------------------------------------------------------

function lerCamada(v: Celulas, tipo?: TipoSondagem): CamadaForm {
  validarBasico("GEOL", v);
  if (tipo && tipo !== "pavimento" && tipo !== "poco_inspecao") {
    const usado = CAMPOS_NOVOS_CAMADA.find((c) => v[c] !== undefined);
    if (usado) falha("valor_invalido", `${rotuloDe("GEOL", usado)}: só vale para furo de pavimento (PP) ou poço de inspeção (PI).`);
  }
  return validarComZod<CamadaForm>("GEOL", CAMADA_FORM_SCHEMA, {
    prof_de_m: v.prof_de_m,
    prof_ate_m: v.prof_ate_m,
    descricao: v.descricao,
    cor: v.cor,
    consistencia_compacidade: enumOpc("GEOL", "consistencia_compacidade", v.consistencia_compacidade),
    origem: enumOpc("GEOL", "origem", v.origem),
    funcao_pavimento: enumOpc("GEOL", "funcao_pavimento", v.funcao_pavimento),
    material_pavimento: v.material_pavimento,
    material_pavimento_cod: enumOpc("GEOL", "material_pavimento_cod", v.material_pavimento_cod),
    tipo_camada_outro: enumOpc("GEOL", "tipo_camada_outro", v.tipo_camada_outro),
    estados_pavimento: listaOpc("GEOL", "estados_pavimento", v.estados_pavimento),
    estado_outro_texto: v.estado_outro_texto,
    estados_visuais: listaOpc("GEOL", "estados_visuais", v.estados_visuais),
    lente: lerSimNaoCelula("GEOL", "lente", v.lente),
    amostra_codigo: v.amostra_codigo,
    hrb: v.hrb,
    sucs: v.sucs,
    mct: v.mct,
    umidade_pct: v.umidade_pct,
    observacao: v.observacao,
  });
}

function lerSpt(v: Celulas): SptForm {
  validarBasico("ISPT", v);
  for (const i of [1, 2, 3]) {
    const g = v[`golpes_${i}`];
    if (g !== undefined) {
      const n = lerNumero(g) as number;
      if (n < 0 || !Number.isInteger(n)) {
        falha("spt_penetracao_invalida", `${rotuloDe("ISPT", `golpes_${i}`)}: golpes devem ser inteiros ≥ 0 (veio "${g}").`);
      }
    }
    const p = v[`pen_${i}_cm`];
    if (p !== undefined) {
      const n = lerNumero(p) as number;
      if (n < 0 || n > 15) {
        falha("spt_penetracao_invalida", `${rotuloDe("ISPT", `pen_${i}_cm`)}: penetração de ${p} cm fora de 0 a 15 cm.`);
      }
    }
  }
  return validarComZod<SptForm>("ISPT", SPT_FORM_SCHEMA, {
    prof_m: v.prof_m,
    golpes_1: v.golpes_1,
    golpes_2: v.golpes_2,
    golpes_3: v.golpes_3,
    pen_1_cm: v.pen_1_cm,
    pen_2_cm: v.pen_2_cm,
    pen_3_cm: v.pen_3_cm,
    amostra_codigo: v.amostra_codigo,
    metodo_avanco: enumOpc("ISPT", "metodo_avanco", v.metodo_avanco),
  });
}

function lerNa(v: Celulas): NaForm {
  validarBasico("WSTG", v);
  return validarComZod<NaForm>("WSTG", NA_FORM_SCHEMA, {
    tipo: lerEnum("WSTG", "tipo", v.tipo, ENUMS.tipo_na),
    data: lerData("WSTG", "data", v.data),
    hora: lerHora("WSTG", "hora", v.hora),
    nao_encontrado: lerSimNaoCelula("WSTG", "nao_encontrado", v.nao_encontrado),
    prof_na_m: v.prof_na_m,
    prof_furo_m: v.prof_furo_m,
  });
}

function lerManobra(v: Celulas): ManobraForm {
  validarBasico("CORE", v);
  return validarComZod<ManobraForm>("CORE", MANOBRA_FORM_SCHEMA, {
    prof_de_m: v.prof_de_m,
    prof_ate_m: v.prof_ate_m,
    diametro: enumOpc("CORE", "diametro", v.diametro),
    recuperacao_pct: v.recuperacao_pct,
    rqd_pct: v.rqd_pct,
    grau_alteracao: enumOpc("CORE", "grau_alteracao", v.grau_alteracao),
    grau_fraturamento: enumOpc("CORE", "grau_fraturamento", v.grau_fraturamento),
    observacao: v.observacao,
  });
}

function lerDcp(v: Celulas): DcpForm {
  validarBasico("DPRB", v);
  return validarComZod<DcpForm>("DPRB", DCP_FORM_SCHEMA, { prof_mm: v.prof_mm, golpes: v.golpes });
}

/** "99,2%" → "99,2": o boletim costuma imprimir o GC e as umidades com o sinal. */
const semPorcento = (v: Celulas): Celulas =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.replace(/\s*%$/, "")]));

function lerLab(bruto: Celulas): LabForm {
  const v = semPorcento(bruto);
  validarBasico("LAB", v);
  if (!RESULTADOS_LAB.some((k) => v[k] !== undefined)) {
    falha("obrigatorio_ausente", `Amostra "${v.amostra_codigo}" sem nenhum resultado de laboratório.`);
  }
  return validarComZod<LabForm>("LAB", LAB_FORM_SCHEMA, {
    ...v,
    data_ensaio: lerData("LAB", "data_ensaio", v.data_ensaio),
    energia: enumOpc("LAB", "energia", v.energia),
  });
}

const ABA_DO_TIPO = { ISPT: "spt", WSTG: "na", CORE: "manobras", DPRB: "dcp" } as const;
const ROTULO_ABA_DO_TIPO = {
  ISPT: "SPT", WSTG: "nível d'água", CORE: "manobras de rotativa", DPRB: "penetrômetro dinâmico (DCP)",
} as const;

// ---------------------------------------------------------------------------
// Orquestração
// ---------------------------------------------------------------------------

const linhaVazia = (l: LinhaBruta) => Object.values(l.valores).every((x) => (x ?? "").trim() === "");

interface FilhasDoFuro {
  camadas: { l: LinhaBruta; f: CamadaForm; un?: string }[];
  spt: { l: LinhaBruta; f: SptForm }[];
  na: NaForm[];
  manobras: ManobraForm[];
  dcp: { l: LinhaBruta; f: DcpForm }[];
  lab: { l: LinhaBruta; f: LabForm }[];
}

export function lerPlanilhaSondagens(linhas: LinhaBruta[], opcoes: OpcoesLeitura = {}): ResultadoLeitura {
  const problemas: ProblemaImport[] = [];
  const add = (p: ProblemaImport) => problemas.push(p);
  const porAba = new Map<AbaPlanilha, LinhaBruta[]>(ABAS_PLANILHA.map((a) => [a, []]));
  for (const l of linhas) if (!linhaVazia(l)) porAba.get(l.aba)?.push(l);
  const locaRows = porAba.get("LOCA")!;

  // Cabeçalho: coluna obrigatória ausente invalida a aba (e, com ela, o arquivo).
  let cabecalhoRuim = false;
  const colunasDaAba = new Map<AbaPlanilha, ReadonlySet<string>>();
  for (const aba of ABAS_PLANILHA) {
    const rows = porAba.get(aba)!;
    if (rows.length === 0) continue;
    const presentes = new Set<string>();
    for (const h of new Set(rows.flatMap((r) => Object.keys(r.valores)))) {
      const chave = resolverChave(aba, h);
      if (chave) presentes.add(chave);
    }
    colunasDaAba.set(aba, presentes);
    for (const col of COLUNAS[aba].filter((c) => c.obrigatoria && !presentes.has(c.chave))) {
      cabecalhoRuim = true;
      add({ aba, linha: 1, nivel: "erro", codigo: "coluna_ausente", mensagem: `Coluna obrigatória ausente no cabeçalho: ${col.rotulo} (${col.ags4}).` });
    }
  }
  if (cabecalhoRuim) return { furos: [], problemas, furosNoArquivo: locaRows.length, linhasSemFuro: 0 };

  const cache = new Map<string, string | null>();
  const celulas = new Map<LinhaBruta, Celulas>();
  const cel = (l: LinhaBruta) => {
    let c = celulas.get(l);
    if (!c) celulas.set(l, (c = celulasDaLinha(l, cache)));
    return c;
  };

  // Catálogo de unidades (chave sem separadores → código canônico).
  const catalogo = opcoes.unidades ? new Map([...opcoes.unidades].map((u) => [chaveEnum(u), u])) : null;

  // --- LOCA ---
  const linhasDoCodigo = new Map<string, number[]>();
  for (const l of locaRows) {
    const cod = cel(l).codigo;
    if (cod !== undefined) linhasDoCodigo.set(cod, [...(linhasDoCodigo.get(cod) ?? []), l.linha]);
  }
  const entradas = new Map<string, EntradaLoca>();
  for (const l of locaRows) {
    const v = cel(l);
    const codigo = v.codigo;
    try {
      if (codigo !== undefined && linhasDoCodigo.get(codigo)!.length > 1) {
        falha("duplicado", `Código "${codigo}" repetido na aba LOCA (linhas ${linhasDoCodigo.get(codigo)!.join(", ")}): nenhuma das linhas é importada.`);
      }
      const { form, tipo } = lerLoca(v, colunasDaAba.get("LOCA")!);
      entradas.set(codigo, { linha: l.linha, codigo, tipo, form });
    } catch (e) {
      if (!(e instanceof ErroLinha)) throw e;
      add({ aba: "LOCA", linha: l.linha, furo: codigo, nivel: "erro", codigo: e.codigo, mensagem: e.message });
      if (codigo !== undefined && !entradas.has(codigo)) {
        // Tipo legível mesmo com a linha em erro: permite checar a compatibilidade das filhas.
        const tipo = v.tipo !== undefined ? (casar(v.tipo, TIPOS) as TipoSondagem | null) : null;
        entradas.set(codigo, { linha: l.linha, codigo, tipo: tipo ?? undefined });
      }
    }
  }

  // --- Filhas ---
  const filhas = new Map<string, FilhasDoFuro>();
  const doFuro = (cod: string) => {
    let r = filhas.get(cod);
    if (!r) filhas.set(cod, (r = { camadas: [], spt: [], na: [], manobras: [], dcp: [], lab: [] }));
    return r;
  };
  const codigosSemFuro = new Map<string, Set<AbaPlanilha>>();
  /** Furo → 1ª linha e profundidades dos ensaios SPT com incremento sem penetração (um aviso por furo). */
  const sptIncompletos = new Map<string, { linha: number; profs: string[] }>();
  let linhasSemFuro = 0;
  for (const aba of ["GEOL", "ISPT", "WSTG", "CORE", "DPRB", "LAB"] as const) {
    for (const l of porAba.get(aba)!) {
      const v = cel(l);
      const furo = v.furo;
      try {
        if (furo === undefined) return falhaSemFuro();
        if (!linhasDoCodigo.has(furo)) {
          linhasSemFuro++;
          codigosSemFuro.set(furo, (codigosSemFuro.get(furo) ?? new Set()).add(aba));
          falha("furo_inexistente", `Furo "${furo}" não existe na aba LOCA: inclua-o na LOCA (o arquivo precisa ser completo).`);
        }
        const tipo = entradas.get(furo)?.tipo;
        if (aba !== "GEOL" && aba !== "LAB" && tipo && !abasPorTipo(tipo).includes(ABA_DO_TIPO[aba])) {
          falha("aba_incompativel", `Furo "${furo}" é do tipo ${tipo}, que não tem dados de ${ROTULO_ABA_DO_TIPO[aba]}.`);
        }
        const dest = doFuro(furo);
        if (aba === "GEOL") {
          const f = lerCamada(v, tipo);
          let un: string | undefined;
          if (v.unidade !== undefined) {
            if (!catalogo) un = v.unidade;
            else {
              un = catalogo.get(chaveEnum(v.unidade));
              if (!un) {
                add({
                  aba, linha: l.linha, furo, nivel: "aviso", codigo: "unidade_desconhecida",
                  mensagem: `Unidade "${v.unidade}" não está no catálogo da concessão: a camada entra como "não classificada".`,
                });
              }
            }
          }
          dest.camadas.push({ l, f, un });
        } else if (aba === "ISPT") {
          dest.spt.push({ l, f: lerSpt(v) });
          if (sptIncrementoIncompleto(v)) {
            const x = sptIncompletos.get(furo) ?? { linha: l.linha, profs: [] as string[] };
            x.profs.push(v.prof_m ?? "?");
            sptIncompletos.set(furo, x);
          }
        }
        else if (aba === "WSTG") dest.na.push(lerNa(v));
        else if (aba === "CORE") dest.manobras.push(lerManobra(v));
        else if (aba === "DPRB") dest.dcp.push({ l, f: lerDcp(v) });
        else dest.lab.push({ l, f: lerLab(v) });
      } catch (e) {
        if (!(e instanceof ErroLinha)) throw e;
        add({ aba, linha: l.linha, furo, nivel: "erro", codigo: e.codigo, mensagem: e.message });
      }
    }
  }

  for (const [furo, { linha, profs }] of sptIncompletos) {
    const lista = profs.slice(0, 5).join(", ") + (profs.length > 5 ? ` e mais ${profs.length - 5}` : "");
    add({
      aba: "ISPT", linha, furo, nivel: "aviso", codigo: "spt_incremento_incompleto",
      mensagem: `Furo "${furo}": incremento com golpes mas sem penetração, em linha com outro incremento de penetração diferente de 15 cm (profundidades: ${lista} m). O vazio vale 15 cm e pode fabricar um N-SPT. Se o incremento foi incompleto (impenetrável), informe a penetração real.`,
    });
  }

  // --- Código de filha quase igual ao de um furo da LOCA: na atualização, a lista parcial
  // substituiria a salva, então o furo da LOCA sai da importação ---
  const jaMarcados = new Set<string>();
  for (const [orfao, abas] of codigosSemFuro) {
    for (const e of entradas.values()) {
      if (jaMarcados.has(e.codigo) || !codigosParecidos(orfao, e.codigo)) continue;
      jaMarcados.add(e.codigo);
      add({
        aba: "LOCA", linha: e.linha, furo: e.codigo, nivel: "erro", codigo: "codigo_parecido",
        mensagem: `Provável erro de digitação do código: linhas de ${[...abas].join("/")} usam "${orfao}" e a LOCA tem "${e.codigo}"; a importação truncaria as camadas e ensaios de ${e.codigo}. Corrija o código na planilha.`,
      });
    }
  }

  // --- Checagens por furo (camadas sobrepostas, SPT repetido) ---
  for (const [cod, f] of filhas) {
    const sobreposta = verificarCamadas(
      f.camadas.map((c) => ({ profDe: c.f.prof_de_m, profAte: c.f.prof_ate_m })),
      0
    ).find((p) => p.tipo === "sobreposicao");
    if (sobreposta) {
      const alvo = f.camadas.find((c) => c.f.prof_de_m === sobreposta.de) ?? f.camadas[0];
      add({
        aba: "GEOL", linha: alvo.l.linha, furo: cod, nivel: "erro", codigo: "camada_sobreposta",
        mensagem: `Camadas sobrepostas no furo "${cod}": ${formatDecimal(sobreposta.de, 2)}–${formatDecimal(sobreposta.ate, 2)} m.`,
      });
    }
    const vistas = new Set<number>();
    for (const s of f.spt) {
      if (vistas.has(s.f.prof_m)) {
        add({
          aba: "ISPT", linha: s.l.linha, furo: cod, nivel: "erro", codigo: "duplicado",
          mensagem: `Profundidade ${formatDecimal(s.f.prof_m, 2)} m repetida no SPT do furo "${cod}".`,
        });
      }
      vistas.add(s.f.prof_m);
    }
    checarDcpELab(cod, f, add);
  }

  // --- Km genérico: o mesmo km (mesma rodovia) em muitos furos, com qualquer coordenada ---
  const grupos = new Map<string, EntradaLoca[]>();
  for (const e of entradas.values()) {
    const p = e.form?.posicao;
    if (!p || p.km === undefined) continue;
    const chave = `${p.rodovia ?? ""}|${p.km}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), e]);
  }
  for (const g of grupos.values()) {
    if (g.length <= LIMITE_KM_GENERICO) continue;
    const codigos = g.map((e) => e.codigo);
    const lista = codigos.slice(0, 10).join(", ") + (codigos.length > 10 ? ` e mais ${codigos.length - 10}` : "");
    add({
      aba: "LOCA", linha: g[0].linha, furo: g[0].codigo, nivel: "aviso", codigo: "km_generico",
      mensagem: `${g.length} furos com o mesmo km (${formatDecimal(g[0].form!.posicao.km as number, 3)}): km genérico? Confira com o boletim. Furos: ${lista}.`,
    });
  }

  // --- Km sem malha: o salvar recusaria o furo posicionado por km (por UTM/lat-lng só avisa) ---
  if (opcoes.kmsSemMalha?.size) {
    for (const e of entradas.values()) {
      const p = e.form?.posicao;
      if (p?.modo !== "km" || !opcoes.kmsSemMalha.has(chaveKm(p.rodovia, p.km))) continue;
      add({
        aba: "LOCA", linha: e.linha, furo: e.codigo, nivel: "erro", codigo: "km_sem_malha",
        mensagem: `${MENSAGEM_KM_SEM_MALHA} (${p.rodovia}, km ${formatDecimal(p.km, 3)}): cadastre a malha da concessão antes de importar este furo.`,
      });
    }
  }

  // --- Data de execução improvável (fora de 1990..hoje+1 ano): só avisa, o furo entra ---
  const limiteMax = new Date((opcoes.hoje ?? new Date()).getTime() + 366 * 86_400_000).toISOString().slice(0, 10);
  for (const e of entradas.values()) {
    for (const [campo, d] of [["data_inicio", e.form?.data_inicio], ["data_fim", e.form?.data_fim]] as const) {
      if (!d || (d >= "1990-01-01" && d <= limiteMax)) continue;
      add({
        aba: "LOCA", linha: e.linha, furo: e.codigo, nivel: "aviso", codigo: "data_improvavel",
        mensagem: `${campo === "data_inicio" ? "Data de início" : "Data de fim"} ${d.split("-").reverse().join("/")} parece improvável (esperado entre 1990 e daqui a um ano): confira a planilha.`,
      });
    }
  }

  // --- Resultado: furo com qualquer erro (pai ou filha) sai inteiro ---
  const comErro = new Set(problemas.filter((p) => p.nivel === "erro" && p.furo !== undefined).map((p) => p.furo!));
  const colunasGeol = colunasDaAba.get("GEOL");
  const manterCamada = colunasGeol ? GRUPOS_NOVOS_CAMADA.filter(([principal]) => !colunasGeol.has(principal)).flat() : [];
  const furos: FuroImport[] = [];
  for (const e of entradas.values()) {
    if (!e.form || comErro.has(e.codigo)) continue;
    const f = filhas.get(e.codigo);
    furos.push({
      codigo: e.codigo,
      loca: e.form,
      camadas: f?.camadas.map((c) => c.f) ?? [],
      unidadeCodigos: f?.camadas.map((c) => c.un) ?? [],
      manterCamada,
      spt: f?.spt.map((s) => s.f) ?? [],
      na: f?.na ?? [],
      manobras: f?.manobras ?? [],
      dcp: f?.dcp.map((d) => d.f) ?? [],
      lab: f?.lab.map((x) => x.f) ?? [],
    });
  }
  problemas.sort((a, b) => ABAS_PLANILHA.indexOf(a.aba) - ABAS_PLANILHA.indexOf(b.aba) || a.linha - b.linha);
  return { furos, problemas, furosNoArquivo: locaRows.length, linhasSemFuro };
}

/** DCP com penetração repetida; LAB com amostra repetida ou sem camada correspondente no furo. */
function checarDcpELab(cod: string, f: FilhasDoFuro, add: (p: ProblemaImport) => void): void {
  const profs = new Set<number>();
  for (const d of f.dcp) {
    if (profs.has(d.f.prof_mm)) {
      add({
        aba: "DPRB", linha: d.l.linha, furo: cod, nivel: "erro", codigo: "duplicado",
        mensagem: `Penetração ${formatDecimal(d.f.prof_mm, 1)} mm repetida no DCP do furo "${cod}".`,
      });
    }
    profs.add(d.f.prof_mm);
  }
  const amostrasDasCamadas = new Set(f.camadas.map((c) => c.f.amostra_codigo).filter(Boolean));
  const vistas = new Set<string>();
  for (const x of f.lab) {
    const a = x.f.amostra_codigo;
    if (vistas.has(a)) {
      add({ aba: "LAB", linha: x.l.linha, furo: cod, nivel: "erro", codigo: "duplicado", mensagem: `Amostra "${a}" repetida na aba LAB.` });
    } else if (!amostrasDasCamadas.has(a)) {
      add({
        aba: "LAB", linha: x.l.linha, furo: cod, nivel: "erro", codigo: "amostra_inexistente",
        mensagem: `Amostra "${a}" não está em nenhuma camada do furo "${cod}" (coluna Amostra da aba GEOL).`,
      });
    }
    vistas.add(a);
  }
}

function falhaSemFuro(): never {
  return falha("obrigatorio_ausente", "Campo obrigatório vazio: Furo (LOCA_ID).");
}
