import JSZip from "jszip";

/**
 * Retrato NEUTRO de um .xlsx: abre o zip com jszip e lê o XML direto, sem biblioteca de planilha.
 * Serve para provar que uma troca de biblioteca entrega ao usuário o mesmo conteúdo: o retrato do
 * arquivo gerado hoje é guardado em arquivo (`retratos/*.json`) e o do arquivo novo é comparado a ele.
 *
 * O que entra: abas na ordem; células (endereço, tipo, valor, fórmula, estilo resolvido); larguras de
 * coluna; altura e estilo de linha; mesclagens; painel congelado; filtro automático; validações de
 * dados (agrupadas por assinatura e compactadas em faixas); autor. O que varia entre execuções
 * (datas de criação, ids) não entra. Estilo: só o que difere do padrão (negrito, itálico, tamanho,
 * cor da fonte, preenchimento, alinhamento, bordas, formato numérico).
 */

// ---------------------------------------------------------------------------------------------
// XML mínimo (sem biblioteca): árvore de elementos, prefixos de elemento removidos.
// ---------------------------------------------------------------------------------------------

export interface No {
  nome: string;
  attrs: Record<string, string>;
  filhos: No[];
  texto: string;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificar(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const cod = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cod) && cod >= 0 && cod <= 0x10ffff ? String.fromCodePoint(cod) : m;
    }
    return ENTIDADES[e] ?? m;
  });
}

const semPrefixo = (n: string) => n.slice(n.indexOf(":") + 1);

export function lerXml(xml: string): No {
  const raiz: No = { nome: "#raiz", attrs: {}, filhos: [], texto: "" };
  const pilha: No[] = [raiz];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      pilha[pilha.length - 1].texto += decodificar(xml.slice(i));
      break;
    }
    if (lt > i) pilha[pilha.length - 1].texto += decodificar(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const f = xml.indexOf("-->", lt + 4);
      i = f < 0 ? xml.length : f + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const f = xml.indexOf("]]>", lt + 9);
      pilha[pilha.length - 1].texto += xml.slice(lt + 9, f < 0 ? xml.length : f);
      i = f < 0 ? xml.length : f + 3;
    } else if (xml.startsWith("<?", lt)) {
      const f = xml.indexOf("?>", lt + 2);
      i = f < 0 ? xml.length : f + 2;
    } else if (xml.startsWith("<!", lt)) {
      const f = xml.indexOf(">", lt + 2);
      i = f < 0 ? xml.length : f + 1;
    } else {
      // Fim da tag: primeiro ">" fora de aspas.
      let j = lt + 1;
      let aspas = "";
      while (j < xml.length) {
        const ch = xml[j];
        if (aspas) {
          if (ch === aspas) aspas = "";
        } else if (ch === '"' || ch === "'") aspas = ch;
        else if (ch === ">") break;
        j++;
      }
      const tag = xml.slice(lt + 1, j);
      i = j + 1;
      if (tag.startsWith("/")) {
        if (pilha.length > 1) pilha.pop();
        continue;
      }
      const autoFecha = tag.endsWith("/");
      const corpo = autoFecha ? tag.slice(0, -1) : tag;
      const m = /^([^\s/>]+)/.exec(corpo);
      const no: No = { nome: semPrefixo(m ? m[1] : ""), attrs: {}, filhos: [], texto: "" };
      const reAttr = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let a: RegExpExecArray | null;
      while ((a = reAttr.exec(corpo.slice(m ? m[1].length : 0)))) no.attrs[a[1]] = decodificar(a[2] ?? a[3] ?? "");
      pilha[pilha.length - 1].filhos.push(no);
      if (!autoFecha) pilha.push(no);
    }
  }
  return raiz.filhos[0] ?? raiz;
}

const filhos = (n: No | undefined, nome: string): No[] => (n ? n.filhos.filter((f) => f.nome === nome) : []);
const filho = (n: No | undefined, nome: string): No | undefined => filhos(n, nome)[0];
/** Atributo pelo nome local (ignora o prefixo de namespace: `r:id`, `ns1:id`). */
function attrLocal(n: No, nome: string): string | undefined {
  for (const [k, v] of Object.entries(n.attrs)) if (semPrefixo(k) === nome) return v;
  return undefined;
}
function descendentes(n: No, nome: string, ignorar: string[] = []): No[] {
  const out: No[] = [];
  for (const f of n.filhos) {
    if (ignorar.includes(f.nome)) continue;
    if (f.nome === nome) out.push(f);
    out.push(...descendentes(f, nome, ignorar));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Endereços
// ---------------------------------------------------------------------------------------------

export function colunaParaNumero(letras: string): number {
  let n = 0;
  for (const ch of letras.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function numeroParaColuna(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}
function partesEndereco(end: string): { col: number; lin: number } {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(end);
  return m ? { col: colunaParaNumero(m[1]), lin: parseInt(m[2], 10) } : { col: 0, lin: 0 };
}
/** Lista de células de um `sqref` ("A1 B2:B5"), sem expandir faixas acima de `teto` células. */
function celulasDoSqref(sqref: string, teto = 2_000_000): { col: number; lin: number }[] {
  const out: { col: number; lin: number }[] = [];
  for (const parte of sqref.split(/\s+/).filter(Boolean)) {
    const [a, b = a] = parte.split(":");
    const p = partesEndereco(a);
    const q = partesEndereco(b);
    for (let c = Math.min(p.col, q.col); c <= Math.max(p.col, q.col); c++)
      for (let l = Math.min(p.lin, q.lin); l <= Math.max(p.lin, q.lin); l++) {
        out.push({ col: c, lin: l });
        if (out.length > teto) throw new Error(`sqref grande demais: ${sqref}`);
      }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Estilos
// ---------------------------------------------------------------------------------------------

const FORMATOS_NATIVOS: Record<number, string> = {
  0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?",
  13: "# ??/??", 14: "mm-dd-yy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM",
  20: "h:mm", 21: "h:mm:ss", 22: "m/d/yy h:mm", 37: "#,##0 ;(#,##0)", 38: "#,##0 ;[Red](#,##0)",
  39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;[Red](#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mmss.0",
  48: "##0.0E+0", 49: "@",
};

export interface EstiloResumo {
  negrito?: true;
  italico?: true;
  sublinhado?: true;
  tamanho?: number;
  fonte?: string;
  corFonte?: string;
  preenchimento?: string;
  alinhamentoH?: string;
  alinhamentoV?: string;
  quebraTexto?: true;
  recuo?: number;
  rotacao?: number;
  bordas?: string;
  formato?: string;
}

interface Estilos {
  xfs: EstiloResumo[];
  datas: boolean[];
  fontePadrao: { nome: string | null; tamanho: number | null };
}

function cor(n: No | undefined): string | undefined {
  if (!n) return undefined;
  const rgb = n.attrs.rgb;
  if (rgb) return rgb.length === 8 && rgb.toUpperCase().startsWith("FF") ? `#${rgb.slice(2).toUpperCase()}` : `#${rgb.toUpperCase()}`;
  if (n.attrs.theme !== undefined) return `tema:${n.attrs.theme}${n.attrs.tint ? `/${n.attrs.tint}` : ""}`;
  if (n.attrs.indexed !== undefined) return `indexado:${n.attrs.indexed}`;
  if (n.attrs.auto) return "auto";
  return undefined;
}

const ligado = (n: No | undefined) => !!n && n.attrs.val !== "0" && n.attrs.val !== "false";

const ehFormatoData = (codigo: string) => /[dmyhs]/i.test(codigo.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")) && codigo !== "General";

function lerEstilos(xml: string | null): Estilos {
  const vazio: Estilos = { xfs: [{}], datas: [false], fontePadrao: { nome: null, tamanho: null } };
  if (!xml) return vazio;
  const raiz = lerXml(xml);
  const formatos = new Map<number, string>();
  for (const f of filhos(filho(raiz, "numFmts"), "numFmt")) formatos.set(parseInt(f.attrs.numFmtId, 10), f.attrs.formatCode);
  const fontes = filhos(filho(raiz, "fonts"), "font");
  const preenchimentos = filhos(filho(raiz, "fills"), "fill");
  const bordas = filhos(filho(raiz, "borders"), "border");
  const nomeDe = (f: No | undefined) => filho(f, "name")?.attrs.val ?? null;
  const tamDe = (f: No | undefined) => (filho(f, "sz") ? parseFloat(filho(f, "sz")!.attrs.val) : null);
  const padrao = { nome: nomeDe(fontes[0]), tamanho: tamDe(fontes[0]) };
  const corPadrao = cor(filho(fontes[0], "color"));

  const xfs: EstiloResumo[] = [];
  const datas: boolean[] = [];
  for (const xf of filhos(filho(raiz, "cellXfs"), "xf")) {
    const e: EstiloResumo = {};
    const fonte = fontes[parseInt(xf.attrs.fontId ?? "0", 10)];
    if (ligado(filho(fonte, "b"))) e.negrito = true;
    if (ligado(filho(fonte, "i"))) e.italico = true;
    if (filho(fonte, "u")) e.sublinhado = true;
    const tam = tamDe(fonte);
    if (tam !== null && tam !== padrao.tamanho) e.tamanho = tam;
    const nome = nomeDe(fonte);
    if (nome && nome !== padrao.nome) e.fonte = nome;
    const c = cor(filho(fonte, "color"));
    if (c && c !== corPadrao) e.corFonte = c;

    const pr = filho(preenchimentos[parseInt(xf.attrs.fillId ?? "0", 10)], "patternFill");
    if (pr && pr.attrs.patternType && pr.attrs.patternType !== "none" && pr.attrs.patternType !== "gray125") {
      e.preenchimento = cor(filho(pr, "fgColor")) ?? `padrão:${pr.attrs.patternType}`;
    }

    const al = filho(xf, "alignment");
    if (al) {
      if (al.attrs.horizontal && al.attrs.horizontal !== "general") e.alinhamentoH = al.attrs.horizontal;
      if (al.attrs.vertical && al.attrs.vertical !== "bottom") e.alinhamentoV = al.attrs.vertical;
      if (al.attrs.wrapText === "1" || al.attrs.wrapText === "true") e.quebraTexto = true;
      if (al.attrs.indent && al.attrs.indent !== "0") e.recuo = parseInt(al.attrs.indent, 10);
      if (al.attrs.textRotation && al.attrs.textRotation !== "0") e.rotacao = parseInt(al.attrs.textRotation, 10);
    }

    const b = bordas[parseInt(xf.attrs.borderId ?? "0", 10)];
    if (b) {
      const lados = [["top", "T"], ["right", "D"], ["bottom", "B"], ["left", "E"]] as const;
      const s = lados.filter(([lado]) => filho(b, lado)?.attrs.style).map(([, l]) => l).join("");
      if (s) e.bordas = s;
    }

    const idFmt = parseInt(xf.attrs.numFmtId ?? "0", 10);
    const codigo = formatos.get(idFmt) ?? FORMATOS_NATIVOS[idFmt] ?? `#${idFmt}`;
    if (codigo !== "General") e.formato = codigo;
    xfs.push(e);
    datas.push(ehFormatoData(codigo));
  }
  return xfs.length ? { xfs, datas, fontePadrao: padrao } : vazio;
}

const vazioEstilo = (e: EstiloResumo | undefined) => !e || Object.keys(e).length === 0;

// ---------------------------------------------------------------------------------------------
// Retrato
// ---------------------------------------------------------------------------------------------

export type TipoCelula = "texto" | "numero" | "booleano" | "erro" | "data" | "formula" | "vazia";

export interface CelulaRetrato {
  end: string;
  tipo: TipoCelula;
  valor?: string | number | boolean;
  formula?: string;
  estilo?: EstiloResumo;
}

export interface ColunaRetrato {
  de: string;
  ate: string;
  largura?: number;
  oculta?: true;
  estilo?: EstiloResumo;
}

export interface LinhaRetrato {
  n: number;
  altura?: number;
  oculta?: true;
  estilo?: EstiloResumo;
}

export interface ValidacaoRetrato {
  tipo: string;
  operador?: string;
  lista?: string[];
  formula1?: string;
  formula2?: string;
  permitirVazio: boolean;
  mostrarErro: boolean;
  tituloErro?: string;
  mensagemErro?: string;
  faixas: string[];
}

export interface AbaRetrato {
  nome: string;
  estado?: string;
  padrao: { larguraColuna?: number; alturaLinha?: number };
  colunas: ColunaRetrato[];
  linhas: LinhaRetrato[];
  celulas: CelulaRetrato[];
  mesclagens: string[];
  congelado: { linhas: number; colunas: number } | null;
  filtro: string | null;
  validacoes: ValidacaoRetrato[];
  protegida?: true;
  gradeVisivel?: false;
}

export interface RetratoXlsx {
  propriedades: { criador?: string; ultimoModificadoPor?: string; titulo?: string; temDataCriacao: boolean };
  fontePadrao: { nome: string | null; tamanho: number | null };
  nomesDefinidos: { nome: string; aba?: string; valor: string }[];
  abas: AbaRetrato[];
  partesExtras: string[];
}

async function texto(zip: JSZip, caminho: string): Promise<string | null> {
  const f = zip.file(caminho);
  return f ? f.async("string") : null;
}

function textoDeSi(si: No): string {
  // `rPh` = fonética (furigana): não faz parte do texto exibido.
  return descendentes({ nome: "", attrs: {}, filhos: [si], texto: "" }, "t", ["rPh"]).map((t) => t.texto).join("");
}

function caminhoRelativo(base: string, alvo: string): string {
  if (alvo.startsWith("/")) return alvo.slice(1);
  const partes = base.split("/").slice(0, -1);
  for (const p of alvo.split("/")) {
    if (p === "..") partes.pop();
    else if (p !== ".") partes.push(p);
  }
  return partes.join("/");
}

function compactarFaixas(celulas: { col: number; lin: number }[]): string[] {
  const porColuna = new Map<number, number[]>();
  for (const c of celulas) (porColuna.get(c.col) ?? porColuna.set(c.col, []).get(c.col)!).push(c.lin);
  const out: string[] = [];
  for (const col of [...porColuna.keys()].sort((a, b) => a - b)) {
    const linhas = [...new Set(porColuna.get(col)!)].sort((a, b) => a - b);
    let ini = linhas[0];
    let ant = ini;
    const fecha = () => out.push(ini === ant ? `${numeroParaColuna(col)}${ini}` : `${numeroParaColuna(col)}${ini}:${numeroParaColuna(col)}${ant}`);
    for (const l of linhas.slice(1)) {
      if (l === ant + 1) ant = l;
      else {
        fecha();
        ini = ant = l;
      }
    }
    fecha();
  }
  return out;
}

function lerValidacoes(ws: No): ValidacaoRetrato[] {
  const grupos = new Map<string, { v: Omit<ValidacaoRetrato, "faixas">; celulas: { col: number; lin: number }[] }>();
  for (const dv of filhos(filho(ws, "dataValidations"), "dataValidation")) {
    const f1 = filho(dv, "formula1")?.texto;
    const f2 = filho(dv, "formula2")?.texto;
    const v: Omit<ValidacaoRetrato, "faixas"> = {
      tipo: dv.attrs.type ?? "none",
      permitirVazio: dv.attrs.allowBlank === "1" || dv.attrs.allowBlank === "true",
      mostrarErro: dv.attrs.showErrorMessage === "1" || dv.attrs.showErrorMessage === "true",
    };
    if (dv.attrs.operator && dv.attrs.operator !== "between") v.operador = dv.attrs.operator;
    else if (dv.attrs.operator) v.operador = "between";
    if (dv.attrs.type === "list" && f1 !== undefined && /^".*"$/.test(f1)) v.lista = f1.slice(1, -1).split(",");
    else if (f1 !== undefined) v.formula1 = f1;
    if (f2 !== undefined) v.formula2 = f2;
    if (dv.attrs.errorTitle) v.tituloErro = dv.attrs.errorTitle;
    if (dv.attrs.error) v.mensagemErro = dv.attrs.error;
    const chave = JSON.stringify(v);
    const g = grupos.get(chave) ?? { v, celulas: [] };
    g.celulas.push(...celulasDoSqref(dv.attrs.sqref ?? ""));
    grupos.set(chave, g);
  }
  return [...grupos.values()]
    .map(({ v, celulas }) => ({ ...v, faixas: compactarFaixas(celulas) }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function lerAba(nome: string, estado: string | undefined, xml: string, strings: string[], estilos: Estilos): AbaRetrato {
  const ws = lerXml(xml);
  const aba: AbaRetrato = {
    nome,
    padrao: {},
    colunas: [],
    linhas: [],
    celulas: [],
    mesclagens: [],
    congelado: null,
    filtro: null,
    validacoes: [],
  };
  if (estado && estado !== "visible") aba.estado = estado;

  const fmt = filho(ws, "sheetFormatPr");
  if (fmt?.attrs.defaultColWidth) aba.padrao.larguraColuna = parseFloat(fmt.attrs.defaultColWidth);
  if (fmt?.attrs.defaultRowHeight) aba.padrao.alturaLinha = parseFloat(fmt.attrs.defaultRowHeight);

  const vista = filho(filho(ws, "sheetViews"), "sheetView");
  if (vista?.attrs.showGridLines === "0" || vista?.attrs.showGridLines === "false") aba.gradeVisivel = false;
  const painel = filho(vista, "pane");
  if (painel && painel.attrs.state?.startsWith("frozen")) {
    aba.congelado = { linhas: parseInt(painel.attrs.ySplit ?? "0", 10) || 0, colunas: parseInt(painel.attrs.xSplit ?? "0", 10) || 0 };
  }

  for (const c of filhos(filho(ws, "cols"), "col")) {
    const min = parseInt(c.attrs.min, 10);
    const max = parseInt(c.attrs.max, 10);
    const item: ColunaRetrato = { de: numeroParaColuna(min), ate: numeroParaColuna(max) };
    if (c.attrs.width && c.attrs.customWidth !== "0" && c.attrs.customWidth !== "false")
      item.largura = Math.round(parseFloat(c.attrs.width) * 100) / 100;
    if (c.attrs.hidden === "1" || c.attrs.hidden === "true") item.oculta = true;
    const est = c.attrs.style !== undefined ? estilos.xfs[parseInt(c.attrs.style, 10)] : undefined;
    if (!vazioEstilo(est)) item.estilo = est;
    if (item.largura !== undefined || item.oculta || item.estilo) aba.colunas.push(item);
  }
  aba.colunas.sort((a, b) => colunaParaNumero(a.de) - colunaParaNumero(b.de));

  for (const row of filhos(filho(ws, "sheetData"), "row")) {
    const n = parseInt(row.attrs.r ?? "0", 10);
    const l: LinhaRetrato = { n };
    if (row.attrs.ht && (row.attrs.customHeight === "1" || row.attrs.customHeight === "true")) l.altura = parseFloat(row.attrs.ht);
    if (row.attrs.hidden === "1" || row.attrs.hidden === "true") l.oculta = true;
    const estLinha = row.attrs.s !== undefined && (row.attrs.customFormat === "1" || row.attrs.customFormat === "true") ? estilos.xfs[parseInt(row.attrs.s, 10)] : undefined;
    if (!vazioEstilo(estLinha)) l.estilo = estLinha;
    if (l.altura !== undefined || l.oculta || l.estilo) aba.linhas.push(l);

    for (const c of filhos(row, "c")) {
      const end = c.attrs.r;
      const t = c.attrs.t ?? "n";
      const est = estilos.xfs[parseInt(c.attrs.s ?? "0", 10)];
      const v = filho(c, "v")?.texto;
      const f = filho(c, "f");
      const cel: CelulaRetrato = { end, tipo: "vazia" };
      let valor: string | number | boolean | undefined;
      let tipoValor: TipoCelula = "vazia";
      if (t === "s" && v !== undefined) {
        valor = strings[parseInt(v, 10)] ?? "";
        tipoValor = "texto";
      } else if (t === "inlineStr") {
        const is = filho(c, "is");
        valor = is ? textoDeSi(is) : "";
        tipoValor = "texto";
      } else if (t === "str" && v !== undefined) {
        valor = v;
        tipoValor = "texto";
      } else if (t === "b" && v !== undefined) {
        valor = v === "1" || v === "true";
        tipoValor = "booleano";
      } else if (t === "e" && v !== undefined) {
        valor = v;
        tipoValor = "erro";
      } else if (t === "d" && v !== undefined) {
        valor = v;
        tipoValor = "data";
      } else if (v !== undefined && v !== "") {
        valor = parseFloat(v);
        tipoValor = estilos.datas[parseInt(c.attrs.s ?? "0", 10)] ? "data" : "numero";
      }
      if (f) {
        cel.tipo = "formula";
        cel.formula = f.texto;
      } else cel.tipo = tipoValor;
      if (valor !== undefined) cel.valor = valor;
      if (!vazioEstilo(est)) cel.estilo = est;
      if (cel.tipo !== "vazia" || cel.estilo) aba.celulas.push(cel);
    }
  }
  aba.celulas.sort((a, b) => {
    const p = partesEndereco(a.end);
    const q = partesEndereco(b.end);
    return p.lin - q.lin || p.col - q.col;
  });

  aba.mesclagens = filhos(filho(ws, "mergeCells"), "mergeCell").map((m) => m.attrs.ref).sort((a, b) => {
    const p = partesEndereco(a.split(":")[0]);
    const q = partesEndereco(b.split(":")[0]);
    return p.lin - q.lin || p.col - q.col || a.localeCompare(b);
  });
  aba.filtro = filho(ws, "autoFilter")?.attrs.ref ?? null;
  aba.validacoes = lerValidacoes(ws);
  if (filho(ws, "sheetProtection")) aba.protegida = true;
  return aba;
}

const PARTES_EXTRAS = /(drawings|media|comments|tables|vmlDrawing|printerSettings|vbaProject|externalLinks|pivot|charts|embeddings)/;

export async function retratoXlsx(bytes: Uint8Array | Buffer): Promise<RetratoXlsx> {
  const zip = await JSZip.loadAsync(bytes);
  const wbXml = await texto(zip, "xl/workbook.xml");
  if (!wbXml) throw new Error("xlsx sem xl/workbook.xml");
  const wb = lerXml(wbXml);

  const relsXml = await texto(zip, "xl/_rels/workbook.xml.rels");
  const alvos = new Map<string, string>();
  if (relsXml) for (const r of filhos(lerXml(relsXml), "Relationship")) alvos.set(r.attrs.Id, caminhoRelativo("xl/workbook.xml", r.attrs.Target));

  const ssXml = await texto(zip, "xl/sharedStrings.xml");
  const strings = ssXml ? filhos(lerXml(ssXml), "si").map(textoDeSi) : [];
  const estilos = lerEstilos(await texto(zip, "xl/styles.xml"));

  const abas: AbaRetrato[] = [];
  for (const s of filhos(filho(wb, "sheets"), "sheet")) {
    const alvo = alvos.get(attrLocal(s, "id") ?? "");
    const xml = alvo ? await texto(zip, alvo) : null;
    if (!xml) throw new Error(`aba "${s.attrs.name}" sem planilha em ${alvo}`);
    abas.push(lerAba(s.attrs.name, s.attrs.state, xml, strings, estilos));
  }

  const nomesDefinidos = filhos(filho(wb, "definedNames"), "definedName")
    .map((d) => ({
      nome: d.attrs.name,
      ...(d.attrs.localSheetId !== undefined ? { aba: abas[parseInt(d.attrs.localSheetId, 10)]?.nome } : {}),
      valor: d.texto,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome) || (a.aba ?? "").localeCompare(b.aba ?? ""));

  const coreXml = await texto(zip, "docProps/core.xml");
  const propriedades: RetratoXlsx["propriedades"] = { temDataCriacao: false };
  if (coreXml) {
    const core = lerXml(coreXml);
    const pega = (n: string) => filho(core, n)?.texto;
    if (pega("creator")) propriedades.criador = pega("creator");
    if (pega("lastModifiedBy")) propriedades.ultimoModificadoPor = pega("lastModifiedBy");
    if (pega("title")) propriedades.titulo = pega("title");
    propriedades.temDataCriacao = !!pega("created");
  }

  const partesExtras = Object.keys(zip.files).filter((n) => !zip.files[n].dir && PARTES_EXTRAS.test(n)).sort();
  return { propriedades, fontePadrao: estilos.fontePadrao, nomesDefinidos, abas, partesExtras };
}

// ---------------------------------------------------------------------------------------------
// Serialização estável (uma linha por célula, para diffs legíveis)
// ---------------------------------------------------------------------------------------------

export function serializarRetrato(valor: unknown, recuo = ""): string {
  const compacto = JSON.stringify(valor);
  if (compacto === undefined) return "null";
  if (valor === null || typeof valor !== "object" || compacto.length <= 110) return compacto;
  const prox = `${recuo}  `;
  if (Array.isArray(valor)) {
    return `[\n${valor.map((v) => `${prox}${serializarRetrato(v, prox)}`).join(",\n")}\n${recuo}]`;
  }
  const itens = Object.entries(valor as Record<string, unknown>).filter(([, v]) => v !== undefined);
  return `{\n${itens.map(([k, v]) => `${prox}${JSON.stringify(k)}: ${serializarRetrato(v, prox)}`).join(",\n")}\n${recuo}}`;
}

/** Retrato serializado, com quebra de linha final: é o que `toMatchFileSnapshot` grava. */
export async function retratoTexto(bytes: Uint8Array | Buffer): Promise<string> {
  return `${serializarRetrato(await retratoXlsx(bytes))}\n`;
}
