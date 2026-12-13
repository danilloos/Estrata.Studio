import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ErroPlanilha, gerarPlanilhaMalha, lerPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { ErroPlanilhaSondagens, lerArquivoSondagens } from "@/lib/sondagem/planilha_xlsx";
import { LINHA_1048576, MESCLAGEM_GIGANTE, SHEET1, alterarEntrada } from "./_xlsx_hostil";

/**
 * Prova que os leitores reais recusam o arquivo hostil ANTES de chamar o `load` do ExcelJS.
 * Sem a conferência, o `load` (que o espião deixa passar para o código real) esgota a memória:
 * rode com `NODE_OPTIONS=--max-old-space-size=256` para ver o processo cair em vez de passar.
 */
const MODELO = readFileSync(path.join(process.cwd(), "public/modelos/modelo-sondagens.xlsx"));
const proto = () => Object.getPrototypeOf(new ExcelJS.Workbook().xlsx) as { load: (...a: unknown[]) => unknown };
const MENSAGEM = /fora dos limites aceitos.*modelo/i;

const casos: Array<[string, (xml: string) => string]> = [
  ["mesclagem A1:XFD1048576", (xml) => xml.replace("</sheetData>", `</sheetData>${MESCLAGEM_GIGANTE}`)],
  ["linha 1048576", (xml) => xml.replace("</sheetData>", `${LINHA_1048576}</sheetData>`)],
];

async function semChamarLoad(acao: () => Promise<unknown>, erro: new (...a: never[]) => Error) {
  const spy = vi.spyOn(proto(), "load");
  try {
    await expect(acao()).rejects.toThrow(MENSAGEM);
    await expect(acao()).rejects.toBeInstanceOf(erro);
    expect(spy).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
}

describe("leitores recusam xlsx fora dos limites sem chamar o ExcelJS", () => {
  for (const [nome, alterar] of casos) {
    it(`sondagens: ${nome}`, async () => {
      const bytes = await alterarEntrada(MODELO, SHEET1, alterar);
      await semChamarLoad(() => lerArquivoSondagens(bytes, "x.xlsx"), ErroPlanilhaSondagens);
    });

    it(`malha: ${nome}`, async () => {
      const base = await gerarPlanilhaMalha([]);
      const bytes = await alterarEntrada(base, SHEET1, alterar);
      await semChamarLoad(() => lerPlanilhaMalha(bytes), ErroPlanilha);
    });
  }
});
