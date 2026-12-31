/**
 * Tabela das linhas de registro no laudo PDF (T-247): FE04 furos, FE18, FE21 e FE24.
 *
 * Antes, o laudo imprimia o array de linhas como JSON cru. Aqui monta o texto de cada célula, puro e
 * sem react-pdf (testável sem renderizar): recalcula as colunas de fórmula com os atributos da ficha e
 * os `lim_*` aplicados (mesmo caminho da grade), e escreve o status em palavras.
 */
import type { Campo, LogRowColuna } from "@/lib/domain/ficha_catalogo/_types";
import { calcularLinhasLog, linhaLogVazia } from "@/lib/domain/ficha_catalogo/_helpers";
import { formatDate, formatDecimal, formatDecimalVariavel } from "@/lib/domain/format";

export interface TabelaLogPdf {
  colunas: string[];
  linhas: string[][];
  /** Coluna de número (alinha à direita); status é palavra. */
  numericas: boolean[];
}

const VAZIO = "—";

/** Coluna de status por convenção do catálogo: nome termina em `_status`, valor 1 aprovado, 0 reprovado. */
function ehStatus(coluna: LogRowColuna): boolean {
  return coluna.name.endsWith("_status");
}

function celula(coluna: LogRowColuna, valor: unknown): string {
  if (valor === null || valor === undefined || valor === "") return VAZIO;
  if (ehStatus(coluna)) {
    if (valor === 1) return "Aprovado";
    if (valor === 0) return "Reprovado";
    return VAZIO;
  }
  if (coluna.tipo === "number") {
    if (typeof valor !== "number" || !Number.isFinite(valor)) return VAZIO;
    return coluna.decimals === undefined ? formatDecimalVariavel(valor) : formatDecimal(valor, coluna.decimals);
  }
  if (coluna.tipo === "date" && typeof valor === "string") return formatDate(valor) ?? VAZIO;
  return String(valor);
}

/**
 * @param campo     campo `table_log_rows` da ficha
 * @param linhasRaw valor salvo em `resultado_bruto[campo.name]` (lista de linhas)
 * @param contexto  atributos + resultado bruto + calculado da ficha (as fórmulas leem constantes dela)
 * @param limites   `lim_*` aplicados à ficha
 */
export function montarTabelaLogPdf(
  campo: Campo,
  linhasRaw: unknown,
  contexto: Readonly<Record<string, unknown>>,
  limites: Readonly<Record<string, number>>
): TabelaLogPdf {
  const colunas = campo.logRowsConfig?.colunas ?? [];
  const cruas = Array.isArray(linhasRaw) ? (linhasRaw as Record<string, unknown>[]) : [];
  const preenchidas = cruas.filter((l) => !linhaLogVazia(colunas, l));
  const calculadas = calcularLinhasLog(colunas, contexto, preenchidas, limites);
  return {
    colunas: colunas.map((c) => c.label),
    numericas: colunas.map((c) => c.tipo === "number" && !ehStatus(c)),
    linhas: calculadas.map((linha) => colunas.map((c) => celula(c, linha[c.name]))),
  };
}
