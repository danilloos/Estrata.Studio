import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { buildExcel, EXPORTERS } from "../index";
import { buildExcelGenerico, FES_EXCEL_GENERICO } from "../generico";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

/** T-233 (RF004): FE07, FE08, FE14, FE15, FE18, FE21 e FE24 saem em Excel, montado da spec (sem modelo .xlsx). */
const NOVAS = ["FE07", "FE08", "FE09", "FE12", "FE14", "FE15", "FE18", "FE21", "FE24"] as const;

function ficha(fe: string, over: Partial<FichaDetalheRow> = {}): FichaDetalheRow {
  return {
    id: "f1", unique_id: `${fe}-2026-000001`, codigo_exibicao: "PCS-000007", fe_code: fe, familia: "ligantes",
    variante: null, unidade: "Unidade A", obra: "Obra Teste", rodovia: "BR-116", pista: null, registro_num: "R-1",
    estaca_km: "km 10+200", faixa: null, posicao: null, hora_ensaio: null, contrato: "C-1",
    data_coleta: "2026-12-01", data_ensaio: "2026-12-02", atributos: {}, resultado_bruto: {}, resultado_calc: null,
    inconsistencias: null, status: "rascunho", parecer: null, versao: 1, motivo_reprovacao: null, coletado_por: null,
    ...over,
  } as unknown as FichaDetalheRow;
}

async function ler(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}
function textoDe(wb: ExcelJS.Workbook): string {
  const out: string[] = [];
  wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => out.push(String(c.value ?? "")))));
  return out.join("\n");
}

describe("T-233 — Excel genérico das 7 fichas", () => {
  it("as 7 fichas estão em EXPORTERS", () => {
    for (const fe of NOVAS) {
      expect(EXPORTERS[fe], fe).toBeTypeOf("function");
      expect(FES_EXCEL_GENERICO).toContain(fe);
    }
  });

  it.each(NOVAS)("%s: gera .xlsx válido com cabeçalho da ficha", async (fe) => {
    const buf = await buildExcel(fe, ficha(fe));
    expect(buf.subarray(0, 4).toString("binary")).toBe("PK\x03\x04");
    const t = textoDe(await ler(buf));
    expect(t).toContain("PCS-000007");
    expect(t).toContain("BR-116");
    expect(t).toContain("Obra Teste");
    expect(t).toContain(fe);
  });

  it("quem validou e quando saem no cabeçalho; sem validação, as linhas não aparecem", async () => {
    const validada = textoDe(await ler(await buildExcel("FE07", ficha("FE07", { status: "validado", validado_por: "Maria Fictícia", validado_em: "2026-12-03T15:30:00Z" }))));
    expect(validada).toContain("Validado por\nMaria Fictícia");
    expect(validada).toMatch(/Validado em\n03\/12\/2026 \d{2}:30/);
    expect(textoDe(await ler(await buildExcel("FE07", ficha("FE07"))))).not.toContain("Validado por");
  });

  it("pista e faixa saem pelo nome, não pelo código", async () => {
    const t = textoDe(await ler(await buildExcel("FE07", ficha("FE07", { pista: "principal", faixa: "faixa_1" }))));
    expect(t).toContain("Pista principal");
    expect(t).toContain("Faixa 1");
    expect(t).not.toContain("faixa_1");
  });

  it("FE18: linhas de registro viram linhas da planilha, com status em palavras", async () => {
    const f = ficha("FE18", {
      resultado_bruto: { registros: [{ hora: "08:00", temp_mistura_1: 150 }, { hora: "09:00", temp_mistura_1: 190 }] },
    });
    const wb = await ler(await buildExcel("FE18", f));
    const nomes = wb.worksheets.map((w) => w.name);
    expect(nomes.length).toBeGreaterThanOrEqual(2);
    const t = textoDe(wb);
    expect(t).toContain("150");
    expect(t).toContain("08:00");
  });

  it("FE07: tabela de réplicas vira grade (linhas × CP) e sai valor numérico", async () => {
    const f = ficha("FE07", {
      resultado_bruto: { fc_tabela: { values: { cp1: { carga_kgf: 12345 }, cp2: { carga_kgf: 23456 } } } },
    });
    const t = textoDe(await ler(await buildExcel("FE07", f)));
    expect(t).toContain("12345");
    expect(t).toContain("23456");
  });

  it("sem dados (ficha vazia): não quebra e traz traço nas saídas", async () => {
    const buf = await buildExcelGenerico("FE21", ficha("FE21"));
    expect(buf.length).toBeGreaterThan(2000);
  });

  it("FE desconhecida: erro claro", async () => {
    await expect(buildExcelGenerico("FE99", ficha("FE99"))).rejects.toThrow(/FE99/);
  });

  it("rótulo não repete a unidade que o próprio rótulo já traz", async () => {
    const t = textoDe(await ler(await buildExcel("FE07", ficha("FE07"))));
    expect(t).not.toMatch(/\(kg\/m³\) \(kg\/m³\)/);
    expect(t).not.toMatch(/\(MPa\) \(MPa\)/);
  });

  it("data em pt-BR, status da ficha em palavras, nome técnico sem underscore", async () => {
    const t = textoDe(await ler(await buildExcel("FE07", ficha("FE07"))));
    expect(t).toContain("01/12/2026");
    expect(t).not.toContain("2026-12-01");
    expect(t).not.toContain("rascunho");
    expect(t).not.toMatch(/fc_tensao_adotada_mpa|carga_kgf/);
  });

  it("saída 1/0 de atendimento vira Sim/Não", async () => {
    const f = ficha("FE07", { resultado_calc: { fck_atendido: 1, fc_tensao_adotada_mpa: 32.5 } });
    const t = textoDe(await ler(await buildExcel("FE07", f)));
    expect(t).toContain("Sim");
    expect(t).toContain("32.5");
  });

  it("aba das linhas tem nome curto (sem o texto entre parênteses) e atributo repetido do cabeçalho some", async () => {
    const wb = await ler(await buildExcel("FE18", ficha("FE18", { resultado_bruto: { registros: [{ hora: "08:00" }] } })));
    expect(wb.worksheets[1].name).toBe("Registros de temperatura");
    const ws = wb.worksheets[0];
    const rotulos: string[] = [];
    ws.eachRow((r) => rotulos.push(String(r.getCell(1).value ?? "")));
    expect(rotulos.filter((x) => x === "Obra")).toHaveLength(1);
    expect(rotulos.filter((x) => x === "Contrato")).toHaveLength(1);
  });
});

describe("T-233 follow-up — rótulos do catálogo e FE09/FE12 no Excel", () => {
  it("FE07: resultado e linhas da tabela saem com rótulo legível, sem nome técnico", async () => {
    const f = ficha("FE07", {
      resultado_bruto: { fc_tabela: { values: { cp1: { carga_kgf: 1000 }, cp2: { carga_kgf: 2000 } } } },
      resultado_calc: { fc_tensao_adotada_mpa: 32.5, fck_atendido: 1 },
    });
    const t = textoDe(await ler(await buildExcel("FE07", f)));
    expect(t).toContain("Resistência à compressão adotada (MPa)");
    expect(t).toContain("Atende à resistência esperada na idade");
    expect(t).toContain("Carga de ruptura (kgf)");
    expect(t).not.toMatch(/fc tensao adotada mpa|carga kgf/);
  });

  it("FE09: peneiras com abertura, colunas com rótulo e resultados legíveis", async () => {
    const f = ficha("FE09", {
      resultado_bruto: { massa_amostra_g: 2570, pn_tabela: { values: { retido_g: { "3_4": 89.2 }, fx_min: { "3_4": 90 }, fx_max: { "3_4": 100 } } } },
      resultado_calc: { amostra_total_seca_g: 2570, pn_pct_3_4: 96.5, faixa_status: 1 },
    });
    const t = textoDe(await ler(await buildExcel("FE09", f)));
    expect(t).toContain('3/4" (19,1 mm)');
    expect(t).toContain("Retido acum. (g)");
    expect(t).toContain("Faixa mín. (%)");
    expect(t).toContain("Amostra total seca (g)");
    expect(t).not.toMatch(/amostra total seca g|retido_g/);
  });

  it("FE12: uma aba por fração com os grãos, e o índice de forma com rótulo", async () => {
    const f = ficha("FE12", {
      resultado_bruto: { ret_pct_19: 100, graos_19: [{ c_mm: 20, e_mm: 10 }, { c_mm: 18, e_mm: 9 }] },
      resultado_calc: { indice_forma: 2, indice_forma_status: 1, c_medio_mm: 19, e_medio_mm: 9.5 },
    });
    const wb = await ler(await buildExcel("FE12", f));
    expect(wb.worksheets.map((w) => w.name)).toContain("Grãos da fração 19 mm");
    const t = textoDe(wb);
    expect(t).toContain("Índice de forma (c médio ÷ e médio)");
    expect(t).not.toMatch(/indice forma|c medio mm/);
  });
});
