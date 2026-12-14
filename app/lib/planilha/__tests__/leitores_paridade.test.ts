import { describe, expect, it, vi } from "vitest";
import { ErroPlanilha, lerPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { ErroPlanilhaSondagens, lerArquivoSondagens } from "@/lib/sondagem/planilha_xlsx";
import { lerXlsx } from "../ler_xlsx";
import { CASOS, CASOS_DIVERGENTES } from "./_corpus_planilhas";
import { refLinhasComValor, refMalha, refSondagem } from "./_leitor_exceljs_ref";

/**
 * PARIDADE: os leitores reais (SheetJS) têm de devolver EXATAMENTE o que o leitor antigo (exceljs)
 * devolvia. `_leitor_exceljs_ref.ts` guarda o comportamento antigo; o corpus em `_corpus_planilhas.ts`
 * cobre os casos de borda (datas, horas, texto que parece número, mesclagens, erros, fórmulas...).
 */

vi.mock("@/lib/logger", async () => (await import("./_logger_mock")).moduloLogger);

async function tentar<T>(f: () => Promise<T>): Promise<{ ok: true; valor: T } | { ok: false; erro: unknown }> {
  try {
    return { ok: true, valor: await f() };
  } catch (erro) {
    return { ok: false, erro };
  }
}

describe("divergências conhecidas (o leitor novo difere do antigo; o efeito a jusante é nulo ou é uma correção)", () => {
  const caso = (nome: string) => CASOS_DIVERGENTES.find((c) => c.nome.startsWith(nome))!;

  it("fórmula com valor em cache 0 ou vazio: o antigo perdia o 0; o novo lê o valor do arquivo", async () => {
    const bytes = await caso("fórmula com valor em cache 0").montar();
    const antigo = await refSondagem(bytes);
    const novo = await lerArquivoSondagens(bytes, "x.xlsx");
    expect(antigo.ok && antigo.valor[0].valores["Data (DAT)"]).toBe("");
    expect(novo[0].valores).toEqual({ "Codigo (COD)": "c", "Valor (VAL)": "", "Data (DAT)": "0", "Obs (OBS)": "x" });
    const malhaAntiga = await refMalha(bytes);
    const malhaNova = await lerPlanilhaMalha(bytes);
    expect(malhaAntiga.ok && malhaAntiga.valor.linhas[0].valores["Data (DAT)"]).toBeNull();
    expect(malhaNova.linhas[0].valores["Data (DAT)"]).toBe(0);
  });

  it("linha só com fórmula sem valor em cache: o antigo devolvia a linha toda vazia; o novo não a devolve", async () => {
    const bytes = await caso("linha só com fórmula").montar();
    const antigo = await refSondagem(bytes);
    const novo = await lerArquivoSondagens(bytes, "x.xlsx");
    expect(antigo.ok && antigo.valor.map((l) => l.linha)).toEqual([2, 3, 4]);
    expect(antigo.ok && Object.values(antigo.valor[1].valores).every((v) => v === "")).toBe(true);
    expect(novo.map((l) => l.linha)).toEqual([2, 4]);
  });

  it("texto direto vazio e célula sem valor: só muda vazio por null, ou uma linha toda vazia a mais", async () => {
    const bytes = await caso("texto direto").montar();
    const antiga = await refMalha(bytes);
    const nova = await lerPlanilhaMalha(bytes);
    const util = (l: { valores: Record<string, unknown> }) =>
      Object.values(l.valores).filter((v) => v !== null && v !== "").length;
    expect(antiga.ok).toBe(true);
    // Sem nenhum valor de verdade, a linha 8 é vazia nos dois: a jusante ela é ignorada.
    expect((antiga.ok ? antiga.valor.linhas : []).filter((l) => l.linha === 8).every((l) => util(l) === 0)).toBe(true);
    expect(nova.linhas.filter((l) => l.linha === 8).every((l) => util(l) === 0)).toBe(true);
  });
});

describe.each(CASOS)("paridade com o leitor antigo: $nome", ({ montar }) => {
  it("sondagem: mesmas linhas (ou recusa nos dois)", async () => {
    const bytes = await montar();
    const ref = await refSondagem(bytes);
    const novo = await tentar(() => lerArquivoSondagens(bytes, "x.xlsx"));
    if (!ref.ok) {
      expect(novo.ok).toBe(false);
      expect((novo as { erro: unknown }).erro).toBeInstanceOf(ErroPlanilhaSondagens);
    } else {
      expect(novo).toEqual({ ok: true, valor: ref.valor });
    }
  });

  it("malha: mesmo cabeçalho e mesmas linhas (ou recusa nos dois)", async () => {
    const bytes = await montar();
    const ref = await refMalha(bytes);
    const novo = await tentar(() => lerPlanilhaMalha(bytes));
    if (!ref.ok) {
      expect(novo.ok).toBe(false);
      expect((novo as { erro: unknown }).erro).toBeInstanceOf(ErroPlanilha);
    } else {
      expect(novo).toEqual({ ok: true, valor: ref.valor });
    }
  });

  it("módulo de leitura: mesmas abas, na mesma ordem, com o mesmo número de linhas com valor", async () => {
    const bytes = await montar();
    let ref: Record<string, number>;
    try {
      ref = await refLinhasComValor(bytes);
    } catch {
      expect(() => lerXlsx(bytes)).toThrow();
      return;
    }
    const novo = lerXlsx(bytes);
    expect(novo.map((a) => [a.nome, a.linhas.length])).toEqual(Object.entries(ref));
  });
});
