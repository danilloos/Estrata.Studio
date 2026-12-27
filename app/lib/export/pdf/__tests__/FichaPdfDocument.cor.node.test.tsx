// @vitest-environment node
/** Cor do cliente no laudo PDF: muda a tinta de títulos e réguas, nunca o texto, as páginas nem a cor de reprovado. */
import { describe, it, expect } from "vitest";
import { inflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderPdf } from "../render";
import { FE17_CAP_50_70 } from "@/lib/domain/ficha_catalogo/FE17_cap_50_70";
import { paletaDoAcento } from "@/lib/theme/acento";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { hexToRgb, type Rgb } from "@/lib/theme/contraste";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const T = 60000;
const COR = "#064B63";
const CLARA = "#F5BA00";

const spec = {
  ...FE17_CAP_50_70,
  resultado_bruto: [
    ...FE17_CAP_50_70.resultado_bruto,
    {
      name: "furos",
      label: "Furos",
      tipo: "table_log_rows" as const,
      required: false,
      logRowsConfig: {
        colunas: [
          { name: "furo", label: "Furo", tipo: "text" as const },
          { name: "massa", label: "Massa (g)", tipo: "number" as const, decimals: 1 },
          { name: "furo_status", label: "Status", tipo: "number" as const, formula_expr: "massa <= 15 ? 1 : 0" },
        ],
      },
    },
  ],
};

const ficha = {
  id: "ficha-1", unique_id: "FE17-2026-000001", codigo_exibicao: "PCS-000001", fe_code: "FE17", familia: "ligantes",
  variante: null, unidade: "Unidade ABC", obra: "Obra Teste", rodovia: "BR-101", pista: "Marginal", registro_num: "REG-001",
  estaca_km: "km 124+500", faixa: "Direita", posicao: null, hora_ensaio: null, contrato: "Contrato XYZ",
  data_coleta: "2026-08-04", data_ensaio: "2026-08-04", atributos: {}, resultado_calc: {}, inconsistencias: null,
  resultado_bruto: { furos: Array.from({ length: 60 }, (_, i) => ({ furo: `F${i + 1}`, massa: i % 2 ? 20 : 10 })) },
  status: "validado", parecer: "aprovado", versao: 3, motivo_reprovacao: null,
} as unknown as FichaDetalheRow;

const gerar = async (nome: string, cor?: string | null) => {
  const pdf = await renderPdf(spec, ficha, "Concessionária Exemplo S.A.", null, undefined, undefined, cor);
  if (process.env.PDF_OUT) {
    mkdirSync(process.env.PDF_OUT, { recursive: true });
    writeFileSync(join(process.env.PDF_OUT, `${nome}.pdf`), pdf);
  }
  return fluxos(pdf);
};

/** Conteúdo desenhado de cada página, na ordem. */
function fluxos(pdf: Buffer): string[] {
  const bruto = pdf.toString("latin1");
  const paginas: string[] = [];
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const ini = m.index + m[0].length;
    const fim = bruto.indexOf("endstream", ini);
    if (fim < 0) continue;
    try {
      const texto = inflateSync(Buffer.from(bruto.slice(ini, fim), "latin1")).toString("latin1");
      if (/\bT[jJ]\b/.test(texto)) paginas.push(texto);
    } catch {
      // fluxo que não é conteúdo de página
    }
  }
  return paginas;
}

const CANAL = String.raw`(\d*\.?\d+)`;
const TINTA = new RegExp(`${CANAL} ${CANAL} ${CANAL} (?:scn|SCN|rg|RG)\\b`, "g");
/** Mesmo desenho sem a tinta: letras, posições, réguas e quebras de página. */
const semTinta = (paginas: string[]) => paginas.map((p) => p.replace(TINTA, "TINTA"));
const usa = (paginas: string[], { r, g, b }: Rgb) =>
  paginas.some((p) =>
    [...p.matchAll(TINTA)].some((m) => [r, g, b].every((c, i) => Math.round(Number(m[i + 1]) * 255) === c))
  );

describe("laudo PDF com a cor do cliente", () => {
  it("usa a cor em títulos e réguas sem mover nada nem mudar o vermelho de reprovado", async () => {
    const sem = await gerar("laudo-sem-cor");
    const com = await gerar("laudo-com-cor", COR);
    expect(usa(sem, hexToRgb(COR))).toBe(false);
    expect(usa(com, hexToRgb(COR))).toBe(true);
    expect(semTinta(com)).toEqual(semTinta(sem));
    expect(usa(com, hexToRgb(CHART_COLORS.blockDark))).toBe(true);
  }, T);

  it("cor clara escurece até se ler no papel", async () => {
    const com = await gerar("laudo-cor-clara", CLARA);
    expect(usa(com, hexToRgb(CLARA))).toBe(false);
    expect(usa(com, paletaDoAcento(CLARA)![700])).toBe(true);
  }, T);

  it("sem cor, cor padrão ou cor inválida: laudo de sempre", async () => {
    const sem = await gerar("laudo-sem-cor");
    for (const cor of [null, "#0B4F86", "azul"]) expect(await gerar("laudo-padrao", cor)).toEqual(sem);
  }, T);
});
