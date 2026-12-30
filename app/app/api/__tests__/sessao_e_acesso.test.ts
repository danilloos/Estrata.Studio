/**
 * T-214 C-04 — toda rota de `/api` que usa sessão responde 401 sem sessão, e
 * recusa (403/404) quem tem sessão mas não tem acesso à obra/concessão/ficha.
 * O middleware não protege `/api`, então a barreira é cada handler.
 *
 * Rotas públicas de propósito (`/api/health`, `/api/arquivos/publico`) ficam
 * na allowlist de `rotas_protegidas.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const OBRA = "00000000-0000-0000-0000-00000000000a";
const PROJETO = "33333333-3333-3333-3333-333333333333";

const h = vi.hoisted(() => ({
  user: null as { id: string } | null,
  cookieObra: undefined as string | undefined,
  temObra: true,
  getFichaById: vi.fn(),
  reimportar: vi.fn(),
  importarObras: vi.fn(),
  importarMarcos: vi.fn(),
  lerMarcos: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  estourouLimite: () => false,
  respostaRateLimit: () => new Response(null, { status: 429 }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (h.cookieObra ? { value: h.cookieObra } : undefined) }),
}));
// P-04: a exportação de ficha pergunta podeVerRelatorios; aqui o papel vê (o 403 por papel tem teste próprio).
vi.mock("@/lib/auth", () => ({
  ACTIVE_OBRA_COOKIE: "pavicycle_obra_id",
  podeVerRelatorios: async () => true,
  podeVerFichas: async () => true,
  exportacoesDaFicha: async () => ({ pdf: true, xlsx: true }),
  obraDaFicha: async () => null,
  ehSoLaboratorio: async () => false, // sem obra ativa a rota pergunta se é o laboratório (403 em vez de 400)
  SEM_ACESSO_RELATORIOS: "sem acesso a relatórios",
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    rpc: async () => ({ data: h.temObra, error: null }),
    from: h.from,
  }),
}));
vi.mock("@/lib/ficha/queries", () => ({ getFichaById: (...a: unknown[]) => h.getFichaById(...a) }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: {} }));
vi.mock("@/lib/export/pdf/render", () => ({ renderPdf: vi.fn() }));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({ getSpec: vi.fn() }));
vi.mock("@/lib/malha/reimport", () => ({ reimportarPlanilha: (...a: unknown[]) => h.reimportar(...a) }));
vi.mock("@/lib/malha/importar_obras", () => ({ importarObras: (...a: unknown[]) => h.importarObras(...a) }));
vi.mock("@/lib/malha/importar", () => ({ importarMarcos: (...a: unknown[]) => h.importarMarcos(...a) }));
vi.mock("@/lib/malha/queries", () => ({ lerMarcosCompletos: (...a: unknown[]) => h.lerMarcos(...a) }));
vi.mock("@/lib/malha/planilha_xlsx", () => ({ gerarPlanilhaMalha: vi.fn() }));
vi.mock("@/lib/jazida/queries", () => ({ buildOrigensDestinosExportRows: vi.fn() }));
vi.mock("@/lib/jazida/export", () => ({ buildOrigensDestinosXlsx: vi.fn() }));
vi.mock("@/lib/brasilapi/client", () => ({
  fetchCep: vi.fn(),
  fetchCnpj: vi.fn(),
  isCepValido: () => true,
  isCnpjValido: () => true,
  normalizarCnpj: (s: string) => s,
}));

import { POST as syncPost } from "../sync/route";
import { GET as fichaExport } from "../fichas/[id]/export/route";
import { GET as jazidasExport } from "../jazidas/export/route";
import { GET as malhaExport } from "../malha/[projetoId]/export/route";
import { POST as malhaImportar } from "../malha/[projetoId]/importar/route";
import { POST as malhaImportarObras } from "../malha/[projetoId]/importar-obras/route";
import { POST as malhaReimport } from "../malha/[projetoId]/reimport/route";
import { POST as mapasResolver } from "../mapas/resolver-coordenadas/route";
import { GET as cepGet } from "../brasilapi/cep/[cep]/route";
import { GET as cnpjGet } from "../brasilapi/cnpj/[cnpj]/route";

const paramsProjeto = { params: Promise.resolve({ projetoId: PROJETO }) };
const post = (url: string, body: BodyInit = "{}") => new Request(url, { method: "POST", body });

beforeEach(() => {
  vi.clearAllMocks();
  h.user = null;
  h.cookieObra = OBRA;
  h.temObra = true;
});

describe("sem sessão -> 401 (nenhuma consulta nem gravação acontece)", () => {
  it("POST /api/sync", async () => {
    const body = JSON.stringify({
      id: "00000000-0000-0000-0000-0000000000f1",
      kind: "lote_status_update",
      targetId: "00000000-0000-0000-0000-000000000011",
      novoStatus: "valido",
      justificativa: "",
      clientUpdatedAt: "2026-11-19T10:00:00.000Z",
    });
    const res = await syncPost(post("http://localhost/api/sync", body) as never);
    expect(res.status).toBe(401);
    expect(h.from).not.toHaveBeenCalled();
  });

  it("GET /api/fichas/[id]/export", async () => {
    const res = await fichaExport(
      new Request("http://localhost/api/fichas/x/export?format=xlsx") as never,
      { params: Promise.resolve({ id: "f-1" }) }
    );
    expect(res.status).toBe(401);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });

  it("GET /api/jazidas/export", async () => {
    expect((await jazidasExport()).status).toBe(401);
  });

  it("GET /api/malha/[projetoId]/export", async () => {
    const res = await malhaExport(new Request("http://localhost/x"), paramsProjeto);
    expect(res.status).toBe(401);
    expect(h.lerMarcos).not.toHaveBeenCalled();
  });

  it("POST /api/malha/[projetoId]/importar", async () => {
    const res = await malhaImportar(post("http://localhost/x"), paramsProjeto);
    expect(res.status).toBe(401);
    expect(h.importarMarcos).not.toHaveBeenCalled();
  });

  it("POST /api/malha/[projetoId]/importar-obras", async () => {
    const res = await malhaImportarObras(post("http://localhost/x"), paramsProjeto);
    expect(res.status).toBe(401);
    expect(h.importarObras).not.toHaveBeenCalled();
  });

  it("POST /api/malha/[projetoId]/reimport", async () => {
    const res = await malhaReimport(post("http://localhost/x", new FormData()), paramsProjeto);
    expect(res.status).toBe(401);
    expect(h.reimportar).not.toHaveBeenCalled();
  });

  it("POST /api/mapas/resolver-coordenadas", async () => {
    const req = { headers: new Headers(), json: async () => ({ url: "https://maps.app.goo.gl/x" }) } as never;
    expect((await mapasResolver(req)).status).toBe(401);
  });

  it("GET /api/brasilapi/cep/[cep]", async () => {
    const res = await cepGet({} as never, { params: Promise.resolve({ cep: "01001000" }) });
    expect(res.status).toBe(401);
  });

  it("GET /api/brasilapi/cnpj/[cnpj]", async () => {
    const res = await cnpjGet({} as never, { params: Promise.resolve({ cnpj: "11222333000181" }) });
    expect(res.status).toBe(401);
  });
});

describe("com sessão, sem acesso -> 403/404", () => {
  beforeEach(() => {
    h.user = { id: "u-1" };
  });

  const bodySync = JSON.stringify({
    id: "00000000-0000-0000-0000-0000000000f1",
    kind: "lote_status_update",
    targetId: "00000000-0000-0000-0000-000000000011",
    novoStatus: "valido",
    justificativa: "",
    clientUpdatedAt: "2026-11-19T10:00:00.000Z",
  });

  it("/api/sync: sem obra ativa no cookie -> 403", async () => {
    h.cookieObra = undefined;
    const res = await syncPost(post("http://localhost/api/sync", bodySync) as never);
    expect(res.status).toBe(403);
    expect(h.from).not.toHaveBeenCalled();
  });

  it("/api/sync: obra de outro tenant (user_has_obra falso) -> 403", async () => {
    h.temObra = false;
    const res = await syncPost(post("http://localhost/api/sync", bodySync) as never);
    expect(res.status).toBe(403);
    expect(h.from).not.toHaveBeenCalled();
  });

  it("/api/fichas/[id]/export: ficha de outra obra/tenant (RLS devolve null) -> 404", async () => {
    h.getFichaById.mockResolvedValue(null);
    const res = await fichaExport(
      new Request("http://localhost/api/fichas/f-9/export?format=xlsx") as never,
      { params: Promise.resolve({ id: "f-9" }) }
    );
    expect(res.status).toBe(404);
    expect(h.getFichaById).toHaveBeenCalledWith("f-9", OBRA);
  });

  it("/api/fichas/[id]/export: sem obra ativa -> 400 e não consulta a ficha", async () => {
    h.cookieObra = undefined;
    const res = await fichaExport(
      new Request("http://localhost/api/fichas/f-9/export?format=xlsx") as never,
      { params: Promise.resolve({ id: "f-9" }) }
    );
    expect(res.status).toBe(400);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });

  it("/api/malha/[projetoId]/reimport: concessão de outro cliente -> 403 repassado", async () => {
    h.reimportar.mockResolvedValue({ ok: false, status: 403, erro: "Concessão fora do seu cliente." });
    const arquivo = new File([new Uint8Array([1, 2, 3])], "m.xlsx");
    const req = { headers: new Headers(), formData: async () => ({ get: (k: string) => (k === "arquivo" ? arquivo : null) }) } as unknown as Request;
    const res = await malhaReimport(req, paramsProjeto);
    expect(res.status).toBe(403);
    expect(h.reimportar).toHaveBeenCalledTimes(1);
    expect(h.reimportar.mock.calls[0][0]).toBe(PROJETO);
  });

  it("/api/malha/[projetoId]/importar-obras: sem papel de administrador -> 403 repassado", async () => {
    h.importarObras.mockResolvedValue({ ok: false, status: 403, erro: "Só o administrador do cliente altera a malha." });
    const res = await malhaImportarObras(post("http://localhost/x", JSON.stringify({ obras: [] })), paramsProjeto);
    expect(res.status).toBe(403);
  });

  it("/api/malha/[projetoId]/importar: concessão de outro cliente -> 403 repassado", async () => {
    h.importarMarcos.mockResolvedValue({ ok: false, status: 403, erro: "Concessão fora do seu cliente." });
    const res = await malhaImportar(post("http://localhost/x", JSON.stringify({ marcos: [] })), paramsProjeto);
    expect(res.status).toBe(403);
  });

  it("/api/malha/[projetoId]/export: concessão que a RLS esconde (sem marcos) -> 404", async () => {
    h.lerMarcos.mockResolvedValue([]);
    const res = await malhaExport(new Request("http://localhost/x"), {
      params: Promise.resolve({ projetoId: PROJETO }),
    });
    expect(res.status).toBe(404);
  });
});
