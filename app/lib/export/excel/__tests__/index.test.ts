/**
 * Testes do ponto de entrada do export Excel.
 *
 * T-283 S2: as fichas FE02, FE17, FE19, FE20, FE22, FE33 e FE34 saem do gerador próprio
 * (`generico.ts`, montado da spec do catálogo), como as demais. Aqui: lista de exporters,
 * smoke por ficha, erro de FE sem spec, integridade do .xlsx. A cobertura de conteúdo
 * dessas sete está em `sete_fichas.test.ts`.
 */

import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { buildExcel, EXPORTERS } from "../index";
import { FES_EXCEL_GENERICO } from "../generico";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const XLSX_MAGIC = "PK\x03\x04"; // ZIP magic bytes

function makeFicha(overrides: Partial<FichaDetalheRow> = {}): FichaDetalheRow {
  return {
    id: "ficha-1",
    unique_id: "FE17-2026-000001",
    codigo_exibicao: "PCS-000001",
    fe_code: "FE17",
    familia: "ligantes",
    variante: null,
    unidade: "Unidade ABC",
    obra: "Obra Teste",
    rodovia: "BR-101",
    pista: "Marginal",
    registro_num: "REG-001",
    estaca_km: "km 124+500",
    faixa: "Direita",
    posicao: "Superior",
    hora_ensaio: null,
    contrato: "Contrato XYZ",
    data_coleta: "2026-08-04",
    data_ensaio: "2026-08-04",
    atributos: {},
    resultado_bruto: {},
    resultado_calc: {},
    inconsistencias: null,
    status: "validado",
    parecer: "aprovado",
    versao: 3,
    motivo_reprovacao: null,
    coletado_por: "analista@pavicycle.dev",
    ensaiado_por: "lab@pavicycle.dev",
    validado_por: "gestor@pavicycle.dev",
    validado_em: "2026-08-04T15:00:00Z",
    ensaio_id: null,
    projeto_dosagem_id: null,
    lote_usinagem_id: null,
    nfe_id: null,
    nfe_numero: null,
    criado_por: "analista@pavicycle.dev",
    criado_em: "2026-08-01T10:00:00Z",
    atualizado_em: "2026-08-04T15:00:00Z",
    badge_status: "aprovado",
    ...overrides,
  };
}

describe("EXPORTERS map", () => {
  it("tem as 16 fichas com exportação (T-283: as sete antigas passam pelo gerador próprio)", () => {
    expect(Object.keys(EXPORTERS).sort()).toEqual(
      ["FE02", "FE07", "FE08", "FE09", "FE12", "FE14", "FE15", "FE17", "FE18", "FE19", "FE20", "FE21", "FE22", "FE24", "FE33", "FE34"]
    );
  });

  it("EXPORTERS bate com FES_EXCEL_GENERICO", () => {
    expect(Object.keys(EXPORTERS).sort()).toEqual([...FES_EXCEL_GENERICO].sort());
  });

  it("EXPORTERS[feCode] é função que retorna Promise<Buffer>", async () => {
    const result = EXPORTERS.FE17(makeFicha());
    expect(result).toBeInstanceOf(Promise);
    await result;
  });
});

describe("buildExcel — smoke test por ficha", () => {
  const codes = ["FE17", "FE02", "FE19", "FE20", "FE22", "FE33", "FE34"];
  for (const code of codes) {
    it(
      `gera Buffer válido para ${code} (magic bytes PK)`,
      async () => {
        const buf = await buildExcel(code, makeFicha({ fe_code: code as FichaDetalheRow["fe_code"], unique_id: `${code}-2026-000001` }));
        expect(Buffer.isBuffer(buf)).toBe(true);
        expect(buf.slice(0, 4).toString("latin1")).toBe(XLSX_MAGIC);
        expect(buf.length).toBeGreaterThan(2000);
      },
      // FE20 (muitas fórmulas) é o gerador mais pesado e estoura o timeout default sob carga (T-142).
      15_000
    );
  }

  it("funciona com ficha mínima (campos opcionais null)", async () => {
    const ficha = makeFicha({ rodovia: null, pista: null, faixa: null, posicao: null, registro_num: null });
    const buf = await buildExcel("FE17", ficha);
    expect(buf.slice(0, 4).toString("latin1")).toBe(XLSX_MAGIC);
  });
});

describe("buildExcel — error paths", () => {
  it("lança para FE sem spec no catálogo", async () => {
    const ficha = makeFicha({ fe_code: "FE99" as FichaDetalheRow["fe_code"] });
    await expect(buildExcel("FE99", ficha)).rejects.toThrow(/FE99.*sem spec/);
  });
});

describe("buildExcel — bytes não corrompidos (estrutura ZIP íntegra)", () => {
  it("Buffer contém assinatura EOCD (End of Central Directory) no final", async () => {
    const buf = await buildExcel("FE17", makeFicha());
    const tail = buf.slice(Math.max(0, buf.length - 65536));
    expect(tail.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
  });
});

// T-224 F4 (item 17), decisão do usuário 2026-11-26: o texto do usuário NÃO
// é prefixado com `'` (apareceria visível). Medido: o ExcelJS grava string
// como texto (`t="s"`), o Excel não avalia ao abrir. Este teste trava isso.
describe("T-224 F4 buildExcel — texto do usuário não vira fórmula", () => {
  it.each(['=HYPERLINK("http://x","c")', "+1+1", "-2+3", "@SUM(1)"])("%s sai como texto", async (texto) => {
    const buf = await buildExcel("FE17", makeFicha({ fe_code: "FE17", obra: texto }));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    const achadas: ExcelJS.Cell[] = [];
    wb.worksheets[0].eachRow((row) => row.eachCell((cell) => {
      if (cell.value === texto) achadas.push(cell);
    }));
    expect(achadas.length).toBeGreaterThan(0);
    for (const cell of achadas) expect(cell.type).toBe(ExcelJS.ValueType.String);
  });
});
