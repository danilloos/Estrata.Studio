// @vitest-environment node
/** Acabamento do laudo PDF: título de seção junto do conteúdo, palavra no lugar do código e valores na margem direita. */
import { describe, it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderPdf } from "../render";
import { lerPaginas, type Peca } from "./_ler_pdf";
import { listFeCodes } from "@/lib/domain/ficha_catalogo";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const T = 120000;
const MARGEM_INFERIOR = 32;

const fichaDe = (fe: string, o: Record<string, unknown> = {}) =>
  ({
    id: "ficha-1", unique_id: `${fe}-2026-000001`, codigo_exibicao: "PCS-000001", fe_code: fe, familia: "ligantes",
    variante: null, unidade: "Unidade ABC", obra: "Obra Teste", rodovia: "BR-101", pista: "Marginal", registro_num: "REG-001",
    estaca_km: "km 124+500", faixa: "Direita", posicao: null, hora_ensaio: null, contrato: "Contrato XYZ",
    data_coleta: "2026-08-04", data_ensaio: "2026-08-04", atributos: {}, resultado_bruto: {}, resultado_calc: {},
    inconsistencias: null, status: "validado", parecer: "aprovado", versao: 3, motivo_reprovacao: null, ...o,
  }) as unknown as FichaDetalheRow;

const gerar = async (fe: string, ficha = fichaDe(fe)) => {
  const spec = getSpec(fe)!;
  const pdf = await renderPdf(spec, ficha, "Concessionária Exemplo S.A.", null);
  if (process.env.PDF_OUT) {
    mkdirSync(process.env.PDF_OUT, { recursive: true });
    writeFileSync(join(process.env.PDF_OUT, `acabamento-${fe}.pdf`), pdf);
  }
  return { spec, pags: lerPaginas(pdf) };
};

describe("acabamento do laudo PDF", () => {
  it.each(listFeCodes())("%s: título com conteúdo abaixo e nenhum campo fora da folha", async (fe) => {
    const { pags } = await gerar(fe);
    const titulo = pags.flatMap((p) => p.filter((t) => t.texto === "Detalhes do ensaio").map((t) => ({ t, p })));
    expect(titulo).toHaveLength(1);
    const { t, p } = titulo[0];
    // Rodapé fica abaixo da margem; conteúdo é o que está entre o título e ela.
    expect(p.filter((o) => o.y < t.y && o.y > MARGEM_INFERIOR).length).toBeGreaterThanOrEqual(3);
    for (const peca of pags.flat()) expect(peca.y).toBeGreaterThan(0);
  }, T);

  it("FE17: método de penetração sai por extenso, não em código", async () => {
    const { spec, pags } = await gerar("FE17", fichaDe("FE17", { resultado_bruto: { metodo_penetracao: "BANHO_AGUA" }, atributos: { metodo_penetracao: "BANHO_AGUA" } }));
    const campo = [...spec.atributos, ...spec.resultado_bruto].find((c) => c.name === "metodo_penetracao")!;
    const tudo = pags.flat().map((p) => p.texto).join(" ");
    expect(tudo).not.toContain("BANHO_AGUA");
    expect(tudo).toContain(campo.options![0].label.split(" ")[0]);
  }, T);

  it("FE17: resultados principais sem valor alinham na margem direita da sua coluna", async () => {
    const { pags } = await gerar("FE17");
    // Travessão = campo sem valor; todos têm a mesma largura, então há um x por coluna de campos.
    const xs = new Set(pags.flat().filter((p) => p.texto === "—").map((p) => Math.round(p.x)));
    expect(xs.size).toBe(2);
  }, T);

  /** Preenche cada célula das tabelas internas com um número próprio de três algarismos (mesma largura na folha). */
  const comLeituras = (fe: string) => {
    let n = 100;
    const bruto: Record<string, unknown> = {};
    const tabelas: number[][][] = [];
    for (const c of getSpec(fe)!.resultado_bruto) {
      const tc = c.tableConfig;
      if (!tc || c.oculto) continue;
      const grade = tc.rows.map(() => (tc.cols ?? ["unica"]).map(() => ++n));
      tabelas.push(grade);
      bruto[c.name] = tc.cols
        ? { [tc.sourceField ?? "values"]: Object.fromEntries(tc.cols.map((col, j) => [col, Object.fromEntries(tc.rows.map((r, i) => [r, grade[i][j]]))])) }
        : { [tc.sourceField ?? "retida_acumulada"]: Object.fromEntries(tc.rows.map((r, i) => [r, grade[i][0]])) };
    }
    return { bruto, tabelas };
  };
  const comTabela = listFeCodes().filter((fe) => getSpec(fe)!.resultado_bruto.some((c) => c.tableConfig && !c.oculto));

  it("há fichas com tabela interna no catálogo", () => {
    expect(comTabela).toEqual(expect.arrayContaining(["FE07", "FE08", "FE09", "FE20", "FE33", "FE34"]));
  });

  it.each(comTabela)("%s: leituras saem em tabela, alinhadas por linha e coluna, sem texto cru", async (fe) => {
    const { bruto, tabelas } = comLeituras(fe);
    const { pags } = await gerar(fe, fichaDe(fe, { resultado_bruto: bruto }));
    expect(pags.flat().filter((p) => /[{}]/.test(p.texto))).toEqual([]);
    for (const grade of tabelas) {
      // A tabela inteira fica numa folha só, cada leitura uma vez.
      const folha = pags.find((p) => p.some((o) => o.texto === String(grade[0][0])))!;
      const pos = grade.map((l) => l.map((v) => {
        const achados = folha.filter((o) => o.texto === String(v));
        expect(achados, `leitura ${v}`).toHaveLength(1);
        return achados[0];
      }));
      for (const l of pos) expect(new Set(l.map((o) => Math.round(o.y))).size).toBe(1);
      for (let j = 0; j < pos[0].length; j++) expect(new Set(pos.map((l) => Math.round(l[j].x))).size).toBe(1);
      for (const l of pos) for (let j = 1; j < l.length; j++) expect(l[j].x).toBeGreaterThan(l[j - 1].x);
    }
  }, T);

  it("FE07: tabela sem nenhuma leitura diz isso; leitura que falta vira traço", async () => {
    const vazia = (await gerar("FE07")).pags.flat().map((p) => p.texto);
    expect(vazia).toContain("Nenhuma leitura");
    const parcial = (await gerar("FE07", fichaDe("FE07", { resultado_bruto: { fc_tabela: { values: { cp1: { carga_kgf: 25000 } } } } }))).pags.flat().map((p) => p.texto);
    expect(parcial).toContain("25.000");
    expect(parcial).not.toContain("Nenhuma leitura");
    expect(parcial).toContain("Carga de ruptura (kgf)");
  }, T);
});

/** Linhas da coluna esquerda uma sobre a outra (menos de 6 pt entre elas), fora do rodapé. */
const amontoadas = (pags: Peca[][]) =>
  pags.reduce((total, p) => {
    const ys = p.filter((t) => t.x < 45 && t.y > MARGEM_INFERIOR && t.texto.trim()).map((t) => t.y).sort((a, b) => a - b);
    return total + ys.filter((v, i) => i > 0 && v - ys[i - 1] > 0.01 && v - ys[i - 1] < 6).length;
  }, 0);

const codigos = process.env.TODAS_AS_FICHAS ? listFeCodes() : ["FE09", "FE17", "FE20"];
describe("bloco que não cabe no fim da folha vai inteiro para a seguinte", () => {
  it.each(codigos)("%s: nenhuma linha sobre a outra, com qualquer altura de conteúdo", async (fe) => {
    const ruins: number[] = [];
    for (let linhas = 0; linhas < 40; linhas++) {
      const ficha = fichaDe(fe, { obra: Array.from({ length: linhas + 1 }, () => "Obra Teste").join("\n") });
      if (amontoadas((await gerar(fe, ficha)).pags) > 0) ruins.push(linhas);
    }
    expect(ruins).toEqual([]);
  }, T);
});
