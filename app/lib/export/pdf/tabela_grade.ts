/**
 * Tabela interna de um campo no laudo PDF: réplicas (leitura × corpo de prova) e peneiras (uma coluna).
 * Mesma grade do Excel (`tabelaGrade` em `../excel/generico.ts`); aqui só o texto de cada célula, sem react-pdf.
 */
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";
import { rotuloDaColuna, rotuloDaLinha } from "@/lib/domain/ficha_catalogo/_rotulos";
import { formatDecimalAte } from "@/lib/domain/format";

export interface TabelaGradePdf {
  /** Cabeçalho das leituras; a primeira coluna da tabela é o nome da linha. */
  colunas: string[];
  linhas: { rotulo: string; valores: string[] }[];
}

const VAZIO = "—";

function mapa(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function celula(valor: unknown): string {
  if (valor === null || valor === undefined || valor === "") return VAZIO;
  return typeof valor === "number" ? formatDecimalAte(valor) : String(valor);
}

/** `null` = campo sem tabela interna. `linhas` vazia = nenhuma leitura lançada. */
export function montarTabelaGradePdf(campo: Campo, valor: unknown): TabelaGradePdf | null {
  const tc = campo.tableConfig;
  if (!tc) return null;
  const peneiras = campo.tipo === "table_9peneiras";
  const dados = mapa(mapa(valor)[tc.sourceField ?? (peneiras ? "retida_acumulada" : "values")]);
  const cols = tc.cols ?? [];
  const linhas = tc.rows.map((row) => ({
    rotulo: rotuloDaLinha(tc, row),
    valores: peneiras ? [celula(dados[row])] : cols.map((col) => celula(mapa(dados[col])[row])),
  }));
  return {
    colunas: peneiras ? ["Retida acumulada"] : cols.map((c) => rotuloDaColuna(tc, c)),
    linhas: linhas.some((l) => l.valores.some((v) => v !== VAZIO)) ? linhas : [],
  };
}
