// @vitest-environment node
/** Laudo PDF da FE09 com o gráfico da tela: mesmas peneiras, mesma faixa e o ponto fora da faixa escrito. */
import { describe, it, expect } from "vitest";
import { inflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderPdf } from "../render";
import { calcular, getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { FE09_PENEIRAS } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const T = 60000;
const RETIDO = { "3": 0, "2": 0, "1": 0, "3_4": 89.2, "1_2": 2251.1, "3_8": 2507.3, "4": 2544.3, "8": 2546, "30": 2547, "50": 2549.9, "100": 2554, "200": 2560 };
const MIN = { "1": 100, "3_4": 90, "1_2": 20, "3_8": 0, "4": 0 };
const MAX = { "1": 100, "3_4": 100, "1_2": 55, "3_8": 15, "4": 5 };

const gerar = async (nome: string, fe: string, valores: Record<string, unknown>) => {
  const spec = getSpec(fe)!;
  const bruto = Object.keys(valores).length ? { massa_amostra_g: 2570, pn_tabela: { values: valores } } : {};
  const ficha = {
    id: "ficha-1", unique_id: `${fe}-2026-000001`, codigo_exibicao: "PCS-000001", fe_code: fe, familia: "solos_agregados",
    variante: null, unidade: "Unidade ABC", obra: "Obra Teste", rodovia: "BR-000", pista: null, registro_num: null,
    estaca_km: "km 124+500", faixa: null, posicao: null, hora_ensaio: null, contrato: "Contrato XYZ",
    data_coleta: "2026-08-04", data_ensaio: "2026-08-04", atributos: { material: 'Brita 3/4"' }, resultado_bruto: bruto,
    resultado_calc: calcular(spec, bruto), inconsistencias: null, status: "validado", parecer: "aprovado", versao: 1,
    motivo_reprovacao: null,
  } as unknown as FichaDetalheRow;
  const pdf = await renderPdf(spec, ficha, "Concessionária Exemplo S.A.", null);
  if (process.env.PDF_OUT) {
    mkdirSync(process.env.PDF_OUT, { recursive: true });
    writeFileSync(join(process.env.PDF_OUT, `${nome}.pdf`), pdf);
  }
  return textos(pdf);
};

/** Textos escritos no PDF, um por linha de texto. */
function textos(pdf: Buffer): string[] {
  const cru = pdf.toString("latin1");
  const saida: string[] = [];
  for (const m of cru.matchAll(/stream\r?\n/g)) {
    const ini = m.index + m[0].length;
    try {
      const fluxo = inflateSync(Buffer.from(cru.slice(ini, cru.indexOf("endstream", ini)), "latin1")).toString("latin1");
      for (const linha of fluxo.split("\n")) {
        if (!/T[jJ]$/.test(linha)) continue;
        saida.push([...linha.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join(""));
      }
    } catch {
      // Fonte ou imagem: não é texto da página.
    }
  }
  return saida;
}

const TITULO = "DISTRIBUIÇÃO GRANULOMÉTRICA";

describe("gráfico de granulometria no laudo PDF", () => {
  it("FE09 com leitura: desenha o gráfico uma vez, com todas as peneiras e as aberturas finas inteiras", async () => {
    const t = await gerar("grafico-fe09", "FE09", { retido_g: RETIDO, fx_min: MIN, fx_max: MAX });
    expect(t.filter((x) => x === TITULO)).toHaveLength(1);
    for (const { rotulo } of FE09_PENEIRAS) expect(t).toContain(rotulo);
    for (const mm of ["76,2", "0,15", "0,075"]) expect(t).toContain(mm);
    expect(t).toContain("Amostra");
    expect(t).toContain("Faixa de trabalho");
  }, T);

  it("escreve a peneira fora da faixa com o limite, igual à tela", async () => {
    const t = await gerar("grafico-fora", "FE09", { retido_g: RETIDO, fx_min: MIN, fx_max: MAX });
    expect(t).toContain('Peneira 1/2": 12,4 %, mín. 20 %');
    expect(t.filter((x) => x.startsWith("Peneira ") && x.includes(" %, "))).toHaveLength(1);
  }, T);

  it("sem faixa preenchida não cita faixa nem ponto fora", async () => {
    const t = await gerar("grafico-sem-faixa", "FE09", { retido_g: RETIDO });
    expect(t).toContain(TITULO);
    expect(t).not.toContain("Faixa de trabalho");
    expect(t).not.toContain("Fora da faixa de trabalho");
  }, T);

  it("ficha sem leitura e outra ficha com peneiras não ganham gráfico", async () => {
    expect(await gerar("grafico-vazio", "FE09", {})).not.toContain(TITULO);
    expect(await gerar("grafico-fe20", "FE20", {})).not.toContain(TITULO);
  }, T);
});
