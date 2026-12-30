import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { gerarPlanilhaMalha, lerPlanilhaMalha, ErroPlanilha } from "../planilha_xlsx";
import { calcularDiff, type MarcoPlanilha } from "@/lib/domain/malha/planilha";

const marcos: MarcoPlanilha[] = [
  {
    rodovia: "BR-116/BA",
    uf: "BA",
    km: 422.5,
    rodovia_coincidente: null,
    km_coincidente: null,
    lon: -38.9652694832,
    lat: -12.2229857134,
    atributos: { km_snv: 422.871, acostamento_atual: true, zona: "Rural" },
    extras: { "Situação (SNV)": "Divergente (>100 m ou >150 m)" },
  },
  {
    rodovia: "BR-116/BA",
    uf: "BA",
    km: 422.6,
    rodovia_coincidente: null,
    km_coincidente: null,
    lon: -38.965,
    lat: -12.224,
    atributos: { zona: "Urbana" },
    extras: {},
  },
];

describe("T-169 f4 gerarPlanilhaMalha / lerPlanilhaMalha", () => {
  it("roundtrip: exportar e ler de volta sem edição = diff vazio", async () => {
    const buf = await gerarPlanilhaMalha(marcos);
    const { cabecalho, linhas } = await lerPlanilhaMalha(buf);
    const r = calcularDiff(
      cabecalho,
      linhas,
      marcos.map((m, i) => ({ id: `m${i}`, rodovia: m.rodovia, km: m.km, atributos: m.atributos, extras: m.extras }))
    );
    expect(r).toEqual({ alteracoes: [], erros: [], semMudanca: 2 });
  });

  it("fase 2: o autor da planilha é o nome novo do produto", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await gerarPlanilhaMalha(marcos)) as unknown as ArrayBuffer);
    expect(wb.creator).toBe("PaviTrack.Studio");
  });

  it("aba de instruções acompanha a planilha e o cabeçalho fica congelado", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await gerarPlanilhaMalha(marcos)) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Malha", "Instruções"]);
    expect(wb.getWorksheet("Malha")!.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
  });

  it("edição feita no Excel aparece no diff com a linha certa", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await gerarPlanilhaMalha(marcos)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Malha")!;
    const colZona = (ws.getRow(1).values as string[]).indexOf("Zona");
    ws.getRow(3).getCell(colZona).value = "Rural";
    const editado = Buffer.from(await wb.xlsx.writeBuffer());

    const { cabecalho, linhas } = await lerPlanilhaMalha(editado);
    const r = calcularDiff(cabecalho, linhas, [
      { id: "m0", rodovia: "BR-116/BA", km: 422.5, atributos: marcos[0].atributos, extras: marcos[0].extras },
      { id: "m1", rodovia: "BR-116/BA", km: 422.6, atributos: { zona: "Urbana" }, extras: {} },
    ]);
    expect(r.alteracoes).toEqual([
      expect.objectContaining({ id: "m1", linha: 3, mudancas: [{ campo: "Zona", antes: "Urbana", depois: "Rural" }] }),
    ]);
  });

  it("lê fórmula pelo resultado e texto rico pelo texto", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Malha");
    ws.addRow(["Rodovia", "Km", "Km SNV (DNIT)", "Zona"]);
    ws.addRow([
      "BR-116/BA",
      "422+500",
      { formula: "400+22.871", result: 422.871 },
      { richText: [{ text: "Ur" }, { text: "bana" }] },
    ]);
    const { linhas } = await lerPlanilhaMalha(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(linhas[0].valores).toMatchObject({ "Km SNV (DNIT)": 422.871, Zona: "Urbana" });
  });

  it("arquivo que não é xlsx vira ErroPlanilha", async () => {
    await expect(lerPlanilhaMalha(Buffer.from("não sou planilha"))).rejects.toThrow(ErroPlanilha);
  });
});
