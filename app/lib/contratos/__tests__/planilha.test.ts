import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { lerPlanilhaServicos } from "../planilha";

type Celula = string | number | null;

/** Planilha só com o que o teste pede: serviços e preços são inventados. */
async function xlsx(linhas: Celula[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Servicos");
  for (const l of linhas) ws.addRow(l);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const CABECALHO = ["Código", "Descrição", "Unidade", "Quantidade", "Preço", "Aditivo"];

describe("lerPlanilhaServicos", () => {
  it("vírgula decimal, cabeçalho com acento e caixa diferente, linha vazia ignorada", async () => {
    const bytes = await xlsx([
      ["CÓDIGO", "descrição", "UNIDADE", "Quantidade", "PREÇO"],
      ["S-01", "Serviço de teste um", "m2", "1.234,5", "10,25"],
      [null, null, null, null, null],
      ["S-02", "Serviço de teste dois", "T", 2.5, "3.5"],
    ]);
    const r = await lerPlanilhaServicos(bytes, "teste.xlsx");
    expect(r.erro).toBeUndefined();
    expect(r.problemas).toEqual([]);
    expect(r.linhas).toEqual([
      { codigo: "S-01", descricao: "Serviço de teste um", unidade: "m2", quantidade: 1234.5, preco: 10.25, aditivo: null, linha: 2 },
      { codigo: "S-02", descricao: "Serviço de teste dois", unidade: "t", quantidade: 2.5, preco: 3.5, aditivo: null, linha: 4 },
    ]);
  });

  it("coluna de aditivo é opcional e vale quando preenchida", async () => {
    const bytes = await xlsx([CABECALHO, ["S-01", "Serviço de teste", "m3", 10, 5, "Aditivo 1"]]);
    const r = await lerPlanilhaServicos(bytes, "teste.xlsx");
    expect(r.problemas).toEqual([]);
    expect(r.linhas[0].aditivo).toBe("Aditivo 1");
  });

  it("unidade fora da lista, preço zero, código vazio e código+aditivo repetido viram problema com o número da linha", async () => {
    const bytes = await xlsx([
      CABECALHO,
      ["S-01", "Serviço de teste um", "m2", 10, 5, null], // linha 2: boa
      ["S-02", "Serviço de teste dois", "km", 10, 5, null], // linha 3: unidade
      ["S-03", "Serviço de teste três", "m", 10, 0, null], // linha 4: preço zero
      [null, "Serviço sem código", "m", 10, 5, null], // linha 5: código vazio
      ["S-01", "Repetido", "m2", 10, 5, null], // linha 6: repete a linha 2
      ["S-01", "Aditivo do um", "m2", 4, 5, "Aditivo 1"], // linha 7: mesmo código, aditivo diferente: vale
    ]);
    const r = await lerPlanilhaServicos(bytes, "teste.xlsx");
    expect(r.problemas.map((p) => p.linha)).toEqual([3, 4, 5, 6]);
    expect(r.problemas[0].mensagem).toMatch(/unidade/i);
    expect(r.problemas[1].mensagem).toMatch(/preço/i);
    expect(r.problemas[2].mensagem).toMatch(/código/i);
    expect(r.problemas[3].mensagem).toMatch(/linha 2/);
    expect(r.linhas.map((l) => l.linha)).toEqual([2, 7]);
  });

  it("quantidade zero ou texto vira problema", async () => {
    const bytes = await xlsx([CABECALHO, ["S-01", "Serviço de teste", "m", 0, 5, null], ["S-02", "Serviço de teste", "m", "muito", 5, null]]);
    const r = await lerPlanilhaServicos(bytes, "teste.xlsx");
    expect(r.problemas.map((p) => [p.linha, /quantidade/i.test(p.mensagem)])).toEqual([[2, true], [3, true]]);
  });

  it("falta coluna obrigatória: erro do arquivo, sem linhas", async () => {
    const bytes = await xlsx([["Código", "Descrição", "Unidade", "Quantidade"], ["S-01", "Serviço de teste", "m", 1]]);
    const r = await lerPlanilhaServicos(bytes, "teste.xlsx");
    expect(r.erro).toMatch(/preco/i);
    expect(r.linhas).toEqual([]);
  });

  it("arquivo que não é xlsx e arquivo vazio dão erro, sem lançar", async () => {
    expect((await lerPlanilhaServicos(Buffer.from("codigo;preco\n"), "dados.xlsx")).erro).toBeTruthy();
    expect((await lerPlanilhaServicos(Buffer.alloc(0), "vazio.xlsx")).erro).toBeTruthy();
  });

  it("planilha só com o cabeçalho dá erro de arquivo sem serviço", async () => {
    const r = await lerPlanilhaServicos(await xlsx([CABECALHO]), "teste.xlsx");
    expect(r.erro).toMatch(/nenhum serviço/i);
  });
});
