/**
 * Excel de todas as fichas (T-233, RF004; T-283 S2: também FE02, FE17, FE19, FE20, FE22, FE33 e FE34).
 *
 * Monta a planilha direto da spec do catálogo, então vale para qualquer ficha futura e não depende
 * de planilha externa. Aba "Ficha": cabeçalho comum, atributos, entradas e resultados calculados.
 * Spec com `abas` (FE02, FE20): uma aba por seção, com as entradas, tabelas e cálculos dela.
 * Uma aba extra por campo de linhas de registro (colunas recalculadas como na grade e no laudo).
 */
import ExcelJS from "exceljs";
import { NOME_PRODUTO } from "@/lib/brand";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import type { Campo, FichaSpec, LogRowColuna } from "@/lib/domain/ficha_catalogo/_types";
import { calcular, calcularLinhasLog, comDefaultsDeSelect, getSpec, linhaLogVazia } from "@/lib/domain/ficha_catalogo/_helpers";
import { dataHoraDaDecisao } from "@/lib/ficha/decisao";
import { FICHA_STATUS_LABEL } from "@/lib/ficha/status";
import { formatDate } from "@/lib/domain/format";
import { rotuloFaixa, rotuloPista } from "@/lib/trecho/status";
import { palavraDaSaida, rotuloDaColuna, rotuloDaLinha, rotuloDaSaida } from "@/lib/domain/ficha_catalogo/_rotulos";
import { writeWorkbookToBuffer } from "./_helpers";

export const FES_EXCEL_GENERICO = [
  "FE02", "FE07", "FE08", "FE09", "FE12", "FE14", "FE15", "FE17", "FE18", "FE19", "FE20", "FE21", "FE22", "FE24", "FE33", "FE34",
] as const;

const VAZIO = "—";
const AZUL = "FF1F3A5F";

type Linha = (string | number | null)[];

const ISO_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Valor de célula: status vira palavra; vazio vira traço; número continua número (Excel soma e ordena). */
function celula(nome: string, valor: unknown): string | number {
  const palavra = palavraDaSaida(nome, valor === "" ? null : valor);
  if (palavra !== null) return palavra;
  if (valor === null || valor === undefined || valor === "") return VAZIO;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : VAZIO;
  if (typeof valor === "boolean") return valor ? "Sim" : "Não";
  if (typeof valor === "string" && ISO_DATA.test(valor)) return formatDate(valor) ?? valor;
  return String(valor);
}

/** Rótulo com unidade, sem duplicar quando o próprio rótulo já traz "(unidade)". */
function rotulo(c: { label: string; unidade?: string }): string {
  if (!c.unidade || c.label.includes(`(${c.unidade})`)) return c.label;
  return `${c.label} (${c.unidade})`;
}

function titulo(ws: ExcelJS.Worksheet, texto: string, colunas: number) {
  const r = ws.addRow([texto]);
  ws.mergeCells(r.number, 1, r.number, Math.max(colunas, 2));
  r.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };
}

function secao(ws: ExcelJS.Worksheet, texto: string) {
  ws.addRow([]);
  const r = ws.addRow([texto]);
  r.font = { bold: true, color: { argb: AZUL } };
}

function cabecalhoTabela(ws: ExcelJS.Worksheet, cols: string[]) {
  const r = ws.addRow(cols);
  r.font = { bold: true };
  r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF5" } };
}

function campoEscalar(c: Campo): boolean {
  return !c.oculto && c.tipo !== "table_log_rows" && c.tipo !== "table_replicates" && c.tipo !== "table_9peneiras" && c.tipo !== "polynomial_lookup" && c.tipo !== "formula_output";
}

/** Nome de aba do Excel: até 31 caracteres, sem os símbolos que ele recusa. */
function nomeDaAba(texto: string): string {
  return texto.slice(0, 31).replace(/[\\/?*[\]:]/g, " ");
}

/** Campo `select` mostra o rótulo da opção (não o código guardado). */
function valorDoCampo(c: Campo, valor: unknown): string | number {
  const opcao = c.tipo === "select" ? c.options?.find((o) => o.value === valor) : undefined;
  return celula(c.name, opcao ? opcao.label : valor);
}

function mapa(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** Tabelas de réplicas (linha × CP) e de peneiras (linha única), em grade. */
function tabelaGrade(ws: ExcelJS.Worksheet, c: Campo, valor: unknown) {
  const tc = c.tableConfig;
  if (!tc) return;
  secao(ws, c.label);
  if (c.tipo === "table_replicates") {
    const cols = tc.cols ?? [];
    const dados = mapa(mapa(valor)[tc.sourceField ?? "values"]);
    cabecalhoTabela(ws, ["", ...cols.map((x) => rotuloDaColuna(tc, x))]);
    for (const row of tc.rows) {
      ws.addRow([rotuloDaLinha(tc, row), ...cols.map((col) => celula(row, mapa(dados[col])[row]))]);
    }
  } else if (c.tipo === "table_9peneiras") {
    const dados = mapa(mapa(valor)[tc.sourceField ?? "retida_acumulada"]);
    cabecalhoTabela(ws, ["Peneira", "Retida acumulada"]);
    for (const row of tc.rows) ws.addRow([rotuloDaLinha(tc, row), celula(row, dados[row])]);
  }
}

/** Entradas escalares do ensaio e tabelas em grade de uma lista de campos. */
function dadosDoEnsaio(ws: ExcelJS.Worksheet, campos: readonly Campo[], bruto: Record<string, unknown>) {
  const escalares = campos.filter(campoEscalar);
  if (escalares.length) {
    secao(ws, "Dados do ensaio");
    for (const c of escalares) ws.addRow([rotulo(c), valorDoCampo(c, bruto[c.name])]);
  }
  for (const c of campos) if (!c.oculto && c.tableConfig) tabelaGrade(ws, c, bruto[c.name]);
}

/** Saídas calculadas que têm valor, uma linha cada. Sem nenhuma, a seção não aparece. */
function saidasComValor(
  ws: ExcelJS.Worksheet,
  spec: FichaSpec,
  calc: Record<string, unknown>,
  saidas: readonly string[],
  secaoTitulo: string
) {
  const comValor = saidas.filter((o) => calc[o] !== null && calc[o] !== undefined);
  if (!comValor.length) return;
  secao(ws, secaoTitulo);
  for (const o of comValor) ws.addRow([rotuloDaSaida(spec, o), celula(o, calc[o])]);
}

function abaLog(wb: ExcelJS.Workbook, c: Campo, contexto: Record<string, unknown>, bruto: unknown, limites: Record<string, number>) {
  const colunas: readonly LogRowColuna[] = c.logRowsConfig?.colunas ?? [];
  const ws = wb.addWorksheet(nomeDaAba(c.label.split(" (")[0]));
  cabecalhoTabela(ws, ["#", ...colunas.map(rotulo)]);
  const cruas = Array.isArray(bruto) ? (bruto as Record<string, unknown>[]) : [];
  const preenchidas = cruas.filter((l) => !linhaLogVazia(colunas, l));
  const calc = calcularLinhasLog(colunas, contexto, preenchidas, limites);
  calc.forEach((linha, i) => ws.addRow([i + 1, ...colunas.map((col) => celula(col.name, linha[col.name]))]));
  ws.columns.forEach((col) => (col.width = 16));
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export async function buildExcelGenerico(feCode: string, ficha: FichaDetalheRow): Promise<Buffer> {
  const spec: FichaSpec | null = getSpec(feCode, ficha.variante ?? undefined);
  if (!spec) throw new Error(`[export/excel] FE ${feCode} sem spec no catálogo`);

  const wb = new ExcelJS.Workbook();
  wb.creator = NOME_PRODUTO;
  const ws = wb.addWorksheet("Ficha");
  ws.columns = [{ width: 38 }, { width: 24 }, { width: 24 }, { width: 24 }];
  titulo(ws, `${spec.fe_code} — ${spec.titulo}`, 4);
  ws.addRow([`Norma: ${spec.norma_principal}`]);

  secao(ws, "Identificação");
  const cab: [string, unknown][] = [
    ["Código", ficha.codigo_exibicao ?? ficha.unique_id], ["Unidade", ficha.unidade], ["Obra", ficha.obra],
    ["Contrato", ficha.contrato], ["Rodovia", ficha.rodovia], ["Pista", rotuloPista(ficha.pista)], ["Estaca / km", ficha.estaca_km],
    ["Faixa", rotuloFaixa(ficha.faixa)], ["Posição", ficha.posicao], ["Registro", ficha.registro_num],
    ["Data da coleta", ficha.data_coleta], ["Data do ensaio", ficha.data_ensaio], ["Hora do ensaio", ficha.hora_ensaio],
    ["Status", FICHA_STATUS_LABEL[ficha.status] ?? ficha.status], ["Versão", ficha.versao],
  ];
  if (ficha.amostra_laudo) cab.push(["Amostra", ficha.amostra_laudo]);
  if (ficha.validado_por) cab.push(["Validado por", ficha.validado_por]);
  if (ficha.validado_em) cab.push(["Validado em", dataHoraDaDecisao(ficha.validado_em)]);
  const variante = ficha.variante ? spec.variantes?.find((v) => v.code === ficha.variante) : undefined;
  if (variante) cab.splice(1, 0, ["Variante", variante.label]);
  for (const [k, v] of cab) ws.addRow([k, celula(k, v)]);

  // Atributo que repete um dado do cabeçalho (obra, contrato, datas) não entra de novo.
  const jaNoCabecalho = new Set(cab.map(([k]) => k.toLowerCase()));
  const atr = spec.atributos.filter((c) => campoEscalar(c) && !jaNoCabecalho.has(c.label.toLowerCase()));
  if (atr.length) {
    secao(ws, "Atributos");
    for (const c of atr) ws.addRow([rotulo(c), valorDoCampo(c, ficha.atributos?.[c.name])]);
  }

  const bruto = ficha.resultado_bruto ?? {};
  // Spec com abas: o que uma aba reivindica sai na aba dela; o resto fica na aba Ficha.
  const abas = spec.abas ?? [];
  const reivindicados = new Set(abas.flatMap((a) => a.campos));
  dadosDoEnsaio(ws, spec.resultado_bruto.filter((c) => !reivindicados.has(c.name)), bruto);

  // Resultados: recalcula com os `lim_*` da foto da ficha, igual ao laudo.
  const limites = (ficha.limites_aplicados ?? {}) as Record<string, number>;
  const contexto = comDefaultsDeSelect([...spec.atributos, ...spec.resultado_bruto], { ...(ficha.atributos ?? {}), ...bruto, ...limites });
  const calc = ficha.resultado_calc ?? calcular(spec, contexto);
  const principais = spec.outputs_principais?.length ? spec.outputs_principais : spec.formulas.map((f) => f.output);
  if (principais.length) {
    secao(ws, "Resultados");
    for (const o of principais) ws.addRow([rotuloDaSaida(spec, o), celula(o, calc[o])]);
  }
  // Cálculo fora dos principais e fora das abas: sai só se tem valor (sem linha de traço).
  const jaMostrados = new Set([...principais, ...reivindicados]);
  saidasComValor(ws, spec, calc, spec.formulas.map((f) => f.output).filter((o) => !jaMostrados.has(o)), "Demais resultados");

  for (const aba of abas) {
    const wa = wb.addWorksheet(nomeDaAba(aba.label));
    wa.columns = [{ width: 38 }, { width: 24 }, { width: 24 }, { width: 24 }];
    titulo(wa, `${spec.fe_code} — ${aba.label}`, 4);
    const nomes = new Set(aba.campos);
    dadosDoEnsaio(wa, spec.resultado_bruto.filter((c) => nomes.has(c.name)), bruto);
    saidasComValor(wa, spec, calc, spec.formulas.map((f) => f.output).filter((o) => nomes.has(o)), "Resultados");
  }

  if (ficha.motivo_reprovacao) {
    secao(ws, "Motivo da reprovação");
    ws.addRow([ficha.motivo_reprovacao]);
  }
  const inc = ficha.inconsistencias ?? [];
  if (inc.length) {
    secao(ws, "Inconsistências");
    for (const i of inc) ws.addRow([i.severidade, i.mensagem]);
  }

  for (const c of spec.resultado_bruto) {
    if (c.tipo === "table_log_rows" && !c.oculto) abaLog(wb, c, contexto, bruto[c.name], limites);
  }
  return writeWorkbookToBuffer(wb);
}
