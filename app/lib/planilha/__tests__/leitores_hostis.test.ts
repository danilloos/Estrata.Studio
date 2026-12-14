import { describe, it, expect, vi } from "vitest";
import * as XLSX from "xlsx";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ErroPlanilha, gerarPlanilhaMalha, lerPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { ErroPlanilhaSondagens, lerArquivoSondagens } from "@/lib/sondagem/planilha_xlsx";
import { LINHA_1048576, MESCLAGEM_GIGANTE, SHEET1, alterarEntrada } from "./_xlsx_hostil";

/**
 * Prova que os leitores reais recusam o arquivo hostil ANTES de chamar `XLSX.read` (SheetJS; antes da
 * troca da biblioteca o espião era o `load` do ExcelJS). O espião deixa a chamada passar para o código
 * real: sem a conferência, o arquivo seria lido de verdade.
 */
vi.mock("xlsx", async (importOriginal) => {
  const real = await importOriginal<typeof import("xlsx")>();
  return { ...real, read: vi.fn(real.read) };
});

const MODELO = readFileSync(path.join(process.cwd(), "public/modelos/modelo-sondagens.xlsx"));
const MENSAGEM = /fora dos limites aceitos.*modelo/i;

const casos: Array<[string, (xml: string) => string]> = [
  ["mesclagem A1:XFD1048576", (xml) => xml.replace("</sheetData>", `</sheetData>${MESCLAGEM_GIGANTE}`)],
  ["linha 1048576", (xml) => xml.replace("</sheetData>", `${LINHA_1048576}</sheetData>`)],
];

async function semChamarLeitura(acao: () => Promise<unknown>, erro: new (...a: never[]) => Error) {
  const spy = vi.mocked(XLSX.read);
  spy.mockClear();
  await expect(acao()).rejects.toThrow(MENSAGEM);
  await expect(acao()).rejects.toBeInstanceOf(erro);
  expect(spy).not.toHaveBeenCalled();
}

describe("leitores recusam xlsx fora dos limites sem chamar o SheetJS", () => {
  for (const [nome, alterar] of casos) {
    it(`sondagens: ${nome}`, async () => {
      const bytes = await alterarEntrada(MODELO, SHEET1, alterar);
      await semChamarLeitura(() => lerArquivoSondagens(bytes, "x.xlsx"), ErroPlanilhaSondagens);
    });

    it(`malha: ${nome}`, async () => {
      const base = await gerarPlanilhaMalha([]);
      const bytes = await alterarEntrada(base, SHEET1, alterar);
      await semChamarLeitura(() => lerPlanilhaMalha(bytes), ErroPlanilha);
    });
  }
});
