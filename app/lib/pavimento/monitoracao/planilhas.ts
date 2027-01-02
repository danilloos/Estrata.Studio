import { serialParaData, type AbaXlsx, type LinhaXlsx, type ValorXlsx } from "@/lib/planilha/ler_xlsx";
import { COLUNAS_MONITORACAO } from "./colunas";
import {
  PARAMETROS,
  PISTAS,
  SENTIDOS,
  normalizarRodovia,
  type Formato,
  type LeituraLida,
  type LeituraPlanilha,
  type Parametro,
  type Pista,
  type ProblemaLinha,
  type Sentido,
} from "./schema";

/**
 * Leitura das planilhas de monitoração do pavimento (IRI, ATR, FWD e modelo padrão).
 * Só lê e normaliza: não toca banco nem tela. Linha com problema não vira leitura; cada linha dá no máximo um problema.
 * As colunas abaixo contam a partir de 0 e as linhas são as da planilha (a partir de 1).
 */

/** Maior extensão de um segmento, em km. */
const EXTENSAO_MAXIMA_KM = 1.1;
/** Faixa do Brasil (graus); ponto fora dela ou com lat/lon trocadas é recusado. */
const LAT_MIN = -34;
const LAT_MAX = 6;
const LON_MIN = -74;
const LON_MAX = -34;

/** Erro de uma linha: sobe até o laço da aba, que o anota em `problemas`. */
class Falha extends Error {}

type Celulas = Record<string, ValorXlsx | undefined>;

// ---------------------------------------------------------------------------
// Células
// ---------------------------------------------------------------------------

const cel = (l: LinhaXlsx | undefined, col: number): ValorXlsx | undefined => l?.celulas.get(col + 1);

const vazio = (v: ValorXlsx | undefined): boolean => v == null || (typeof v === "string" && v.trim() === "");

function texto(v: ValorXlsx | undefined): string | null {
  if (vazio(v)) return null;
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
}

/** Número de célula: vazia → null; texto com vírgula decimal vale; o que não for número → NaN. */
function numero(v: ValorXlsx | undefined): number | null {
  if (vazio(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string") {
    const t = v.trim().replace(",", ".");
    return /^[-+]?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }
  return NaN;
}

/** Km de rodovia: número, ou "56+300" (km + 3 dígitos de metros) = 56,3. Outra coisa → NaN. */
function numeroKm(v: ValorXlsx | undefined): number | null {
  const estaca = typeof v === "string" ? /^(\d+)\s*\+\s*(\d{3})$/.exec(v.trim()) : null;
  return estaca ? Number(estaca[1]) + Number(estaca[2]) / 1000 : numero(v);
}

const arredonda = (n: number, casas: number): number => {
  const f = 10 ** casas;
  return Math.round(n * f) / f;
};

function isoDeData(d: Date): string | null {
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1900 ? null : d.toISOString().slice(0, 10);
}

/** Data da medição (Date, número serial, AAAA-MM-DD ou DD/MM/AAAA) como AAAA-MM-DD; ausente ou inválida → null. */
function dataIso(v: ValorXlsx | undefined): string | null {
  if (vazio(v)) return null;
  if (v instanceof Date) return isoDeData(v);
  if (typeof v === "number") return isoDeData(serialParaData(v, false));
  if (typeof v !== "string") return null;
  const t = v.trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  const m = br ? [br[3], br[2], br[1]] : /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)?.slice(1);
  if (!m) return null;
  const iso = isoDeData(new Date(Date.UTC(Number(m[0]), Number(m[1]) - 1, Number(m[2]))));
  return iso === m.join("-") ? iso : null;
}

/** Linha sem km só pode ser pulada se também não tiver valor nem coordenada (observação solta não conta). */
const semDados = (...celulas: (ValorXlsx | undefined)[]): boolean => celulas.every(vazio);

const semAcento = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "");

// ---------------------------------------------------------------------------
// Campos de identificação
// ---------------------------------------------------------------------------

/** "br-999 / ba" → { rodovia: "BR-999", uf: "BA" }. */
function rodoviaEUf(v: ValorXlsx | undefined): { rodovia: string; uf: string } | null {
  const t = texto(v);
  const m = t ? /^(.+)\/\s*([A-Za-z]{2})$/.exec(t.trim()) : null;
  const rodovia = m ? normalizarRodovia(m[1]) : "";
  return m && rodovia ? { rodovia, uf: m[2].toUpperCase() } : null;
}

const sentidoDe = (v: ValorXlsx | undefined): Sentido | null => {
  const t = texto(v)?.toLowerCase();
  return SENTIDOS.find((s) => s === t) ?? null;
};

const faixaDe = (v: ValorXlsx | undefined): string | null => texto(v)?.replace(/\s+/g, "").toUpperCase() || null;

/** Marginal só se o texto disser; norte/sul não mudam nada. */
const pistaDoTexto = (v: ValorXlsx | undefined): Pista => (/marginal/i.test(texto(v) ?? "") ? "marginal" : "principal");

// ---------------------------------------------------------------------------
// Montagem de uma leitura (validações comuns)
// ---------------------------------------------------------------------------

interface Campos {
  rodovia: string;
  uf: string;
  sentido: Sentido;
  pista: Pista;
  faixa: string;
  kmIni: ValorXlsx | undefined;
  kmFim: ValorXlsx | undefined;
  lat: ValorXlsx | undefined;
  lon: ValorXlsx | undefined;
  parametro: Parametro;
  valor: ValorXlsx | undefined;
  detalhe: Celulas;
  medidoEm: string | null;
  observacao: ValorXlsx | undefined;
}

function montar(aba: string, linha: number, c: Campos): LeituraLida {
  const kmIni = numeroKm(c.kmIni);
  const kmFim = numeroKm(c.kmFim);
  if (kmIni === null || Number.isNaN(kmIni)) throw new Falha("km inicial ausente ou inválido");
  if (kmFim === null || Number.isNaN(kmFim)) throw new Falha("km final ausente ou inválido");
  const ini = arredonda(kmIni, 3);
  const fim = arredonda(kmFim, 3);
  if (arredonda(Math.abs(fim - ini), 3) > EXTENSAO_MAXIMA_KM) throw new Falha(`extensão maior que ${EXTENSAO_MAXIMA_KM} km`);

  const lat = numero(c.lat);
  const lon = numero(c.lon);
  if (Number.isNaN(lat) || Number.isNaN(lon)) throw new Falha("coordenada inválida");
  if ((lat === null) !== (lon === null)) throw new Falha("coordenada incompleta (falta latitude ou longitude)");
  if (lat !== null && lon !== null && (lat < LAT_MIN || lat > LAT_MAX || lon < LON_MIN || lon > LON_MAX)) {
    throw new Falha("coordenada fora do Brasil ou com latitude e longitude trocadas");
  }

  const v = numero(c.valor);
  if (Number.isNaN(v)) throw new Falha("valor inválido");
  if (v !== null && v < 0) throw new Falha("valor negativo");

  const detalhe: Record<string, number | string> = {};
  for (const [chave, bruto] of Object.entries(c.detalhe)) {
    const n = numero(bruto);
    if (Number.isNaN(n)) throw new Falha(`${chave} inválido`);
    if (n !== null) detalhe[chave] = arredonda(n, 4);
  }

  if (!c.medidoEm) throw new Falha("data da medição ausente ou inválida");

  return {
    aba,
    linha,
    rodovia: c.rodovia,
    uf: c.uf,
    sentido: c.sentido,
    pista: c.pista,
    faixa: c.faixa,
    km_ini: ini,
    km_fim: fim,
    lat: lat === null ? null : arredonda(lat, 7),
    lon: lon === null ? null : arredonda(lon, 7),
    parametro: c.parametro,
    valor: v === null ? null : arredonda(v, 4),
    detalhe,
    medido_em: c.medidoEm,
    observacao: texto(c.observacao),
  };
}

// ---------------------------------------------------------------------------
// Reconhecimento da aba
// ---------------------------------------------------------------------------

const CAMPOS_OBRIGATORIOS_PADRAO = ["rodovia", "uf", "sentido", "faixa", "km_ini", "km_fim", "parametro", "medido_em"];

const titulo = (aba: AbaXlsx, linha: number): string => semAcento(texto(cel(aba.porNumero.get(linha), 0)) ?? "").toUpperCase();

/** Campos de detalhe do modelo padrão; a chave é a mesma dos formatos iri, atr e fwd. */
const CAMPOS_DETALHE_PADRAO = COLUNAS_MONITORACAO.filter((c) => c.detalhe).map((c) => c.campo);

/** Código do campo no cabeçalho: o que está entre parênteses no fim ("Km inicial (km_ini)") ou o texto todo ("km_ini"). */
function codigoDaColuna(v: ValorXlsx | undefined): string | null {
  const t = texto(v)?.toLowerCase();
  return t ? (/\(([a-z0-9_]+)\)\s*$/.exec(t)?.[1] ?? t) : null;
}

/** Código do campo (minúsculo) → coluna, na linha 1 da aba. O rótulo pode mudar; o código, não. */
function colunasDoPadrao(aba: AbaXlsx): Map<string, number> {
  const cols = new Map<string, number>();
  for (const [c, v] of aba.porNumero.get(1)?.celulas ?? []) {
    const nome = codigoDaColuna(v);
    if (nome && !cols.has(nome)) cols.set(nome, c - 1);
  }
  return cols;
}

/** Rótulo de coluna sem acento, em minúsculas e com espaços simples. */
const rotulo = (aba: AbaXlsx, linha: number, col: number): string =>
  semAcento(texto(cel(aba.porNumero.get(linha), col)) ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * O título sozinho não basta: abas de gráficos repetem o título do levantamento. A aba de dados também traz os rótulos
 * das colunas de dados nas linhas de cabeçalho.
 */
function formatoDaAba(aba: AbaXlsx): Formato | null {
  if (
    titulo(aba, 2).includes("IRREGULARIDADE LONGITUDINAL") &&
    rotulo(aba, 6, 0) === "inicio (km)" &&
    rotulo(aba, 6, 10) === "iri medio"
  ) {
    return "iri";
  }
  const t1 = titulo(aba, 1);
  if (t1.includes("AFUNDAMENTO DE TRILHA") && rotulo(aba, 7, 4).startsWith("atr_tri") && rotulo(aba, 7, 6) === "atr medio") {
    return "atr";
  }
  if (t1.includes("DEFLECTOM") && t1.includes("FWD") && rotulo(aba, 2, 5) === "marco" && rotulo(aba, 2, 10).startsWith("deflex")) {
    return "fwd";
  }
  const cols = colunasDoPadrao(aba);
  return CAMPOS_OBRIGATORIOS_PADRAO.every((n) => cols.has(n)) ? "padrao" : null;
}

/** O formato do arquivo: o das abas de dados. Nenhuma aba de dados, ou formatos misturados → null. */
export function reconhecerFormato(abas: readonly AbaXlsx[]): Formato | null {
  const achados = new Set(abas.map(formatoDaAba).filter((f): f is Formato => f !== null));
  return achados.size === 1 ? [...achados][0] : null;
}

// ---------------------------------------------------------------------------
// Formatos
// ---------------------------------------------------------------------------

/** IRI e ATR: cabeçalho fixo no alto da aba e um segmento por linha. */
interface LayoutSegmento {
  parametro: Parametro;
  linhaCab: number;
  colRodovia: number;
  colPista: number;
  colFaixa: number;
  colSentido: number;
  linhaData: number;
  colData: number;
  primeiraLinha: number;
  colKmIni: number;
  colKmFim: number;
  colLat: number;
  colLon: number;
  colValor: number;
  colEsquerda: number;
  colDireita: number;
  colObs: number;
}

const LAYOUTS: Record<"iri" | "atr", LayoutSegmento> = {
  iri: {
    parametro: "IRI", linhaCab: 3, colRodovia: 1, colPista: 4, colFaixa: 8, colSentido: 12, linhaData: 4, colData: 1,
    primeiraLinha: 7, colKmIni: 0, colKmFim: 1, colLat: 2, colLon: 3, colValor: 10, colEsquerda: 8, colDireita: 9, colObs: 15,
  },
  atr: {
    parametro: "ATR", linhaCab: 3, colRodovia: 0, colPista: 4, colFaixa: 5, colSentido: 3, linhaData: 5, colData: 5,
    primeiraLinha: 9, colKmIni: 0, colKmFim: 1, colLat: 12, colLon: 13, colValor: 6, colEsquerda: 4, colDireita: 5, colObs: 11,
  },
};

function lerSegmentos(aba: AbaXlsx, lay: LayoutSegmento, leituras: LeituraLida[], problemas: ProblemaLinha[]): void {
  const problema = (linha: number, mensagem: string): void => {
    problemas.push({ aba: aba.nome.trim(), linha, mensagem });
  };
  const cab = aba.porNumero.get(lay.linhaCab);
  const ru = rodoviaEUf(cel(cab, lay.colRodovia));
  if (!ru) return problema(lay.linhaCab, "cabeçalho sem rodovia e UF legíveis (esperado BR-999/BA)");
  const sentido = sentidoDe(cel(cab, lay.colSentido));
  if (!sentido) return problema(lay.linhaCab, "cabeçalho com sentido inválido (use crescente ou decrescente)");
  const faixa = faixaDe(cel(cab, lay.colFaixa));
  if (!faixa) return problema(lay.linhaCab, "cabeçalho sem faixa");
  const medidoEm = dataIso(cel(aba.porNumero.get(lay.linhaData), lay.colData));
  if (!medidoEm) return problema(lay.linhaData, "cabeçalho sem data da medição legível");
  const pista = pistaDoTexto(cel(cab, lay.colPista));

  for (const l of aba.linhas) {
    if (l.numero < lay.primeiraLinha) continue;
    const kmIni = cel(l, lay.colKmIni);
    const kmFim = cel(l, lay.colKmFim);
    if (vazio(kmIni) && vazio(kmFim) && semDados(cel(l, lay.colValor), cel(l, lay.colLat), cel(l, lay.colLon))) continue;
    try {
      leituras.push(
        montar(aba.nome.trim(), l.numero, {
          ...ru, sentido, pista, faixa, kmIni, kmFim,
          lat: cel(l, lay.colLat), lon: cel(l, lay.colLon),
          parametro: lay.parametro, valor: cel(l, lay.colValor),
          detalhe: { esquerda: cel(l, lay.colEsquerda), direita: cel(l, lay.colDireita) },
          medidoEm, observacao: cel(l, lay.colObs),
        }),
      );
    } catch (e) {
      if (!(e instanceof Falha)) throw e;
      problema(l.numero, e.message);
    }
  }
}

/** FWD: um ponto por linha (extensão zero); D0 é o valor e as demais deflexões, a carga e as temperaturas ficam no detalhe. */
function lerFwd(aba: AbaXlsx, leituras: LeituraLida[], problemas: ProblemaLinha[]): void {
  for (const l of aba.linhas) {
    if (l.numero < 4) continue;
    if (vazio(cel(l, 5)) && semDados(cel(l, 10), cel(l, 22), cel(l, 23))) continue;
    try {
      if (vazio(cel(l, 5))) throw new Falha("km inicial ausente ou inválido");
      const ru = rodoviaEUf(cel(l, 0));
      if (!ru) throw new Falha("rodovia e UF ilegíveis (esperado BR-999/BA)");
      const sentido = sentidoDe(cel(l, 3));
      if (!sentido) throw new Falha("sentido inválido (use crescente ou decrescente)");
      const faixa = faixaDe(cel(l, 4));
      if (!faixa) throw new Falha("faixa ausente");
      leituras.push(
        montar(aba.nome.trim(), l.numero, {
          ...ru, sentido, pista: pistaDoTexto(cel(l, 1)), faixa,
          kmIni: cel(l, 5), kmFim: cel(l, 5), lat: cel(l, 22), lon: cel(l, 23),
          parametro: "D0", valor: cel(l, 10),
          detalhe: {
            carga_kn: cel(l, 8), d20: cel(l, 11), d30: cel(l, 12), d45: cel(l, 13), d60: cel(l, 14), d90: cel(l, 15), d120: cel(l, 16),
            temp_ar: cel(l, 18), temp_pav: cel(l, 19),
          },
          medidoEm: dataIso(cel(l, 20)), observacao: undefined,
        }),
      );
    } catch (e) {
      if (!(e instanceof Falha)) throw e;
      problemas.push({ aba: aba.nome.trim(), linha: l.numero, mensagem: e.message });
    }
  }
}

/** Modelo padrão: linha 1 com o código de cada campo (com ou sem rótulo antes), dados a partir da linha 2. Colunas de detalhe opcionais. */
function lerPadrao(aba: AbaXlsx, leituras: LeituraLida[], problemas: ProblemaLinha[]): void {
  const cols = colunasDoPadrao(aba);
  for (const l of aba.linhas) {
    if (l.numero < 2) continue;
    const ler = (nome: string) => (cols.has(nome) ? cel(l, cols.get(nome)!) : undefined);
    const semKm = vazio(ler("km_ini")) && vazio(ler("km_fim"));
    if (semKm && semDados(ler("valor"), ler("lat"), ler("lon"))) continue;
    try {
      if (semKm) throw new Falha("km inicial ausente ou inválido");
      const rodovia = normalizarRodovia(texto(ler("rodovia")) ?? "");
      if (!rodovia) throw new Falha("rodovia ausente");
      const uf = texto(ler("uf"))?.toUpperCase();
      if (!uf || !/^[A-Z]{2}$/.test(uf)) throw new Falha("UF inválida");
      const sentido = sentidoDe(ler("sentido"));
      if (!sentido) throw new Falha("sentido inválido (use crescente ou decrescente)");
      const textoPista = texto(ler("pista"))?.toLowerCase();
      const pista = textoPista ? PISTAS.find((p) => p === textoPista) : "principal";
      if (!pista) throw new Falha("pista inválida (use principal ou marginal)");
      const faixa = faixaDe(ler("faixa"));
      if (!faixa) throw new Falha("faixa ausente");
      const textoParametro = texto(ler("parametro"))?.toUpperCase();
      const parametro = PARAMETROS.find((p) => p === textoParametro);
      if (!parametro) throw new Falha("parâmetro inválido");
      leituras.push(
        montar(aba.nome.trim(), l.numero, {
          rodovia, uf, sentido, pista, faixa, kmIni: ler("km_ini"), kmFim: ler("km_fim"), lat: ler("lat"), lon: ler("lon"),
          parametro, valor: ler("valor"), detalhe: Object.fromEntries(CAMPOS_DETALHE_PADRAO.map((n) => [n, ler(n)])), medidoEm: dataIso(ler("medido_em")), observacao: ler("observacao"),
        }),
      );
    } catch (e) {
      if (!(e instanceof Falha)) throw e;
      problemas.push({ aba: aba.nome.trim(), linha: l.numero, mensagem: e.message });
    }
  }
}

/** Lê as abas de dados do `formato`; as demais (gráficos, análises, outros formatos) são puladas e listadas em `abasPuladas`. */
export function lerLeituras(abas: readonly AbaXlsx[], formato: Formato): LeituraPlanilha {
  const leituras: LeituraLida[] = [];
  const problemas: ProblemaLinha[] = [];
  const abasPuladas: string[] = [];
  for (const aba of abas) {
    if (formatoDaAba(aba) !== formato) {
      abasPuladas.push(aba.nome.trim());
      continue;
    }
    if (formato === "iri" || formato === "atr") lerSegmentos(aba, LAYOUTS[formato], leituras, problemas);
    else if (formato === "fwd") lerFwd(aba, leituras, problemas);
    else lerPadrao(aba, leituras, problemas);
  }
  return { leituras, problemas, abasPuladas };
}
