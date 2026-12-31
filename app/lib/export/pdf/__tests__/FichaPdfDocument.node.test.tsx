// @vitest-environment node
/**
 * Laudo PDF renderizado de verdade, FORA do jsdom (etapa 9, React 19 + react-pdf 4.9.2).
 *
 * No jsdom o `Buffer` da imagem não passa pelo `pdfkit` 0.21 ("without null bytes"),
 * então o teste de logo do `FichaPdfDocument.test.tsx` não pode embutir imagem ali.
 * Aqui, em Node puro, o caminho real do servidor roda: logo PNG e JPEG viram objeto
 * `/Subtype /Image` no PDF, e as páginas do laudo (retrato + paisagem) existem.
 *
 * Com `PDF_OUT=<pasta>` os PDFs são gravados lá (para abrir e comparar antes/depois).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { inflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const { lerPublicoMock } = vi.hoisted(() => ({ lerPublicoMock: vi.fn() }));
vi.mock("@/lib/neon/storage", async (orig) => ({
  ...(await orig<typeof import("@/lib/neon/storage")>()),
  lerPublico: lerPublicoMock,
}));
import { renderPdf } from "../render";
import { lerPaginas } from "./_ler_pdf";
import { FE17_CAP_50_70 } from "@/lib/domain/ficha_catalogo/FE17_cap_50_70";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
const JPEG_1X1_BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
const LOGO_URL = "/api/arquivos/publico/tenant-logos/t1/logo.png";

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
    coletado_por: "analista@exemplo.dev",
    ensaiado_por: "lab@exemplo.dev",
    validado_por: "gestor@exemplo.dev",
    validado_em: "2026-08-04T15:00:00Z",
    ensaio_id: null,
    projeto_dosagem_id: null,
    lote_usinagem_id: null,
    nfe_id: null,
    nfe_numero: null,
    criado_por: "analista@exemplo.dev",
    criado_em: "2026-08-01T10:00:00Z",
    atualizado_em: "2026-08-04T15:00:00Z",
    badge_status: "aprovado",
    ...overrides,
  };
}

const specLog = {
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

const linhas = (n: number) => Array.from({ length: n }, (_, i) => ({ furo: `F${i + 1}`, massa: i % 2 === 0 ? 10 : 20 }));

/** Páginas = objetos `/Type /Page` (o `\b` deixa `/Type /Pages` de fora). */
function contarPaginas(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
}
function temImagem(pdf: Buffer): boolean {
  return pdf.toString("latin1").includes("/Subtype /Image");
}
/** Operadores de texto (`Tj`/`TJ`) nos fluxos de conteúdo descomprimidos: mede que o texto foi desenhado. */
function contarOperadoresDeTexto(pdf: Buffer): number {
  const bruto = pdf.toString("latin1");
  let total = 0;
  for (const m of bruto.matchAll(/stream\r?\n/g)) {
    const ini = (m.index ?? 0) + m[0].length;
    const fim = bruto.indexOf("endstream", ini);
    if (fim < 0) continue;
    try {
      const texto = inflateSync(Buffer.from(bruto.slice(ini, fim), "latin1")).toString("latin1");
      total += (texto.match(/\bT[jJ]\b/g) ?? []).length;
    } catch {
      // fluxo que não é Flate (imagem, fonte): fora da conta
    }
  }
  return total;
}

/** D-01: o logo é lido pelo armazenamento (não por `fetch`); o mock devolve os bytes do tipo pedido. */
function stubLogo(base64: string, contentType: string) {
  const bytes = Buffer.from(base64, "base64");
  lerPublicoMock.mockResolvedValue(new Response(bytes, { status: 200, headers: { "Content-Type": contentType } }));
}

function gravar(nome: string, pdf: Buffer) {
  const pasta = process.env.PDF_OUT;
  if (!pasta) return;
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, `${nome}.pdf`), pdf);
  writeFileSync(
    join(pasta, `${nome}.json`),
    JSON.stringify({ bytes: pdf.length, paginas: contarPaginas(pdf), imagem: temImagem(pdf), textoOps: contarOperadoresDeTexto(pdf) })
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("laudo PDF em Node (fora do jsdom)", () => {
  const T = 60000;

  it("sem logo: PDF válido, 2 páginas, texto desenhado, sem imagem", async () => {
    const pdf = await renderPdf(FE17_CAP_50_70, makeFicha(), "Concessionária Teste S.A.", null);
    gravar("ficha-sem-logo", pdf);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(contarPaginas(pdf)).toBe(2);
    expect(temImagem(pdf)).toBe(false);
    expect(contarOperadoresDeTexto(pdf)).toBeGreaterThan(10);
  }, T);

  it("logo PNG: a imagem entra no PDF (2 páginas: a ficha de teste passa de uma folha)", async () => {
    stubLogo(PNG_1X1_BASE64, "image/png");
    const pdf = await renderPdf(FE17_CAP_50_70, makeFicha(), "Concessionária Teste S.A.", LOGO_URL);
    gravar("ficha-logo-png", pdf);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(contarPaginas(pdf)).toBe(2);
    expect(temImagem(pdf)).toBe(true);
    expect(contarOperadoresDeTexto(pdf)).toBeGreaterThan(10);
  }, T);

  it("logo JPEG: a imagem entra no PDF", async () => {
    stubLogo(JPEG_1X1_BASE64, "image/jpeg");
    const pdf = await renderPdf(FE17_CAP_50_70, makeFicha(), "Concessionária Teste S.A.", LOGO_URL);
    gravar("ficha-logo-jpeg", pdf);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(contarPaginas(pdf)).toBe(2);
    expect(temImagem(pdf)).toBe(true);
  }, T);

  it("paisagem com 200 linhas e logo PNG: retrato + várias páginas em paisagem, imagem presente", async () => {
    stubLogo(PNG_1X1_BASE64, "image/png");
    const pdf = await renderPdf(
      specLog,
      makeFicha({ resultado_bruto: { furos: linhas(200) } as never }),
      "Concessionária Teste S.A.",
      LOGO_URL
    );
    gravar("ficha-200-linhas-logo-png", pdf);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(contarPaginas(pdf)).toBeGreaterThan(3);
    expect(temImagem(pdf)).toBe(true);
    expect(pdf.toString("latin1")).toContain("/MediaBox [0 0 841.89");
  }, T);

  it("toda folha tem concessionária, código e número no pé; a tabela estreita vai lado a lado sem perder linha nem encostar", async () => {
    const pdf = await renderPdf(specLog, makeFicha({ resultado_bruto: { furos: linhas(200) } as never }), "Concessionária Teste S.A.", null);
    const paginas = lerPaginas(pdf);
    paginas.forEach((pecas, i) => {
      const pe = pecas.filter((p) => p.y < 40).map((p) => p.texto).join(" ");
      expect(pe).toContain("Concessionária Teste S.A.");
      expect(pe).toContain("PCS-000001");
      expect(pe).toContain(`${i + 1} / ${paginas.length}`);
    });
    const deitadas = paginas.slice(-2);
    for (const pecas of deitadas) {
      expect(pecas.filter((p) => p.y > 500).map((p) => p.texto).join(" ")).toContain("Concessionária Teste S.A.");
      expect(pecas.filter((p) => p.texto.trim() === "Furo").length).toBe(3);
    }
    const furos = paginas.flat().map((p) => p.texto.trim()).filter((x) => /^F\d+$/.test(x));
    expect(furos.sort()).toEqual(linhas(200).map((l) => l.furo).sort());
  }, T);
});

describe("laudo PDF não validado (0228), renderizado de verdade", () => {
  const T = 60000;
  const marca = { situacao: "Em ensaio", emitidoPor: "Maria Fictícia", emitidoEm: "01/08/2031 22:30" };
  const emEnsaio = (o: Partial<FichaDetalheRow> = {}) => makeFicha({ status: "em_ensaio", parecer: null, ...o });

  it("retrato: PDF válido, mesmas páginas, mais texto desenhado que o laudo sem marca (faixa e marca d'água)", async () => {
    const sem = await renderPdf(FE17_CAP_50_70, emEnsaio(), "Concessionária Exemplo S.A.", null);
    const com = await renderPdf(FE17_CAP_50_70, emEnsaio(), "Concessionária Exemplo S.A.", null, undefined, marca);
    gravar("amostra-nao-validado-retrato", com);
    expect(com.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(contarPaginas(com)).toBe(contarPaginas(sem));
    expect(contarOperadoresDeTexto(com)).toBeGreaterThan(contarOperadoresDeTexto(sem));
  }, T);

  it("paisagem com 60 linhas: todas as páginas ganham texto da faixa e da marca", async () => {
    const f = emEnsaio({ resultado_bruto: { furos: linhas(60) } as never });
    const sem = await renderPdf(specLog, f, "Concessionária Exemplo S.A.", null);
    const com = await renderPdf(specLog, f, "Concessionária Exemplo S.A.", null, undefined, marca);
    gravar("amostra-nao-validado-com-paisagem", com);
    expect(com.toString("latin1")).toContain("/MediaBox [0 0 841.89");
    expect(contarPaginas(com)).toBeGreaterThanOrEqual(contarPaginas(sem));
    // Duas peças de texto por página (faixa e marca) a mais.
    expect(contarOperadoresDeTexto(com) - contarOperadoresDeTexto(sem)).toBeGreaterThanOrEqual(2 * contarPaginas(sem));
  }, T);

  it("sem marca o laudo é o mesmo de antes (mesmo número de páginas e de operadores de texto)", async () => {
    const a = await renderPdf(FE17_CAP_50_70, makeFicha(), "Concessionária Exemplo S.A.", null);
    const b = await renderPdf(FE17_CAP_50_70, makeFicha(), "Concessionária Exemplo S.A.", null, undefined, undefined);
    expect(contarPaginas(b)).toBe(contarPaginas(a));
    expect(contarOperadoresDeTexto(b)).toBe(contarOperadoresDeTexto(a));
  }, T);
});
