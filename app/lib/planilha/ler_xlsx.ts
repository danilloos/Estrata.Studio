import "server-only";
import * as XLSX from "xlsx";

/**
 * Leitura de xlsx ENVIADO por usuário, com o SheetJS (pacote oficial do fabricante, só no servidor).
 *
 * Devolve, por aba (na ordem das abas), só as linhas com algum valor e, em cada linha, só as células
 * com valor — o mesmo desenho que o leitor antigo (exceljs: `eachRow` / `eachCell`) entregava aos
 * leitores de sondagem e de malha. As diferenças entre as bibliotecas ficam todas AQUI:
 *
 * - Data: o SheetJS, com `cellDates`, soma 1 dia antes de 1900-03-01, arredonda diferente e muda com o
 *   fuso em alguns formatos. Por isso `cellDates` fica DESLIGADO: o número serial vem cru e a data sai da
 *   mesma conta do exceljs (`Math.round`, calendário 1900 ou 1904), quando o formato da célula é de data
 *   pela mesma regra do exceljs (`ehFormatoData`).
 * - Mesclagem: o exceljs repete o valor do mestre nas demais células da faixa; o SheetJS as deixa vazias.
 *   Aqui o valor é repetido a partir de `!merges`; mesclagem sobreposta é arquivo inválido (o exceljs
 *   também recusava).
 * - Erro de célula (`#N/A`...) vira `{ error }`; fórmula vira o valor em cache (sem cache, a célula some,
 *   como o leitor já tratava: valor vazio).
 * - Nada é avaliado: fórmulas, HTML, estilos e macros ficam desligados.
 */

export type ValorXlsx = string | number | boolean | Date | { error: string } | null;
export type CelulasXlsx = Map<number, ValorXlsx>;

export interface LinhaXlsx {
  numero: number;
  celulas: CelulasXlsx;
}

export interface AbaXlsx {
  nome: string;
  /** Só as linhas com algum valor, em ordem crescente de número. */
  linhas: LinhaXlsx[];
  porNumero: Map<number, LinhaXlsx>;
}

/** Teto de células replicadas por mesclagem (a conferência prévia já recusa faixas gigantes). */
const MAX_CELULAS_MESCLADAS = 250_000;

/** Mesma regra do exceljs (`utils.isDateFmt`): tira `[...]` e texto entre aspas, procura letra de data. */
export function ehFormatoData(formato: string | number | undefined): boolean {
  if (typeof formato !== "string" || !formato) return false;
  const f = formato.replace(/\[[^\]]*]/g, "").replace(/"[^"]*"/g, "");
  return /[ymdhMsb]+/.test(f);
}

/** Mesma conta do exceljs (`utils.excelToDate`). */
export function serialParaData(serial: number, date1904: boolean): Date {
  return new Date(Math.round((serial - 25569 + (date1904 ? 1462 : 0)) * 24 * 3600 * 1000));
}

function valorDaCelula(cel: XLSX.CellObject, date1904: boolean): ValorXlsx | undefined {
  switch (cel.t) {
    case "s":
      return String(cel.v ?? "");
    case "n": {
      const n = Number(cel.v);
      if (!ehFormatoData(cel.z)) return n;
      const data = serialParaData(n, date1904);
      return Number.isNaN(data.getTime()) ? n : data;
    }
    case "b":
      return Boolean(cel.v);
    case "e":
      return { error: "#ERRO" };
    default:
      return undefined; // "z" (célula vazia) e tipos que o app não usa
  }
}

export function lerXlsx(bytes: Buffer): AbaXlsx[] {
  const wb = XLSX.read(bytes, {
    type: "buffer",
    cellDates: false,
    cellNF: true, // dá o formato da célula (para saber se o número é data)
    cellText: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    bookVBA: false,
    bookProps: false,
    dense: true,
  });
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);

  const abas: AbaXlsx[] = [];
  for (const nome of wb.SheetNames) {
    const ws = wb.Sheets[nome];
    const dados = (ws?.["!data"] ?? []) as Array<Array<XLSX.CellObject | undefined> | undefined>;

    const grade = new Map<number, CelulasXlsx>(); // número da linha (1-based) → coluna (1-based) → valor
    const celulasDa = (r: number) => {
      let c = grade.get(r);
      if (!c) grade.set(r, (c = new Map()));
      return c;
    };

    dados.forEach((linha, r) => {
      linha?.forEach((cel, c) => {
        if (!cel) return;
        const v = valorDaCelula(cel, date1904);
        if (v !== undefined) celulasDa(r + 1).set(c + 1, v);
      });
    });

    // Mesclagem: o valor do mestre vale para toda a faixa (o mestre mantém o próprio).
    const ocupadas = new Set<number>();
    let replicadas = 0;
    for (const m of ws?.["!merges"] ?? []) {
      const mestre = grade.get(m.s.r + 1)?.get(m.s.c + 1) ?? null;
      for (let r = m.s.r; r <= m.e.r; r++) {
        for (let c = m.s.c; c <= m.e.c; c++) {
          const chave = r * 16_384 + c;
          if (ocupadas.has(chave)) throw new Error("mesclagens sobrepostas");
          ocupadas.add(chave);
          if (++replicadas > MAX_CELULAS_MESCLADAS) throw new Error("mesclagens grandes demais");
          if (r !== m.s.r || c !== m.s.c) celulasDa(r + 1).set(c + 1, mestre);
        }
      }
    }

    const linhas = [...grade]
      .filter(([, celulas]) => celulas.size > 0)
      .sort((a, b) => a[0] - b[0])
      .map(([numero, celulas]) => ({
        numero,
        celulas: new Map([...celulas].sort((a, b) => a[0] - b[0])),
      }));
    abas.push({ nome, linhas, porNumero: new Map(linhas.map((l) => [l.numero, l])) });
  }
  return abas;
}
