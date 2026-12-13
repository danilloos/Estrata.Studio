import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gerarPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { buildOrigensDestinosXlsx } from "@/lib/jazida/export";
import { retratoTexto } from "./_retrato_xlsx";
import { MARCOS_FIXOS, ORIGENS_FIXAS } from "./_fixtures_planilhas";

/**
 * Retrato do CONTEÚDO das planilhas que o sistema entrega hoje (exceto as fichas: retratos_fichas.test.ts).
 * O arquivo guardado em `retratos/` é a referência do "antes" para a troca de biblioteca de Excel.
 * Se um teste falha: o conteúdo da planilha mudou. Mudança de propósito: regerar com `vitest -u` e
 * explicar a diferença no PR; mudança sem querer: é bug.
 */

describe("retrato: planilha da malha (exportação)", () => {
  it("2 abas (Malha, Instruções), cabeçalho em negrito, linha 1 congelada, larguras por título", async () => {
    const buf = await gerarPlanilhaMalha(MARCOS_FIXOS);
    await expect(await retratoTexto(buf)).toMatchFileSnapshot("./retratos/malha.json");
  });

  it("sem marcos: só o cabeçalho", async () => {
    const buf = await gerarPlanilhaMalha([]);
    await expect(await retratoTexto(buf)).toMatchFileSnapshot("./retratos/malha_vazia.json");
  });
});

describe("retrato: origens e destinos de jazida (exportação)", () => {
  it("aba 'Origens Destinos', 10 colunas, cabeçalho em negrito, larguras fixas", async () => {
    const buf = await buildOrigensDestinosXlsx(ORIGENS_FIXAS);
    await expect(await retratoTexto(buf)).toMatchFileSnapshot("./retratos/jazidas.json");
  });
});

describe("retrato: modelo de sondagens (arquivo commitado, gerado por scripts/gerar-modelo-sondagens.mjs)", () => {
  it("8 abas, cabeçalho colorido, altura de linha, quebra de texto, congelado, listas suspensas", async () => {
    const arquivo = path.resolve(__dirname, "../../../public/modelos/modelo-sondagens.xlsx");
    await expect(await retratoTexto(readFileSync(arquivo))).toMatchFileSnapshot("./retratos/modelo_sondagens.json");
  });
});
