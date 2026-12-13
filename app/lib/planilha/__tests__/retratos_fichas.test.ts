import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { buildExcel } from "@/lib/export/excel";
import { FES_EXCEL_GENERICO } from "@/lib/export/excel/generico";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { retratoTexto, retratoXlsx } from "./_retrato_xlsx";
import { fichaFixa } from "./_fixtures_planilhas";

/**
 * Retrato do CONTEÚDO da planilha de cada ficha de ensaio (16 FEs) que o sistema gera hoje.
 * Uma ficha por FE em arquivo próprio; as variantes entram num resumo com impressão digital (SHA-1
 * do retrato inteiro), para pegar mudança em qualquer uma sem guardar 30 arquivos grandes.
 * Mudança de propósito: regerar com `vitest -u` e explicar a diferença no PR.
 */

describe("retrato: ficha de ensaio, uma planilha por FE", () => {
  it.each([...FES_EXCEL_GENERICO])("%s", async (fe) => {
    const buf = await buildExcel(fe, fichaFixa(fe));
    await expect(await retratoTexto(buf)).toMatchFileSnapshot(`./retratos/ficha_${fe}.json`);
  });

  it("FE17 variante CAP 30/45 (outras fórmulas)", async () => {
    const buf = await buildExcel("FE17", fichaFixa("FE17", "cap_30_45"));
    await expect(await retratoTexto(buf)).toMatchFileSnapshot("./retratos/ficha_FE17_cap_30_45.json");
  });

  it("FE18 reprovada, com motivo e inconsistências (seções que só aparecem nesse caso)", async () => {
    const f = fichaFixa("FE18", null, {
      status: "reprovado",
      motivo_reprovacao: "Temperatura fora da faixa em 2 registros.",
      inconsistencias: [
        { campo: "temp_mistura_1", severidade: "erro", mensagem: "Acima do limite." },
        { campo: "hora", severidade: "aviso", mensagem: "Intervalo irregular." },
      ],
    });
    await expect(await retratoTexto(await buildExcel("FE18", f))).toMatchFileSnapshot("./retratos/ficha_FE18_reprovada.json");
  });
});

describe("retrato: variantes de ficha (resumo com impressão digital)", () => {
  it("todas as variantes de FE20, FE17 e as demais que existirem", async () => {
    const linhas: { fe: string; variante: string | null; abas: string[]; celulas: number; sha1: string }[] = [];
    for (const fe of FES_EXCEL_GENERICO) {
      const variantes = getSpec(fe)!.variantes ?? [];
      for (const variante of [null, ...variantes.map((v) => v.code as string)]) {
        const buf = await buildExcel(fe, fichaFixa(fe, variante));
        const texto = await retratoTexto(buf);
        const r = await retratoXlsx(buf);
        linhas.push({
          fe,
          variante,
          abas: r.abas.map((a) => a.nome),
          celulas: r.abas.reduce((s, a) => s + a.celulas.length, 0),
          sha1: createHash("sha1").update(texto).digest("hex"),
        });
      }
    }
    expect(linhas.length).toBeGreaterThan(FES_EXCEL_GENERICO.length);
    await expect(`${JSON.stringify(linhas, null, 1)}\n`).toMatchFileSnapshot("./retratos/fichas_variantes_resumo.json");
  });
});
