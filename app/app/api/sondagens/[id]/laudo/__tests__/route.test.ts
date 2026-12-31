import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  limite: false,
  sondagem: null as unknown,
  pode: vi.fn(),
  historico: vi.fn(),
  ensaios: vi.fn(),
  tenant: { data: null as unknown, error: null as unknown },
  render: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => h.limite, respostaRateLimit: () => new Response("{}", { status: 429 }) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: () => ({ select: () => ({ maybeSingle: async () => h.tenant }) }),
  }),
}));
vi.mock("@/lib/auth", () => ({ podeVerRelatoriosConcessao: h.pode, SEM_ACESSO_RELATORIOS: "Sem acesso a relatórios." }));
vi.mock("@/lib/sondagem/queries", () => ({ getSondagem: async () => h.sondagem }));
vi.mock("@/lib/sondagem/ensaios", () => ({ listEnsaiosPorCamadas: h.ensaios }));
vi.mock("@/lib/testemunho/historico", () => ({ lerHistorico: h.historico }));
vi.mock("@/lib/export/pdf/render", () => ({ renderLaudoTestemunho: h.render }));

import { GET } from "../route";

const ID = "3f0c2c3e-6f1a-4a39-9d58-0a2a7f3b9a11";
const chamar = (id = ID) => GET({} as never, { params: Promise.resolve({ id }) });
const HISTORICO = { envio: { codigo: "G-0001" }, recebimento: { situacao: "integra", decisao: null }, naoEnsaiar: new Map([["c1", { motivo: "Fina", por: "Ana", em: "2026-01-01" }]]) };

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { id: "u1" };
  h.limite = false;
  h.sondagem = { id: ID, codigo: "CPA 0001/é", tipo: "testemunho", projeto_id: "p1", camadas: [{ id: "c1", sufixo: "A" }] };
  h.pode.mockResolvedValue(true);
  h.historico.mockResolvedValue({ ok: true, historico: HISTORICO });
  h.ensaios.mockResolvedValue({ porCamada: new Map(), falhou: false });
  h.tenant = { data: { nome: "Cliente", logo_url: "/logo.png", cor_acento: "#064B63" }, error: null };
  h.render.mockResolvedValue(Buffer.from("%PDF-1"));
});

describe("GET /api/sondagens/[id]/laudo", () => {
  it("entrega o PDF para baixar, sem guardar cópia, com o nome e a marca do cliente", async () => {
    const r = await chamar();
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/pdf");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="laudo-CPA_0001.pdf"');
    expect(await r.text()).toBe("%PDF-1");
    expect(h.pode).toHaveBeenCalledWith("p1");
    expect(h.render).toHaveBeenCalledWith(expect.objectContaining({ tenantNome: "Cliente", corAcento: "#064B63" }), "/logo.png");
  });

  it("recusa id inválido, sem sessão, acima do limite e sem o papel", async () => {
    expect((await chamar("abc")).status).toBe(400);
    h.pode.mockResolvedValue(false);
    expect((await chamar()).status).toBe(403);
    expect(h.historico).not.toHaveBeenCalled();
    h.limite = true;
    expect((await chamar()).status).toBe(429);
    h.user = null;
    expect((await chamar()).status).toBe(401);
    expect(h.render).not.toHaveBeenCalled();
  });

  it("furo invisível ou de outro tipo: 404", async () => {
    h.sondagem = { ...(h.sondagem as object), tipo: "spt" };
    expect((await chamar()).status).toBe(404);
    h.sondagem = null;
    expect((await chamar()).status).toBe(404);
  });

  it("falta alguma coisa: 409 com a lista, sem gerar o PDF", async () => {
    h.historico.mockResolvedValue({ ok: true, historico: { ...HISTORICO, naoEnsaiar: new Map() } });
    const r = await chamar();
    expect(r.status).toBe(409);
    expect((await r.json()).faltas).toEqual([expect.stringMatching(/^Camada A: falta/)]);
    expect(h.render).not.toHaveBeenCalled();
  });

  it("leitura que falha ou erro ao gerar: 500 sem detalhe interno, nunca laudo incompleto", async () => {
    h.ensaios.mockResolvedValueOnce({ porCamada: new Map(), falhou: true });
    expect((await chamar()).status).toBe(500);
    h.historico.mockResolvedValueOnce({ ok: false, error: "x" });
    expect((await chamar()).status).toBe(500);
    h.tenant = { data: null, error: { message: "SEGREDO" } };
    expect((await chamar()).status).toBe(500);
    h.tenant = { data: { nome: " ", logo_url: null, cor_acento: null }, error: null };
    expect((await chamar()).status).toBe(500);
    expect(h.render).not.toHaveBeenCalled();
    h.tenant = { data: { nome: "Cliente", logo_url: null, cor_acento: null }, error: null };
    h.render.mockRejectedValue(new Error("SEGREDO"));
    const r = await chamar();
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("SEGREDO");
    expect(h.render).toHaveBeenCalledOnce();
  });
});
