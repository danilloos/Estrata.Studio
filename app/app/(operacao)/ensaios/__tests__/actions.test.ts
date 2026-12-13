import { describe, it, expect, vi, beforeEach } from "vitest";
import { createEnsaioAction, type CreateEnsaioState } from "../actions";

/**
 * Helper de narrowing — `CreateEnsaioState` inclui `null`, o que atrapalha o
 * acesso direto a `state.error` / `state.fieldErrors`. Este helper afirma
 * "é um estado de falha" e refina o tipo para o caller.
 */
function expectFailure(state: CreateEnsaioState): {
  error?: string;
  fieldErrors?: Record<string, string>;
} {
  if (state === null || state.ok) {
    throw new Error(`esperado estado de falha, recebido: ${JSON.stringify(state)}`);
  }
  const { ok: _ok, ...rest } = state;
  return rest;
}

// ----------------------------------------------------------------------------
// Mocks — action depende de: auth, supabase-server, queries, next/cache.
// ----------------------------------------------------------------------------

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

// Supabase client mock chainable — ação atual não chama createServerClient
// diretamente (delega a createEnsaio em queries), mas mantemos o mock para
// evitar regresões se a action precisar consultar algo no futuro.
const createServerClientMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => createServerClientMock(),
}));

// createEnsaio é chamado pela action com o payload montado.
const createEnsaioMock = vi.fn();
vi.mock("@/lib/ensaio/queries", () => ({
  createEnsaio: (...args: unknown[]) => createEnsaioMock(...args),
}));

const resolverRefCamadaMock = vi.fn();
vi.mock("@/lib/sondagem/ensaios", () => ({
  resolverRefCamada: (...args: unknown[]) => resolverRefCamadaMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

const USER = { id: "user-1" };
const OBRA_ID = "obra-1";
const ENSAIO_ID = "ensaio-new";
const LOTE_ID = "550e8400-e29b-41d4-a716-446655440000";

function buildFormData(overrides: {
  familia?: string;
  etapa?: string;
  ref_tipo?: string;
  ref_id?: string;
  ref_label?: string;
  tipo?: string;
  norma?: string;
  resultado_valor?: string;
  resultado_unidade?: string;
  parecer?: string;
  responsavel?: string;
  laboratorio?: string;
  data?: string;
}): FormData {
  const fd = new FormData();
  fd.set("familia", overrides.familia ?? "misturas_asfalticas");
  fd.set("etapa", overrides.etapa ?? "usinagem");
  fd.set("ref_tipo", overrides.ref_tipo ?? "lote");
  if (overrides.ref_id !== undefined) fd.set("ref_id", overrides.ref_id);
  if (overrides.ref_label !== undefined) fd.set("ref_label", overrides.ref_label);
  fd.set("tipo", overrides.tipo ?? "teor_de_ligante");
  if (overrides.norma !== undefined) fd.set("norma", overrides.norma);
  fd.set(
    "resultado_valor",
    overrides.resultado_valor ?? "5,2"
  );
  if (overrides.resultado_unidade !== undefined)
    fd.set("resultado_unidade", overrides.resultado_unidade);
  if (overrides.parecer !== undefined) fd.set("parecer", overrides.parecer);
  if (overrides.responsavel !== undefined)
    fd.set("responsavel", overrides.responsavel);
  if (overrides.laboratorio !== undefined)
    fd.set("laboratorio", overrides.laboratorio);
  fd.set("data", overrides.data ?? "2026-07-29T10:30");
  return fd;
}

describe("createEnsaioAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER);
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    createEnsaioMock.mockResolvedValue({ id: ENSAIO_ID });
    revalidatePathMock.mockReturnValue(undefined);
  });

  // ------------------------------------------------------------------------
  // Caminho feliz
  // ------------------------------------------------------------------------

  it("cria ensaio com payload mínimo: chama createEnsaio, revalida /ensaios, retorna ok", async () => {
    const fd = buildFormData({ ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    expect(state).toEqual({ ok: true, ensaioId: ENSAIO_ID });
    expect(createEnsaioMock).toHaveBeenCalledTimes(1);
    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        familia: "misturas_asfalticas",
        etapa: "usinagem",
        ref_tipo: "lote",
        ref_id: LOTE_ID,
        tipo: "teor_de_ligante",
        obra_id: OBRA_ID,
      })
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/ensaios");
  });

  it("monta jsonb resultado com valor numérico + unidade", async () => {
    const fd = buildFormData({
      ref_id: LOTE_ID,
      resultado_valor: "5,2",
      resultado_unidade: "%",
    });

    await createEnsaioAction(null, fd);

    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        resultado: { valor: 5.2, unidade: "%" },
      })
    );
  });

  it("aceita ponto decimal em resultado_valor (5.2 → 5.2 number)", async () => {
    const fd = buildFormData({
      ref_id: LOTE_ID,
      resultado_valor: "5.2",
    });

    await createEnsaioAction(null, fd);

    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        resultado: expect.objectContaining({ valor: 5.2 }),
      })
    );
  });

  it("mantém string para valor categórico ('conforme')", async () => {
    const fd = buildFormData({
      ref_id: LOTE_ID,
      resultado_valor: "conforme",
    });

    await createEnsaioAction(null, fd);

    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        resultado: expect.objectContaining({ valor: "conforme" }),
      })
    );
  });

  it("mantém string para faixa categórica ('Faixa IV — conforme')", async () => {
    const fd = buildFormData({
      ref_id: LOTE_ID,
      resultado_valor: "Faixa IV — conforme",
    });

    await createEnsaioAction(null, fd);

    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        resultado: expect.objectContaining({
          valor: "Faixa IV — conforme",
        }),
      })
    );
  });

  it("ref_tipo='rodovia_km' → ref_id null (mesmo se FormData trouxer valor)", async () => {
    const fd = buildFormData({
      ref_tipo: "rodovia_km",
      ref_label: "BR-116 km 423+500",
      ref_id: LOTE_ID, // a action deve ignorar via buildInsertPayload
    });

    await createEnsaioAction(null, fd);

    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ref_tipo: "rodovia_km",
        ref_id: null,
        ref_label: "BR-116 km 423+500",
      })
    );
  });

  it("passa opcionais quando preenchidos (norma, parecer, responsavel, laboratorio)", async () => {
    const fd = buildFormData({
      ref_id: LOTE_ID,
      norma: "DNIT 041-ME",
      parecer: "aprovado",
      responsavel: "Bruna Ferraz",
      laboratorio: "Lab Central",
    });

    await createEnsaioAction(null, fd);

    expect(createEnsaioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        norma: "DNIT 041-ME",
        parecer: "aprovado",
        responsavel: "Bruna Ferraz",
        laboratorio: "Lab Central",
      })
    );
  });

  // ------------------------------------------------------------------------
  // Validação zod (FormData inválido)
  // ------------------------------------------------------------------------

  it("FormData inválido (familia vazia): retorna fieldError, NÃO chama createEnsaio", async () => {
    const fd = buildFormData({ familia: "", ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.familia).toBeTruthy();
    expect(createEnsaioMock).not.toHaveBeenCalled();
  });

  it("FormData inválido (etapa vazia): retorna fieldError", async () => {
    const fd = buildFormData({ etapa: "", ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.etapa).toBeTruthy();
    expect(createEnsaioMock).not.toHaveBeenCalled();
  });

  it("FormData inválido (tipo vazio): retorna fieldError", async () => {
    const fd = buildFormData({ tipo: "", ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.tipo).toMatch(/obrigatório/i);
    expect(createEnsaioMock).not.toHaveBeenCalled();
  });

  it("FormData inválido (resultado_valor vazio): retorna fieldError", async () => {
    const fd = buildFormData({ resultado_valor: "", ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.resultado_valor).toBeTruthy();
  });

  it("FormData inválido (data em formato brasileiro): retorna fieldError", async () => {
    const fd = buildFormData({
      data: "29/07/2026",
      ref_id: LOTE_ID,
    });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.data).toBeTruthy();
  });

  it("FormData inválido (ref_id não-UUID): retorna fieldError", async () => {
    const fd = buildFormData({ ref_id: "not-a-uuid" });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.ref_id).toBeTruthy();
    expect(createEnsaioMock).not.toHaveBeenCalled();
  });

  // ------------------------------------------------------------------------
  // Erros propagados da camada de queries
  // ------------------------------------------------------------------------

  it("createEnsaio retorna error (RLS): propaga mensagem de acesso negado", async () => {
    createEnsaioMock.mockResolvedValue({
      error: "Acesso negado: você não tem permissão nesta obra.",
    });
    const fd = buildFormData({ ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/Acesso negado/);
  });

  it("createEnsaio retorna error (check constraint): propanga tradução", async () => {
    createEnsaioMock.mockResolvedValue({
      error: "Valor inválido para etapa, familia, ref_tipo ou parecer.",
    });
    const fd = buildFormData({ ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/inválido/i);
  });

  it("createEnsaio retorna error genérico: retorna mensagem default", async () => {
    createEnsaioMock.mockResolvedValue({ error: "Falha ao salvar ensaio." });
    const fd = buildFormData({ ref_id: LOTE_ID });

    const state = await createEnsaioAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/Falha ao salvar ensaio/);
  });

  // ------------------------------------------------------------------------
  // T-193 — referência a camada de sondagem verificada no servidor
  // ------------------------------------------------------------------------
  describe("ref_tipo=sondagem_camada", () => {
    const CAMADA_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    const camadaFd = (extra: { ref_id?: string; ref_label?: string }) =>
      buildFormData({ ref_tipo: "sondagem_camada", ...extra });

    it("recusa ref_id ausente sem consultar nem gravar", async () => {
      const state = expectFailure(await createEnsaioAction(null, camadaFd({ ref_label: "forjado" })));
      expect(state.fieldErrors?.ref_id ?? state.error).toBeTruthy();
      expect(createEnsaioMock).not.toHaveBeenCalled();
    });

    it("recusa ref_id forjado (uuid que não resolve): erro pt-BR, nada gravado", async () => {
      resolverRefCamadaMock.mockResolvedValue(null);
      const state = expectFailure(
        await createEnsaioAction(null, camadaFd({ ref_id: CAMADA_ID, ref_label: "forjado" }))
      );
      expect(resolverRefCamadaMock).toHaveBeenCalledWith(CAMADA_ID);
      expect(state.error).toBe("Camada de sondagem não encontrada ou sem acesso.");
      expect(createEnsaioMock).not.toHaveBeenCalled();
    });

    it("camada válida: grava com o rótulo do servidor, ignorando o ref_label do cliente", async () => {
      resolverRefCamadaMock.mockResolvedValue({ rotulo: "SP-001 · 1,00–2,45 m", href: "/sondagens/s1", sondagemId: "s1" });
      const state = await createEnsaioAction(null, camadaFd({ ref_id: CAMADA_ID, ref_label: "rótulo do cliente" }));
      expect(state).toEqual({ ok: true, ensaioId: ENSAIO_ID });
      const payload = createEnsaioMock.mock.calls[0][0];
      expect(payload.ref_tipo).toBe("sondagem_camada");
      expect(payload.ref_id).toBe(CAMADA_ID);
      expect(payload.ref_label).toBe("SP-001 · 1,00–2,45 m");
    });

    it("outros ref_tipo não consultam a camada", async () => {
      await createEnsaioAction(null, buildFormData({ ref_tipo: "rodovia_km", ref_label: "km 10" }));
      expect(resolverRefCamadaMock).not.toHaveBeenCalled();
    });
  });

  // Não existe action de edição de ensaio (só create): a referência não muda após a criação.
});
