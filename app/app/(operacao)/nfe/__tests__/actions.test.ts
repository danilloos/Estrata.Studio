import { describe, it, expect, vi, beforeEach } from "vitest";
import { createNfeAction, validateUpload, type CreateNfeState } from "../actions";

/**
 * Helper de narrowing — `CreateNfeState` inclui `null`, o que atrapalha o
 * acesso direto a `state.error` / `state.fieldErrors`. Este helper afirma
 * "é um estado de falha" e refina o tipo para o caller.
 */
function expectFailure(state: CreateNfeState): {
  error?: string;
  fieldErrors?: Record<string, string>;
} {
  if (state === null || state.ok) {
    throw new Error(`esperado estado de falha, recebido: ${JSON.stringify(state)}`);
  }
  // narrowed: { ok: false; error?: string; fieldErrors?: Record<string, string> }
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

// Supabase client chainável só até app_user.maybeSingle() — único uso na action.
const maybeSingleMock = vi.fn();
const fakeSupabase = {
  from: () => ({
    select: () => ({
      eq: () => ({ maybeSingle: maybeSingleMock }),
    }),
  }),
};
const createServerClientMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => createServerClientMock(),
}));

const createNfeMock = vi.fn();
const attachNfePdfMock = vi.fn();
vi.mock("@/lib/nfe/queries", () => ({
  createNfe: (...args: unknown[]) => createNfeMock(...args),
  attachNfePdf: (...args: unknown[]) => attachNfePdfMock(...args),
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

// Pedidos em aberto do fornecedor: módulo de outra tarefa, aqui de mentira.
const lerPedidosMock = vi.fn();
vi.mock("@/lib/ligante_conta/queries", () => ({
  lerPedidosEmAberto: (...args: unknown[]) => lerPedidosMock(...args),
}));

// ----------------------------------------------------------------------------
// Fixtures
// ----------------------------------------------------------------------------

const USER = { id: "user-1" };
const OBRA_ID = "obra-1";
const TENANT_ID = "tenant-1";
const NF_ID = "nf-new";
const PEDIDO_ID = "550e8400-e29b-41d4-a716-446655440000";
const FORNECEDOR_ID = "550e8400-e29b-41d4-a716-446655440001";

function buildFormData(overrides: {
  numero?: string;
  pedidoId?: string;
  fornecedorId?: string;
  data_nf?: string;
  quantidade_t?: string;
  anexo?: File | null;
}): FormData {
  const fd = new FormData();
  fd.set("numero", overrides.numero ?? "NF-001");
  fd.set("data_nf", overrides.data_nf ?? "2026-07-16");
  fd.set("pedido_id", overrides.pedidoId ?? PEDIDO_ID);
  fd.set("fornecedor_id", overrides.fornecedorId ?? FORNECEDOR_ID);
  fd.set("quantidade_t", overrides.quantidade_t ?? "25");
  // opcionais não preenchidos por padrão (testam o caminho mínimo)
  if (overrides.anexo) {
    fd.set("anexo", overrides.anexo);
  }
  return fd;
}

/** PDF válido: %PDF + filler até `size` bytes. */
function buildValidPdf(size = 1024): File {
  const bytes = new Uint8Array(size);
  bytes[0] = 0x25; // %
  bytes[1] = 0x50; // P
  bytes[2] = 0x44; // D
  bytes[3] = 0x46; // F
  return new File([bytes], "doc.pdf", { type: "application/pdf" });
}

/** HTML mascarado de PDF: `<htm` magic + `type: application/pdf` (caso do bug). */
function buildHtmlAsPdf(): File {
  const content = "<html><body>not a pdf</body></html>";
  return new File([content], "fake.pdf", { type: "application/pdf" });
}

describe("createNfeAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUserMock.mockResolvedValue(USER);
    requireActiveObraMock.mockResolvedValue(OBRA_ID);
    createServerClientMock.mockResolvedValue(fakeSupabase);
    maybeSingleMock.mockResolvedValue({ data: { tenant_id: TENANT_ID } });
    createNfeMock.mockResolvedValue({ id: NF_ID });
    attachNfePdfMock.mockResolvedValue({});
    revalidatePathMock.mockReturnValue(undefined);
    lerPedidosMock.mockResolvedValue({ ok: true, pedidos: [{ id: PEDIDO_ID, fornecedorId: FORNECEDOR_ID }] });
  });

  // ------------------------------------------------------------------------
  // Caminho feliz
  // ------------------------------------------------------------------------

  it("cria NF sem anexo: chama createNfe, NÃO chama attachNfePdf, retorna ok", async () => {
    const fd = buildFormData({});

    const state = await createNfeAction(null, fd);

    expect(state).toEqual({ ok: true, nfId: NF_ID });
    expect(createNfeMock).toHaveBeenCalledTimes(1);
    expect(createNfeMock).toHaveBeenCalledWith(
      OBRA_ID,
      expect.objectContaining({ numero: "NF-001", pedido_id: PEDIDO_ID })
    );
    // Ligante e usina saem do pedido, no banco: a action não os manda.
    const payload = createNfeMock.mock.calls[0][1];
    expect(payload).not.toHaveProperty("ligante_id");
    expect(payload).not.toHaveProperty("usina_id");
    expect(lerPedidosMock).toHaveBeenCalledWith(OBRA_ID, [FORNECEDOR_ID]);
    expect(attachNfePdfMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).toHaveBeenCalledWith("/nfe");
  });

  it("cria NF com PDF válido: chama createNfe E attachNfePdf", async () => {
    const pdf = buildValidPdf(1024);
    const fd = buildFormData({ anexo: pdf });

    const state = await createNfeAction(null, fd);

    expect(state).toEqual({ ok: true, nfId: NF_ID });
    expect(createNfeMock).toHaveBeenCalledTimes(1);
    expect(attachNfePdfMock).toHaveBeenCalledTimes(1);
    expect(attachNfePdfMock).toHaveBeenCalledWith(
      expect.objectContaining({
        nfId: NF_ID,
        obraId: OBRA_ID,
        tenantId: TENANT_ID,
        file: pdf,
      })
    );
  });

  it("NF criada mas anexo falha no upload: retorna ok:true (sem rollback)", async () => {
    attachNfePdfMock.mockResolvedValue({ error: "upload exploded" });
    const fd = buildFormData({ anexo: buildValidPdf() });

    const state = await createNfeAction(null, fd);

    expect(state).toEqual({ ok: true, nfId: NF_ID });
    expect(createNfeMock).toHaveBeenCalledTimes(1);
    expect(attachNfePdfMock).toHaveBeenCalledTimes(1);
  });

  // ------------------------------------------------------------------------
  // Validação zod (FormData inválido)
  // ------------------------------------------------------------------------

  it("FormData inválido (numero vazio): retorna fieldErrors, NÃO chama createNfe", async () => {
    const fd = buildFormData({ numero: "" });

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.numero).toBeTruthy();
    expect(createNfeMock).not.toHaveBeenCalled();
    expect(attachNfePdfMock).not.toHaveBeenCalled();
  });

  it("FormData inválido (pedido_id não-UUID): retorna fieldError", async () => {
    const fd = buildFormData({ pedidoId: "not-a-uuid" });

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.pedido_id).toBeTruthy();
    expect(createNfeMock).not.toHaveBeenCalled();
  });

  it("sem pedido: erro no campo do pedido, NÃO chama createNfe", async () => {
    const fd = buildFormData({ pedidoId: "" });

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.pedido_id).toBe("Escolha o pedido de ligante desta nota.");
    expect(createNfeMock).not.toHaveBeenCalled();
  });

  it("sem fornecedor: erro no campo do fornecedor, NÃO chama createNfe", async () => {
    const fd = buildFormData({ fornecedorId: "" });

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.fornecedor_id).toBe("Escolha o fornecedor.");
    expect(createNfeMock).not.toHaveBeenCalled();
  });

  it("pedido que não está em aberto para o fornecedor é recusado sem chamar createNfe", async () => {
    lerPedidosMock.mockResolvedValue({ ok: true, pedidos: [] });
    const fd = buildFormData({});

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.pedido_id).toBe("Escolha um pedido em aberto deste fornecedor.");
    expect(createNfeMock).not.toHaveBeenCalled();
    expect(attachNfePdfMock).not.toHaveBeenCalled();
  });

  it("falha ao ler os pedidos: volta a frase da leitura, NÃO chama createNfe", async () => {
    lerPedidosMock.mockResolvedValue({ ok: false, error: "Não foi possível ler os pedidos." });
    const state = await createNfeAction(null, buildFormData({}));

    expect(expectFailure(state).error).toBe("Não foi possível ler os pedidos.");
    expect(createNfeMock).not.toHaveBeenCalled();
  });

  // ------------------------------------------------------------------------
  // Validação de upload (T-11.3) — size + magic bytes
  // ------------------------------------------------------------------------

  it("rejeita anexo > 10MB antes de criar a NF (fieldError em 'anexo')", async () => {
    const oversized = buildValidPdf(10 * 1024 * 1024 + 1);
    const fd = buildFormData({ anexo: oversized });

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.anexo).toMatch(/10 MB/);
    expect(failure.error).toMatch(/10 MB/);
    // CRÍTICO: insert não pode acontecer (NF órfã seria criada)
    expect(createNfeMock).not.toHaveBeenCalled();
    expect(attachNfePdfMock).not.toHaveBeenCalled();
  });

  it("aceita anexo exatamente no limite de 10MB", async () => {
    const exact = buildValidPdf(10 * 1024 * 1024);
    const fd = buildFormData({ anexo: exact });

    const state = await createNfeAction(null, fd);

    expect(state).toEqual({ ok: true, nfId: NF_ID });
    expect(attachNfePdfMock).toHaveBeenCalledTimes(1);
  });

  it("rejeita anexo com magic bytes não-%PDF (conteúdo HTML)", async () => {
    const htmlDisguised = buildHtmlAsPdf();
    const fd = buildFormData({ anexo: htmlDisguised });

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.fieldErrors?.anexo).toMatch(/%PDF/);
    // bug reproduzido em 2026-07-15: mime application/pdf não basta, magic bytes pega
    expect(createNfeMock).not.toHaveBeenCalled();
  });

  it("PDF de 4 bytes exatos (%PDF) é aceito (boundary inferior do magic)", async () => {
    const minPdf = new File(
      [new Uint8Array([0x25, 0x50, 0x44, 0x46])],
      "min.pdf",
      { type: "application/pdf" }
    );
    const fd = buildFormData({ anexo: minPdf });

    const state = await createNfeAction(null, fd);

    expect(state).toEqual({ ok: true, nfId: NF_ID });
  });

  // ------------------------------------------------------------------------
  // Auth / tenant
  // ------------------------------------------------------------------------

  it("sem tenant_id no app_user: retorna erro de sessão", async () => {
    maybeSingleMock.mockResolvedValue({ data: null });
    const fd = buildFormData({});

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/tenant/i);
    expect(createNfeMock).not.toHaveBeenCalled();
  });

  it("createNfe retorna error (e.g. unique violation): propaga para o usuário", async () => {
    createNfeMock.mockResolvedValue({
      error: "Já existe uma NF-e com este número nesta obra.",
    });
    const fd = buildFormData({});

    const state = await createNfeAction(null, fd);

    const failure = expectFailure(state);
    expect(failure.error).toMatch(/número/);
  });
});

// ----------------------------------------------------------------------------
// validateUpload — testes diretos da função exportada (cobertura isolada)
// ----------------------------------------------------------------------------

describe("validateUpload", () => {
  it("aceita PDF válido pequeno", async () => {
    const result = await validateUpload(buildValidPdf(100));
    expect(result.ok).toBe(true);
  });

  it("rejeita arquivo >10MB", async () => {
    const result = await validateUpload(buildValidPdf(10 * 1024 * 1024 + 1));
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/10 MB/);
  });

  it("rejeita magic bytes não-%PDF", async () => {
    const txt = new File([new Uint8Array([0x68, 0x65, 0x6c, 0x6c, 0x6f])], "h.txt", {
      type: "text/plain",
    });
    const result = await validateUpload(txt);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/%PDF/);
  });
});
