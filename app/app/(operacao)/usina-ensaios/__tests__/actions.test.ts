import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: vi.fn(async () => ({ id: "user-1" })),
  listAccessibleObras: vi.fn(async () => [
    { id: "22222222-2222-2222-2222-222222222222", nome: "Obra Alfa", codigo: "OA", role: "operador", projeto_id: "p1", projeto_nome: "Concessão Alfa" },
  ]),
}));

const createFicha = vi.fn();
vi.mock("@/lib/ficha/queries", () => ({
  createFicha: (...a: unknown[]) => createFicha(...a),
}));

const nfeMaybeSingle = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: nfeMaybeSingle }) }) }),
  })),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { abrirFichaRecebimentoAction } from "../actions";

const UUIDS = {
  obra: "22222222-2222-2222-2222-222222222222",
  obraInacessivel: "44444444-4444-4444-4444-444444444444",
  nfe: "33333333-3333-3333-3333-333333333333",
  nfeOutraObra: "55555555-5555-5555-5555-555555555555",
};

beforeEach(() => {
  vi.clearAllMocks();
  nfeMaybeSingle.mockResolvedValue({
    data: { id: UUIDS.nfe, obra_id: UUIDS.obra, numero: "NF-001" },
    error: null,
  });
});

describe("abrirFichaRecebimentoAction", () => {
  it("recusa FE não catalogada", async () => {
    const r = await abrirFichaRecebimentoAction({ obraId: UUIDS.obra, nfeId: UUIDS.nfe, feCode: "FE99" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/não catalogada/i);
    expect(createFicha).not.toHaveBeenCalled();
  });

  it("recusa obra fora das acessíveis do usuário", async () => {
    const r = await abrirFichaRecebimentoAction({ obraId: UUIDS.obraInacessivel, nfeId: UUIDS.nfe, feCode: "FE17" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/obra/i);
  });

  it("recusa NF-e de outra obra", async () => {
    nfeMaybeSingle.mockResolvedValue({
      data: { id: UUIDS.nfeOutraObra, obra_id: "outra-obra", numero: "NF-002" },
      error: null,
    });
    const r = await abrirFichaRecebimentoAction({ obraId: UUIDS.obra, nfeId: UUIDS.nfeOutraObra, feCode: "FE17" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/não pertence/i);
  });

  it("recusa NF-e inexistente", async () => {
    nfeMaybeSingle.mockResolvedValue({ data: null, error: null });
    const r = await abrirFichaRecebimentoAction({ obraId: UUIDS.obra, nfeId: UUIDS.nfe, feCode: "FE17" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/não encontrada/i);
  });

  it("cria rascunho vinculado à NF-e (nfe_id)", async () => {
    createFicha.mockResolvedValue({ id: "ficha-1", unique_id: "FE17-2026-000001" });
    const r = await abrirFichaRecebimentoAction({ obraId: UUIDS.obra, nfeId: UUIDS.nfe, feCode: "FE17" });
    expect(r.ok).toBe(true);
    const [obraIdArg, payload] = createFicha.mock.calls[0];
    expect(obraIdArg).toBe(UUIDS.obra);
    expect(payload.nfe_id).toBe(UUIDS.nfe);
    expect(payload.familia).toBe("ligantes");
    expect(payload.obra).toBe("Obra Alfa");
    expect(r.ok ? r.uniqueId : null).toBeTruthy();
  });
});
