import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { ABAS_PLANILHA, COLUNAS, cabecalhoDaColuna, lerPlanilhaSondagens } from "@/lib/domain/sondagem/planilha";
import { UNIDADES_PADRAO } from "@/lib/domain/sondagem/unidades";
import { lerArquivoSondagens } from "../planilha_xlsx";
import { NOME_PRODUTO } from "@/lib/brand";

const ARQUIVO = path.resolve(__dirname, "../../../public/modelos/modelo-sondagens.xlsx");

describe("modelo-sondagens.xlsx commitado", () => {
  it("cabeçalhos de cada aba = COLUNAS (regerar com scripts/gerar-modelo-sondagens.mjs se falhar)", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(ARQUIVO);
    expect(wb.worksheets.map((w) => w.name)).toEqual([...ABAS_PLANILHA, "Instruções"]);
    for (const aba of ABAS_PLANILHA) {
      const cabecalho: string[] = [];
      wb.getWorksheet(aba)!.getRow(1).eachCell({ includeEmpty: false }, (c, i) => (cabecalho[i - 1] = String(c.value)));
      expect(cabecalho).toEqual(COLUNAS[aba].map(cabecalhoDaColuna));
    }
  });

  it("os exemplos são recusados como exemplo e, sem o prefixo, importam sem erro (7 furos, um por tipo, com DCP e LAB)", async () => {
    const linhas = await lerArquivoSondagens(readFileSync(ARQUIVO), "modelo-sondagens.xlsx");
    const bloqueado = lerPlanilhaSondagens(linhas);
    expect(bloqueado.furos).toEqual([]);
    expect(new Set(bloqueado.problemas.filter((p) => p.codigo === "linha_exemplo").map((p) => p.furo)).size).toBe(7);

    const semPrefixo = linhas.map((l) => ({
      ...l,
      valores: Object.fromEntries(Object.entries(l.valores).map(([h, v]) => [h, v.replace(/^EXEMPLO-/, "")])),
    }));
    const r = lerPlanilhaSondagens(semPrefixo, { unidades: UNIDADES_PADRAO.map((u) => u.codigo) });
    expect(r.problemas).toEqual([]);
    expect(r.furos.map((f) => f.loca.tipo).sort()).toEqual(["dcp", "mista", "pavimento", "poco_inspecao", "rotativa", "spt", "trado"]);
    const janela = r.furos.find((f) => f.loca.tipo === "pavimento")!;
    expect(janela.loca).toMatchObject({ pav_faixa: "faixa_1", janela_comprimento_cm: 60, janela_largura_cm: 50, janela_defeitos: ["J", "P"] });
    expect(janela.camadas[1]).toMatchObject({ material_pavimento_cod: "outro", estados_visuais: ["contaminada_por_finos"] });
    expect(janela.manterCamada).toEqual([]);
    const dcp = r.furos.find((f) => f.loca.tipo === "dcp")!;
    expect(dcp.dcp).toHaveLength(3);
    expect(dcp.lab).toHaveLength(1);
    expect(dcp.loca).toMatchObject({ km_estimado: true, estaca: "824+00", origem_dado: "acervo_dnit", data_documento: "2017-12-01" });
  });

  it("fase 2: propriedades e textos visíveis levam o nome novo e nenhum rastro do antigo", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(ARQUIVO);
    expect(wb.creator).toBe(NOME_PRODUTO);
    const textos = [wb.creator, wb.lastModifiedBy, wb.company, wb.title, wb.subject, wb.description, wb.keywords, wb.category, wb.manager];
    wb.eachSheet((ws) => {
      textos.push(ws.name);
      ws.eachRow((row) => row.eachCell((c) => textos.push(String(c.text ?? c.value ?? ""))));
    });
    expect(textos.filter((t) => /pavicycle/i.test(String(t ?? "")))).toEqual([]);
  });
});

describe("modelo-malha.kml baixável (fase 2)", () => {
  it("o texto do modelo não cita o nome antigo e cita o novo", () => {
    const texto = readFileSync(path.resolve(__dirname, "../../../public/modelos/modelo-malha.kml"), "utf-8");
    expect(texto).not.toMatch(/pavicycle/i);
    expect(texto).toContain(NOME_PRODUTO);
  });
});
