import JSZip from "jszip";

/**
 * Conferência do CONTEÚDO de um .xlsx enviado por usuário, antes de entregá-lo à biblioteca de Excel.
 *
 * `verificarZip` (lib/planilha/zip.ts, chamada pelos dois leitores) já barra bomba de compressão (tamanho inflado de
 * verdade, entradas, sobreposição). Ela não olha o XML: um arquivo de ~38 KB com
 * `<mergeCell ref="A1:XFD1048576"/>` passa por ela e o ExcelJS esgota a memória ao expandir a faixa
 * célula a célula. Aqui o XML é varrido por expressão regular (sem árvore DOM) e o arquivo é
 * recusado se alguma construção passar dos tetos abaixo. Rode DEPOIS de `verificarZip` quando o
 * leitor já a usa; esta função não confia na ordem: cada entrada é lida em fluxo e a leitura para
 * no teto de tamanho.
 *
 * Todas as entradas `.xml` são inspecionadas, não só `xl/worksheets/`: o caminho de uma planilha
 * vem das relações do arquivo (controladas por quem enviou).
 */
export const LIMITES_XLSX = {
  /** Modelo real: 8 planilhas. Folga para quem acrescenta abas de apoio. */
  MAX_PLANILHAS: 50,
  /** Importações aceitam até 2.000 furos + 50.000 linhas filhas; modelo e malha têm 1.000 linhas formatadas. */
  MAX_LINHA: 200_000,
  /** Modelo de sondagens: 47 colunas. A malha cresce 1 coluna por atributo extra; 500 é folga larga. */
  MAX_COLUNA: 500,
  /** Elementos `<row>` por planilha. */
  MAX_LINHAS: 200_000,
  /** Elementos `<c>` por planilha. 500 mil já enche o teto de XML abaixo (~20 bytes por célula vazia). */
  MAX_CELULAS: 500_000,
  /** Tamanho descompactado do XML de cada planilha e do sharedStrings; igual ao teto por entrada da verificarZip. */
  MAX_BYTES_XML: 10 * 1024 * 1024,
  /** Soma dos XML lidos; igual ao teto total da verificarZip. Vale por si só quando o leitor não chama a verificarZip. */
  MAX_BYTES_TOTAL: 15 * 1024 * 1024,
  /** Modelo real: 0 mesclagens. Um título mesclado por ficha é o uso esperado. */
  MAX_MESCLAGENS: 5_000,
  /**
   * Área (em células) de UM intervalo de mesclagem, validação de dados, formatação condicional,
   * filtro, hiperlink, nome definido ou tabela. O ExcelJS cria um objeto por célula da faixa;
   * 100 mil células ≈ 100 vezes a maior faixa real do modelo (1.000 linhas × 1 coluna).
   */
  MAX_AREA_INTERVALO: 100_000,
  /** Soma das áreas de mesclagem (e, à parte, de validação de dados) numa planilha; impede 5.000 intervalos grandes. */
  MAX_AREA_TOTAL: 250_000,
  /** Colunas que o Excel permite. `<col min max>` com max 16384 é gravação normal do Excel (coluna formatada). */
  MAX_COLUNAS_EXCEL: 16_384,
  /** Elementos `<tablePart>` por planilha. */
  MAX_TABELAS: 50,
} as const;

/** Mensagem ao usuário quando `verificarLimitesXlsx` recusa; os leitores a usam no erro de "arquivo inválido". */
export const MENSAGEM_FORA_DOS_LIMITES = "Planilha fora dos limites aceitos. Use o modelo baixado do sistema.";

/** Mensagem ao usuário quando o arquivo nem é um xlsx (não começa na assinatura de zip); vale para os dois leitores. */
export const MENSAGEM_NAO_E_XLSX = "O arquivo não é uma planilha .xlsx (o conteúdo não bate com o formato).";

const LINHAS_EXCEL = 1_048_576;
const MAX_ENTRADAS_INSPECIONADAS = 500;

export interface AreaReferencia {
  area: number;
  linhaMax: number;
  colunaMax: number;
}

function numeroDaColuna(letras: string): number {
  let n = 0;
  for (let i = 0; i < letras.length; i++) n = n * 26 + (letras.charCodeAt(i) - 64);
  return n;
}

function extremo(txt: string, ehFim: boolean): { col: number; lin: number } | null {
  const m = /^\$?([A-Za-z]{1,3})?\$?(\d{1,7})?$/.exec(txt);
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const col = m[1] === undefined ? (ehFim ? LIMITES_XLSX.MAX_COLUNAS_EXCEL : 1) : numeroDaColuna(m[1].toUpperCase());
  const lin = m[2] === undefined ? (ehFim ? LINHAS_EXCEL : 1) : Number(m[2]);
  if (col < 1 || col > LIMITES_XLSX.MAX_COLUNAS_EXCEL || lin < 1 || lin > LINHAS_EXCEL) return null;
  return { col, lin };
}

/** Mede "B2", "$A$1:$C$4", "A:A", "3:3". Devolve `null` para o que não é referência válida (inclusive entidade XML `&#..;`). */
export function areaDaReferencia(ref: string): AreaReferencia | null {
  const partes = ref.split(":");
  if (partes.length > 2) return null;
  const a = extremo(partes[0], false);
  const b = partes.length === 2 ? extremo(partes[1], true) : a;
  if (!a || !b) return null;
  const linhas = Math.abs(b.lin - a.lin) + 1;
  const colunas = Math.abs(b.col - a.col) + 1;
  return { area: linhas * colunas, linhaMax: Math.max(a.lin, b.lin), colunaMax: Math.max(a.col, b.col) };
}

// Atributo com aspas duplas OU simples e espaços ao redor do "=" (XML válido). `\b` impede casar "sqref" em "ref".
const attr = (nome: string) => new RegExp(`\\b${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
const ATTR_REF = attr("ref");
const ATTR_SQREF = attr("sqref");
const ATTR_R = attr("r");
const ATTR_MIN = attr("min");
const ATTR_MAX = attr("max");
const valorDe = (m: RegExpExecArray | null) => (m ? (m[1] ?? m[2]) : undefined);
const atributo = (re: RegExp, tag: string) => valorDe(re.exec(tag));

/** Uma referência de intervalo, ou lista separada por espaço (sqref). Devolve motivo ou a soma das áreas. */
function medirLista(lista: string, rotulo: string): { motivo: string } | { total: number } {
  let total = 0;
  for (const token of lista.trim().split(/\s+/)) {
    const medida = areaDaReferencia(token);
    if (!medida) return { motivo: `${rotulo}: referência ilegível` };
    if (medida.area > LIMITES_XLSX.MAX_AREA_INTERVALO) return { motivo: `${rotulo}: faixa grande demais (${token})` };
    total += medida.area;
  }
  return { total };
}

function tags(xml: string, nome: string): IterableIterator<RegExpMatchArray> {
  return xml.matchAll(new RegExp(`<${nome}(?=[\\s/>])[^>]*>`, "g"));
}

/** Confere o XML de uma entrada. Devolve o motivo da recusa ou `null`. */
function inspecionarXml(xml: string, nome: string): string | null {
  const L = LIMITES_XLSX;

  for (const [m] of tags(xml, "dimension")) {
    const ref = atributo(ATTR_REF, m);
    const medida = ref === undefined ? null : areaDaReferencia(ref);
    if (!medida || medida.linhaMax > L.MAX_LINHA || medida.colunaMax > L.MAX_COLUNA) return `${nome}: dimensão da planilha fora do teto`;
  }

  let linhas = 0;
  for (const [m] of tags(xml, "row")) {
    if (++linhas > L.MAX_LINHAS) return `${nome}: linhas demais`;
    const r = atributo(ATTR_R, m);
    if (r !== undefined && !(/^\d{1,7}$/.test(r) && Number(r) >= 1 && Number(r) <= L.MAX_LINHA)) return `${nome}: número de linha acima do teto`;
  }

  let celulas = 0;
  for (const [m] of tags(xml, "c")) {
    if (++celulas > L.MAX_CELULAS) return `${nome}: células demais`;
    const r = atributo(ATTR_R, m);
    if (r === undefined) continue;
    const medida = areaDaReferencia(r);
    if (!medida) return `${nome}: endereço de célula ilegível`;
    if (medida.linhaMax > L.MAX_LINHA) return `${nome}: número de linha acima do teto`;
    if (medida.colunaMax > L.MAX_COLUNA) return `${nome}: número de coluna acima do teto`;
  }

  let mesclagens = 0;
  let areaMesclada = 0;
  for (const [m] of tags(xml, "mergeCell")) {
    if (++mesclagens > L.MAX_MESCLAGENS) return `${nome}: mesclagens demais`;
    const medida = areaDaReferencia(atributo(ATTR_REF, m) ?? "");
    if (!medida || medida.area > L.MAX_AREA_INTERVALO) return `${nome}: mesclagem com faixa grande demais`;
    areaMesclada += medida.area;
    if (areaMesclada > L.MAX_AREA_TOTAL) return `${nome}: área total das mesclagens acima do teto`;
  }

  let areaValidacao = 0;
  for (const [m] of tags(xml, "dataValidation")) {
    const r = medirLista(atributo(ATTR_SQREF, m) ?? "", "validação de dados");
    if ("motivo" in r) return `${nome}: ${r.motivo}`;
    areaValidacao += r.total;
    if (areaValidacao > L.MAX_AREA_TOTAL) return `${nome}: área total da validação de dados acima do teto`;
  }

  for (const [m] of tags(xml, "conditionalFormatting")) {
    const r = medirLista(atributo(ATTR_SQREF, m) ?? "", "formatação condicional");
    if ("motivo" in r) return `${nome}: ${r.motivo}`;
  }

  for (const [rotulo, tag] of [
    ["filtro automático", "autoFilter"],
    ["hiperlink", "hyperlink"],
    ["tabela", "table"],
  ] as const) {
    for (const [m] of tags(xml, tag)) {
      const ref = atributo(ATTR_REF, m);
      if (ref === undefined) continue; // hiperlink externo sem `ref` não ocupa faixa
      const r = medirLista(ref, rotulo);
      if ("motivo" in r) return `${nome}: ${r.motivo}`;
    }
  }

  let partesDeTabela = 0;
  for (const _ of tags(xml, "tablePart")) if (++partesDeTabela > L.MAX_TABELAS) return `${nome}: tabelas demais`;

  let colunasCobertas = 0;
  for (const [m] of tags(xml, "col")) {
    const min = Number(atributo(ATTR_MIN, m));
    const max = Number(atributo(ATTR_MAX, m));
    if (!(min >= 1 && max >= min && max <= L.MAX_COLUNAS_EXCEL)) return `${nome}: colunas fora do teto`;
    colunasCobertas += max - min + 1;
    if (colunasCobertas > L.MAX_COLUNAS_EXCEL) return `${nome}: colunas demais`;
  }

  // Nomes definidos: o ExcelJS expande cada faixa em células. O texto é uma fórmula; mede-se cada
  // referência que aparece nele (as ilegíveis são ignoradas: podem ser função ou texto).
  for (const m of xml.matchAll(/<definedName(?=[\s>])[^>]*>([^<]*)</g)) {
    for (const ref of m[1].matchAll(/\$?[A-Za-z]{0,3}\$?\d{0,7}(?::\$?[A-Za-z]{0,3}\$?\d{0,7})?/g)) {
      if (ref[0].length === 0) continue;
      const medida = areaDaReferencia(ref[0].replace(/^.*!/, ""));
      if (medida && medida.area > L.MAX_AREA_INTERVALO) return `${nome}: nome definido com faixa grande demais`;
    }
  }

  return null;
}

/** Lê uma entrada do zip em fluxo e para ao passar de `teto` bytes. `null` = passou do teto. */
function lerComTeto(entrada: JSZip.JSZipObject, teto: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const partes: Buffer[] = [];
    let total = 0;
    let encerrado = false;
    const fluxo = entrada.nodeStream("nodebuffer");
    fluxo.on("data", (pedaco: Buffer) => {
      if (encerrado) return;
      total += pedaco.length;
      if (total > teto) {
        encerrado = true;
        fluxo.pause();
        resolve(null);
        return;
      }
      partes.push(pedaco);
    });
    fluxo.on("error", (e) => {
      if (encerrado) return;
      encerrado = true;
      reject(e);
    });
    fluxo.on("end", () => {
      if (encerrado) return;
      encerrado = true;
      resolve(Buffer.concat(partes));
    });
  });
}

/**
 * Devolve o motivo da recusa (para log) ou `null` se o xlsx está dentro dos limites.
 * Nunca lança: arquivo ilegível também é recusa.
 */
export async function verificarLimitesXlsx(bytes: Uint8Array): Promise<string | null> {
  const L = LIMITES_XLSX;
  try {
    const zip = await JSZip.loadAsync(bytes);
    const entradas = Object.values(zip.files).filter((f) => !f.dir && /\.xml$/i.test(f.name));
    if (entradas.length > MAX_ENTRADAS_INSPECIONADAS) return "entradas demais";

    let planilhas = 0;
    let lidos = 0;
    for (const entrada of entradas) {
      const conteudo = await lerComTeto(entrada, Math.min(L.MAX_BYTES_XML, L.MAX_BYTES_TOTAL - lidos));
      if (conteudo === null) return `${entrada.name}: tamanho do XML acima do teto`;
      lidos += conteudo.length;
      // UTF-16 (BOM): as expressões abaixo não enxergariam o texto, mas o analisador do ExcelJS sim.
      if ((conteudo[0] === 0xff && conteudo[1] === 0xfe) || (conteudo[0] === 0xfe && conteudo[1] === 0xff)) {
        return `${entrada.name}: codificação não suportada`;
      }
      const xml = conteudo.toString("utf8");
      if (xml.includes("<sheetData") && ++planilhas > L.MAX_PLANILHAS) return "planilhas demais";
      if (entrada.name === "xl/workbook.xml") {
        let abas = 0;
        for (const _ of tags(xml, "sheet")) if (++abas > L.MAX_PLANILHAS) return "planilhas demais";
      }
      const motivo = inspecionarXml(xml, entrada.name);
      if (motivo) return motivo;
    }
    return null;
  } catch {
    return "arquivo ilegível";
  }
}
