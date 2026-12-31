/**
 * 0228: exportação da ficha antes da validação. Antes de validar só sai PDF, com a marca "NÃO VALIDADO", e cada
 * emissão é registrada. Ordem na rota: permissão, gerar o PDF, registrar, entregar. Se o registro falha, o arquivo
 * não sai; se a geração falha, nada é registrado. Ficha validada sai como sempre: sem marca e sem registro.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  ver: true,
  preencher: true,
  soLab: false,
  cookie: "obra-1" as string | undefined,
  obraDaFicha: "obra-1" as string | null,
  ficha: null as Record<string, unknown> | null,
  ordem: [] as string[],
  renderPdf: vi.fn(),
  exportar: vi.fn(),
  registrar: vi.fn(),
  nome: vi.fn(),
  getFichaById: vi.fn(),
  origemGmm: vi.fn(),
  tenant: "Cliente Exemplo" as string | null,
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (h.cookie ? { value: h.cookie } : undefined) }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) =>
      t === "ficha_en_saio"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.obraDaFicha ? { obra_id: h.obraDaFicha } : null, error: null }) }) }) }
        : { select: () => ({ maybeSingle: async () => ({ data: { nome: h.tenant, logo_url: null, cor_acento: "#064B63" } }) }) },
    rpc: async (fn: string) => {
      if (fn === "eh_so_laboratorio") return { data: h.soLab, error: null };
      if (fn === "pode_ver_fichas") return { data: h.ver, error: null };
      if (fn === "pode_preencher_ficha") return { data: h.preencher, error: null };
      return { data: null, error: { code: "42883", message: "função inesperada" } };
    },
  }),
}));
vi.mock("@/lib/ficha/assinatura_leitura", () => ({
  situacaoDaAssinatura: async () => ({ assinatura: { nome: "Pessoa Exemplo", funcao: "Laboratorista", laboratorio: "Lab", em: "2031-08-02T15:30:00Z" }, anulada: false }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({
  getFichaById: h.getFichaById,
  registrarEmissaoFicha: h.registrar,
  nomeDoUsuario: h.nome,
}));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: async () => ({}),
  brutoDeProjeto: async () => ({}),
  resolverFe02Ref: async () => ({ invalida: false, codigo: undefined }),
}));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ contextoGmm: async () => undefined, origemGmmParaLaudo: h.origemGmm }));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({ getSpec: () => ({ fe_code: "FE17" }) }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: { FE17: h.exportar } }));
vi.mock("@/lib/export/pdf/render", () => ({ renderPdf: h.renderPdf }));

import { GET } from "../route";

const pedir = (format: "pdf" | "xlsx") =>
  GET({ nextUrl: new URL(`http://localhost/api/fichas/f1/export?format=${format}`) } as never, {
    params: Promise.resolve({ id: "f1" }),
  });

function fichaCom(status: string) {
  return { id: "f1", fe_code: "FE17", variante: null, codigo_exibicao: "F-1", status, resultado_calc: { x: 1 } };
}

beforeEach(() => {
  h.ver = true;
  h.preencher = true;
  h.soLab = false;
  h.cookie = "obra-1";
  h.tenant = "Cliente Exemplo";
  h.obraDaFicha = "obra-1";
  h.ordem = [];
  h.ficha = fichaCom("em_ensaio");
  h.getFichaById.mockReset().mockImplementation(async () => h.ficha);
  h.renderPdf.mockReset().mockImplementation(async () => {
    h.ordem.push("gerar");
    return Buffer.from("%PDF-falso");
  });
  h.exportar.mockReset().mockResolvedValue(Buffer.from("PK-planilha"));
  h.registrar.mockReset().mockImplementation(async () => {
    h.ordem.push("registrar");
    return true;
  });
  h.nome.mockReset().mockResolvedValue("Maria Fictícia");
  h.origemGmm.mockReset().mockResolvedValue(undefined);
});

describe("PDF antes da validação", () => {
  it.each(["rascunho", "em_coleta", "em_ensaio", "reprovado", "repetido", "descartado"])(
    "%s: gera com a marca (situação, nome de quem emitiu, data e hora), registra e entrega",
    async (status) => {
      h.ficha = fichaCom(status);
      const res = await pedir("pdf");
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      const marca = h.renderPdf.mock.calls[0][5];
      expect(h.renderPdf.mock.calls[0][6]).toBe("#064B63");
      expect(marca).toMatchObject({ emitidoPor: "Maria Fictícia" });
      expect(marca.situacao).toBeTruthy();
      expect(marca.emitidoEm).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
      expect(h.registrar).toHaveBeenCalledWith("f1");
    }
  );

  // DECISÃO-474: a origem da densidade máxima sai no laudo, validado ou não.
  it.each(["em_ensaio", "validado"])("%s: a origem da densidade máxima chega ao laudo", async (status) => {
    h.ficha = fichaCom(status);
    h.origemGmm.mockResolvedValue("PCS-9");
    await pedir("pdf");
    expect(h.origemGmm).toHaveBeenCalledWith(expect.objectContaining({ id: "f1" }), "obra-1");
    expect(h.renderPdf.mock.calls[0][7]).toBe("PCS-9");
  });

  it("ordem: gerar o PDF, depois registrar, depois entregar", async () => {
    await pedir("pdf");
    expect(h.ordem).toEqual(["gerar", "registrar"]);
  });

  it("sem nome cadastrado, a faixa usa o rótulo neutro (nunca e-mail nem id)", async () => {
    h.nome.mockResolvedValue(null);
    await pedir("pdf");
    expect(h.renderPdf.mock.calls[0][5].emitidoPor).toBe("Usuário da obra");
  });

  it("se o registro falha, o arquivo NÃO sai: 500 com frase simples e sem o PDF", async () => {
    h.registrar.mockResolvedValue(false);
    const res = await pedir("pdf");
    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    const corpo = JSON.stringify(await res.json());
    expect(corpo).toMatch(/registrar/);
    expect(corpo).not.toMatch(/PDF-falso/);
    expect(h.ordem).toEqual(["gerar"]);
    expect(h.registrar).toHaveBeenCalledTimes(1);
  });

  it("se o registro lança, também 500 sem arquivo", async () => {
    h.registrar.mockRejectedValue(new Error("conexão caiu"));
    const res = await pedir("pdf");
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/conexão/);
  });

  it.each([null, "  "])("sem o nome da concessionária (%j) o PDF não sai: 500, nada gerado nem registrado", async (nome) => {
    h.tenant = nome;
    const res = await pedir("pdf");
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("nome da concessionária");
    expect(h.ordem).toEqual([]);
  });

  it("se a geração falha, nada é registrado", async () => {
    h.renderPdf.mockRejectedValue(new Error("falha ao gerar"));
    const res = await pedir("pdf");
    expect(res.status).toBe(500);
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("quem só vê (leitor) recebe 403 e nada é gerado nem registrado", async () => {
    h.preencher = false;
    const res = await pedir("pdf");
    expect(res.status).toBe(403);
    expect(h.renderPdf).not.toHaveBeenCalled();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("quem não vê a ficha (fiscal, apontador) recebe 403 sem ler a ficha", async () => {
    h.ver = false;
    h.preencher = false;
    const res = await pedir("pdf");
    expect(res.status).toBe(403);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });
});

describe("quem validou sai pelo nome, nunca pelo código interno", () => {
  const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
  beforeEach(() => {
    h.ficha = { ...fichaCom("validado"), validado_por: ID };
  });

  it("PDF e planilha recebem o nome cadastrado", async () => {
    await pedir("pdf");
    await pedir("xlsx");
    expect(h.nome).toHaveBeenCalledWith(ID);
    expect(h.renderPdf.mock.calls[0][1].validado_por).toBe("Maria Fictícia");
    expect(h.exportar.mock.calls[0][0].validado_por).toBe("Maria Fictícia");
  });

  it("sem nome legível, sai o rótulo neutro", async () => {
    h.nome.mockResolvedValue(null);
    await pedir("pdf");
    expect(h.renderPdf.mock.calls[0][1].validado_por).toBe("Usuário da obra");
  });

  it("ficha sem validador não busca nome", async () => {
    h.ficha = { ...fichaCom("validado"), validado_por: null };
    await pedir("pdf");
    expect(h.nome).not.toHaveBeenCalled();
    expect(h.renderPdf.mock.calls[0][1].validado_por).toBeNull();
  });
});

describe("ficha reprovada: quem vê as fichas também baixa o PDF", () => {
  beforeEach(() => {
    h.ficha = fichaCom("reprovado");
  });

  it("leitor (só vê): 200, com marca e situação Reprovado, e a emissão é registrada", async () => {
    h.preencher = false;
    const res = await pedir("pdf");
    expect(res.status).toBe(200);
    expect(h.renderPdf.mock.calls[0][5]).toMatchObject({ situacao: "Reprovado", emitidoPor: "Maria Fictícia" });
    expect(h.registrar).toHaveBeenCalledWith("f1");
    expect(h.ordem).toEqual(["gerar", "registrar"]);
  });

  it("quem não vê a ficha (fiscal da usina, apontador): 403, nada lido, gerado nem registrado", async () => {
    h.ver = false;
    h.preencher = false;
    const res = await pedir("pdf");
    expect(res.status).toBe(403);
    expect(h.getFichaById).not.toHaveBeenCalled();
    expect(h.renderPdf).not.toHaveBeenCalled();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("planilha segue fechada, também para o leitor", async () => {
    h.preencher = false;
    expect((await pedir("xlsx")).status).toBe(403);
    expect(h.exportar).not.toHaveBeenCalled();
  });

  it("leitor segue sem PDF das outras situações (em ensaio)", async () => {
    h.preencher = false;
    h.ficha = fichaCom("em_ensaio");
    expect((await pedir("pdf")).status).toBe(403);
    expect(h.registrar).not.toHaveBeenCalled();
  });
});

describe("Excel antes da validação", () => {
  it("não sai, nem para quem emite o PDF: 403 e o gerador não roda", async () => {
    const res = await pedir("xlsx");
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/planilha/i);
    expect(h.exportar).not.toHaveBeenCalled();
    expect(h.registrar).not.toHaveBeenCalled();
  });
});

describe("ficha validada: como hoje", () => {
  beforeEach(() => {
    h.ficha = fichaCom("validado");
  });

  it("PDF sai sem marca e sem registro", async () => {
    const res = await pedir("pdf");
    expect(res.status).toBe(200);
    expect(h.renderPdf).toHaveBeenCalledTimes(1);
    expect(h.renderPdf.mock.calls[0][5]).toBeUndefined();
    expect(h.renderPdf.mock.calls[0][6]).toBe("#064B63");
    expect(h.registrar).not.toHaveBeenCalled();
    expect(h.nome).not.toHaveBeenCalled();
  });

  it("Excel sai como sempre", async () => {
    const res = await pedir("xlsx");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("spreadsheetml");
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("leitor (só vê) baixa PDF e Excel da ficha validada", async () => {
    h.preencher = false;
    expect((await pedir("pdf")).status).toBe(200);
    expect((await pedir("xlsx")).status).toBe(200);
  });

  it("quem não vê a ficha segue com 403", async () => {
    h.ver = false;
    h.preencher = false;
    expect((await pedir("pdf")).status).toBe(403);
    expect((await pedir("xlsx")).status).toBe(403);
  });
});

describe("Laboratório (sem obra ativa): a obra vem da ficha", () => {
  beforeEach(() => {
    h.cookie = undefined;
    h.soLab = true;
    h.obraDaFicha = "obra-do-lab";
  });

  it("PDF antes da validação: gera com a marca e registra", async () => {
    const res = await pedir("pdf");
    expect(res.status).toBe(200);
    expect(h.renderPdf.mock.calls[0][5]).toMatchObject({ emitidoPor: "Maria Fictícia" });
    expect(h.registrar).toHaveBeenCalledWith("f1");
  });

  it("ficha validada: PDF sem marca e Excel", async () => {
    h.ficha = fichaCom("validado");
    expect((await pedir("pdf")).status).toBe(200);
    expect(h.renderPdf.mock.calls[0][5]).toBeUndefined();
    expect((await pedir("xlsx")).status).toBe(200);
  });

  it("Excel antes da validação segue fechado", async () => {
    expect((await pedir("xlsx")).status).toBe(403);
  });

  it("ficha fora da concessão dele (a RLS não a mostra): 404, nada gerado", async () => {
    h.obraDaFicha = null;
    const res = await pedir("pdf");
    expect(res.status).toBe(404);
    expect(h.getFichaById).not.toHaveBeenCalled();
    expect(h.renderPdf).not.toHaveBeenCalled();
  });

  it("outro papel sem obra ativa segue com 400", async () => {
    h.soLab = false;
    const res = await pedir("pdf");
    expect(res.status).toBe(400);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });
});
