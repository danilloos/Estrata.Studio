// @vitest-environment node
/** Acabamento do laudo PDF: título de seção junto do conteúdo, palavra no lugar do código e valores na margem direita. */
import { describe, it, expect } from "vitest";
import { inflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderPdf } from "../render";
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

interface Peca { readonly texto: string; readonly x: number; readonly y: number }

/** Textos de cada página, com a posição (origem no canto inferior esquerdo da folha A4). */
function paginas(pdf: Buffer): Peca[][] {
  const bruto = pdf.toString("latin1");
  const saida: Peca[][] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const ini = m.index + m[0].length;
    const fim = bruto.indexOf("endstream", ini);
    let fluxo: string;
    try {
      fluxo = inflateSync(Buffer.from(bruto.slice(ini, fim), "latin1")).toString("latin1");
    } catch {
      continue;
    }
    if (!/\bT[jJ]\b/.test(fluxo)) continue;
    const pecas: Peca[] = [];
    const pilha: number[][] = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    let tm = [1, 0, 0, 1, 0, 0];
    const vezes = (a: number[], b: number[]) => [
      a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
      a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
    ];
    for (const linha of fluxo.split("\n")) {
      if (linha === "q") pilha.push(ctm);
      else if (linha === "Q") ctm = pilha.pop() ?? ctm;
      else if (/ cm$/.test(linha)) ctm = vezes(linha.split(" ").slice(0, 6).map(Number), ctm);
      else if (/ Tm$/.test(linha)) tm = linha.split(" ").slice(0, 6).map(Number);
      else if (/T[jJ]$/.test(linha)) {
        const texto = [...linha.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join("");
        const p = vezes(tm, ctm);
        pecas.push({ texto, x: p[4], y: p[5] });
      }
    }
    saida.push(pecas);
  }
  return saida;
}

const gerar = async (fe: string, ficha = fichaDe(fe)) => {
  const spec = getSpec(fe)!;
  const pdf = await renderPdf(spec, ficha, "Concessionária Exemplo S.A.", null);
  if (process.env.PDF_OUT) {
    mkdirSync(process.env.PDF_OUT, { recursive: true });
    writeFileSync(join(process.env.PDF_OUT, `acabamento-${fe}.pdf`), pdf);
  }
  return { spec, pags: paginas(pdf) };
};

describe("acabamento do laudo PDF", () => {
  it.each(listFeCodes())("%s: título com conteúdo abaixo e nenhum campo fora da folha", async (fe) => {
    const { pags } = await gerar(fe);
    const titulo = pags.flatMap((p) => p.filter((t) => t.texto === "DETALHES DO ENSAIO").map((t) => ({ t, p })));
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

  it("FE17: resultados principais sem valor alinham na mesma margem direita dos detalhes", async () => {
    const { pags } = await gerar("FE17");
    // Travessão (0x97 em WinAnsi) = campo sem valor; todos têm a mesma largura, então o x tem de ser um só.
    const xs = new Set(pags.flat().filter((p) => p.texto === "\x97").map((p) => Math.round(p.x)));
    expect(xs.size).toBe(1);
  }, T);
});
