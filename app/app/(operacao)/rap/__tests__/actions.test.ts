import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createPilhaAction,
  anexarPilhaFotoAction,
  criarLevantamentoAction,
  anexarLevantamentoFotoAction,
  type CreatePilhaState,
} from "../actions";

// --- Mocks ----------------------------------------------------------------

const requireUser = vi.fn();
const requireActiveObra = vi.fn();
const createPilha = vi.fn();
const attachPilhaFoto = vi.fn();
const createLevantamento = vi.fn();
const attachLevantamentoFoto = vi.fn();
const revalidatePath = vi.fn();

vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: () => requireUser(),
  requireActiveObra: () => requireActiveObra(),
}));

vi.mock("@/lib/pilha/queries", () => ({
  createPilha: (args: unknown) => createPilha(args),
  attachPilhaFoto: (args: unknown) => attachPilhaFoto(args),
}));

vi.mock("@/lib/levantamento_rap/queries", () => ({
  createLevantamento: (args: unknown) => createLevantamento(args),
  attachLevantamentoFoto: (args: unknown) => attachLevantamentoFoto(args),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));

// --- Fixtures -------------------------------------------------------------

const OBRA_ID = "00000000-0000-0000-0000-000000000001";

function buildFormData(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  const base: Record<string, string> = {
    nome: "Pilha Teste",
    ...overrides,
  };
  for (const [k, v] of Object.entries(base)) {
    fd.set(k, v);
  }
  return fd;
}

beforeEach(() => {
  requireUser.mockReset();
  requireActiveObra.mockReset();
  createPilha.mockReset();
  attachPilhaFoto.mockReset();
  createLevantamento.mockReset();
  attachLevantamentoFoto.mockReset();
  revalidatePath.mockReset();

  requireUser.mockResolvedValue({ id: "user-1" });
  requireActiveObra.mockResolvedValue(OBRA_ID);
});

// A foto é validada pelo conteúdo (T-214 A-02): precisa da assinatura JPEG.
const JPEG_MINIMO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

function buildFotoFormData(overrides: { pilha_id?: string; foto?: File } = {}): FormData {
  const fd = new FormData();
  fd.set("pilha_id", overrides.pilha_id ?? "pilha-1");
  fd.set("foto", overrides.foto ?? new File([JPEG_MINIMO], "foto.jpg", { type: "image/jpeg" }));
  return fd;
}

// --- Happy path -----------------------------------------------------------

describe("createPilhaAction — happy path", () => {
  it("cria pilha com nome apenas e revalida /rap", async () => {
    createPilha.mockResolvedValueOnce({ id: "new-pilha-id" });
    const result = await createPilhaAction(null, buildFormData());

    expect(result).toEqual({ ok: true, pilhaId: "new-pilha-id" });
    expect(createPilha).toHaveBeenCalledWith({
      p_nome: "Pilha Teste",
      p_obra_id: OBRA_ID,
      p_rodovia: null,
      p_km: null,
      p_municipio: null,
      p_sentido: null,
      p_cerca_tela: null,
      p_tipo_estoque: null,
      p_latitude: null,
      p_longitude: null,
      p_observacao: null,
      p_usina_id: null,
      p_capturado_lat: null,
      p_capturado_lng: null,
      // T-106 — qualidade não informada vai como null explícito.
      p_teor_cap_residual_percent: null,
      p_umidade_percent: null,
      p_finos_percent: null,
      p_contaminacao: null,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/rap");
  });

  it("cria pilha com lat/lng (aceita vírgula decimal pt-BR)", async () => {
    createPilha.mockResolvedValueOnce({ id: "new-pilha-id" });
    await createPilhaAction(
      null,
      buildFormData({ latitude: "-23,5", longitude: "-46.6" })
    );
    expect(createPilha).toHaveBeenCalledWith(
      expect.objectContaining({
        p_latitude: -23.5,
        p_longitude: -46.6,
      })
    );
  });

  it("cria pilha com todos os campos opcionais preenchidos", async () => {
    createPilha.mockResolvedValueOnce({ id: "new-pilha-id" });
    await createPilhaAction(
      null,
      buildFormData({
        rodovia: "BR-116",
        km: "KM 100",
        municipio: "Curitiba",
        sentido: "crescente",
        cerca_tela: "telada",
        tipo_estoque: "definitivo",
        observacao: "Observação qualquer",
      })
    );
    expect(createPilha).toHaveBeenCalledWith(
      expect.objectContaining({
        p_rodovia: "BR-116",
        p_km: "KM 100",
        p_municipio: "Curitiba",
        p_sentido: "crescente",
        p_cerca_tela: "telada",
        p_tipo_estoque: "definitivo",
        p_observacao: "Observação qualquer",
      })
    );
  });

  it("cria pilha com usina_id e geo-auditoria (T-97)", async () => {
    createPilha.mockResolvedValueOnce({ id: "new-pilha-id" });
    await createPilhaAction(
      null,
      buildFormData({
        usina_id: "11111111-1111-1111-1111-111111111111",
        capturado_lat: "-23.5",
        capturado_lng: "-46.6",
      })
    );
    expect(createPilha).toHaveBeenCalledWith(
      expect.objectContaining({
        p_usina_id: "11111111-1111-1111-1111-111111111111",
        p_capturado_lat: -23.5,
        p_capturado_lng: -46.6,
      })
    );
  });
});

// --- Zod validation failures ----------------------------------------------

describe("createPilhaAction — validação zod", () => {
  it("rejeita nome vazio", async () => {
    const result = (await createPilhaAction(
      null,
      buildFormData({ nome: "" })
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.fieldErrors?.nome).toMatch(/Informe o nome/);
    }
    expect(createPilha).not.toHaveBeenCalled();
  });

  it("rejeita nome > 140 chars", async () => {
    const result = (await createPilhaAction(
      null,
      buildFormData({ nome: "P".repeat(141) })
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.fieldErrors?.nome).toMatch(/Máximo 140/);
    }
  });

  it("rejeita latitude sem longitude (refine)", async () => {
    const result = (await createPilhaAction(
      null,
      buildFormData({ latitude: "-23.5" })
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.fieldErrors?.latitude).toMatch(/juntos/);
    }
    expect(createPilha).not.toHaveBeenCalled();
  });

  it("rejeita longitude sem latitude (refine)", async () => {
    const result = (await createPilhaAction(
      null,
      buildFormData({ longitude: "-46.6" })
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.error).toMatch(/Verifique os campos/);
    }
  });

  it("rejeita latitude fora da faixa", async () => {
    const result = (await createPilhaAction(
      null,
      buildFormData({ latitude: "-91", longitude: "-46" })
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.fieldErrors?.latitude).toMatch(/Latitude mínima/);
    }
  });

  it("rejeita sentido inválido", async () => {
    const result = (await createPilhaAction(
      null,
      buildFormData({ sentido: "norte" })
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
  });
});

// --- Query errors ---------------------------------------------------------

describe("createPilhaAction — erros propagados do RPC", () => {
  it("propaga erro de duplicate key (nome repetido)", async () => {
    createPilha.mockResolvedValueOnce({
      error: "Já existe uma pilha com este nome nesta obra.",
    });
    const result = (await createPilhaAction(
      null,
      buildFormData()
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.error).toMatch(/Já existe uma pilha/);
    }
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("propaga erro de acesso negado (obra)", async () => {
    createPilha.mockResolvedValueOnce({
      error: "Acesso negado: você não tem permissão nesta obra.",
    });
    const result = (await createPilhaAction(
      null,
      buildFormData()
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.error).toMatch(/Acesso negado/);
    }
  });

  it("trata caso raro de createPilha retornar nem id nem error", async () => {
    createPilha.mockResolvedValueOnce({});
    const result = (await createPilhaAction(
      null,
      buildFormData()
    )) as CreatePilhaState;
    expect(result?.ok).toBe(false);
    if (result && !result.ok) {
      expect(result.error).toMatch(/Falha ao criar pilha/);
    }
  });
});

// --- Contrato ---------------------------------------------------------------

describe("createPilhaAction — contrato", () => {
  it("prev state é ignorado (aridade compatível com useFormState)", async () => {
    createPilha.mockResolvedValueOnce({ id: "x" });
    const prev: CreatePilhaState = { ok: false, error: "erro anterior" };
    const result = await createPilhaAction(prev, buildFormData());
    expect(result).toEqual({ ok: true, pilhaId: "x" });
  });

  it("aceita prev=null (estado inicial do useFormState)", async () => {
    createPilha.mockResolvedValueOnce({ id: "x" });
    const result = await createPilhaAction(null, buildFormData());
    expect(result).toEqual({ ok: true, pilhaId: "x" });
  });
});

// --- anexarPilhaFotoAction (T-110) -----------------------------------------

describe("anexarPilhaFotoAction", () => {
  it("sucesso: chama attachPilhaFoto e revalida /rap/[id]", async () => {
    attachPilhaFoto.mockResolvedValueOnce({ id: "anexo-1" });
    const result = await anexarPilhaFotoAction(null, buildFotoFormData({ pilha_id: "pilha-9" }));

    expect(result).toEqual({ ok: true, anexoId: "anexo-1" });
    expect(attachPilhaFoto).toHaveBeenCalledWith(
      expect.objectContaining({ pilhaId: "pilha-9", obraId: OBRA_ID })
    );
    expect(revalidatePath).toHaveBeenCalledWith("/rap/pilha-9");
  });

  describe("envio único (0203)", () => {
    const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
    const comEnvio = (envio: string | null) => {
      const fd = buildFotoFormData({ pilha_id: "pilha-9" });
      if (envio !== null) fd.set("envio_id", envio);
      return fd;
    };

    it("leva o identificador do envio até a gravação; o segundo envio devolve o mesmo anexo", async () => {
      attachPilhaFoto.mockResolvedValue({ id: ENVIO });
      const a = await anexarPilhaFotoAction(null, comEnvio(ENVIO));
      const b = await anexarPilhaFotoAction(null, comEnvio(ENVIO));
      expect(a).toEqual({ ok: true, anexoId: ENVIO });
      expect(b).toEqual(a);
      expect(attachPilhaFoto).toHaveBeenNthCalledWith(1, expect.objectContaining({ envioId: ENVIO }));
      expect(attachPilhaFoto).toHaveBeenNthCalledWith(2, expect.objectContaining({ envioId: ENVIO }));
    });

    it("identificador que não é UUID, ou ausente (tela antiga): segue sem identificador", async () => {
      attachPilhaFoto.mockResolvedValue({ id: "anexo-1" });
      await anexarPilhaFotoAction(null, comEnvio("isto-nao-e-uuid"));
      await anexarPilhaFotoAction(null, comEnvio(null));
      expect(attachPilhaFoto).toHaveBeenNthCalledWith(1, expect.objectContaining({ envioId: undefined }));
      expect(attachPilhaFoto).toHaveBeenNthCalledWith(2, expect.objectContaining({ envioId: undefined }));
    });
  });

  it("rejeita sem pilha_id", async () => {
    const result = await anexarPilhaFotoAction(null, buildFotoFormData({ pilha_id: "" }));
    expect(result).toEqual({ ok: false, error: "Pilha não identificada." });
    expect(attachPilhaFoto).not.toHaveBeenCalled();
  });

  it("rejeita arquivo que não é imagem", async () => {
    const fd = buildFotoFormData({
      foto: new File(["fake"], "doc.pdf", { type: "application/pdf" }),
    });
    const result = await anexarPilhaFotoAction(null, fd);
    expect(result).toEqual({ ok: false, error: "Apenas fotos PNG, JPEG ou WEBP são aceitas." });
    expect(attachPilhaFoto).not.toHaveBeenCalled();
  });

  it("rejeita arquivo acima de 8 MB", async () => {
    const big = new File([new Uint8Array(8 * 1024 * 1024 + 1)], "grande.jpg", {
      type: "image/jpeg",
    });
    const result = await anexarPilhaFotoAction(null, buildFotoFormData({ foto: big }));
    expect(result).toEqual({ ok: false, error: "Foto acima de 8 MB." });
    expect(attachPilhaFoto).not.toHaveBeenCalled();
  });

  it("propaga erro de attachPilhaFoto", async () => {
    attachPilhaFoto.mockResolvedValueOnce({ error: "Falha no upload da foto." });
    const result = await anexarPilhaFotoAction(null, buildFotoFormData());
    expect(result).toEqual({ ok: false, error: "Falha no upload da foto." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

// --- criarLevantamentoAction / anexarLevantamentoFotoAction (T-113.B) ------

function buildLevantamentoFormData(
  overrides: Record<string, string> = {}
): FormData {
  const fd = new FormData();
  const base: Record<string, string> = {
    pilha_id: "pilha-1",
    data: "2026-09-07",
    volume_m3: "850",
    forma_levantamento: "topografia",
    contaminacao: "limpo",
    ...overrides,
  };
  for (const [k, v] of Object.entries(base)) fd.set(k, v);
  return fd;
}

describe("criarLevantamentoAction", () => {
  it("sucesso: chama createLevantamento e revalida /rap/[id]", async () => {
    createLevantamento.mockResolvedValueOnce({ id: "levant-1" });
    const result = await criarLevantamentoAction(null, buildLevantamentoFormData());

    expect(result).toEqual({ ok: true, levantamentoId: "levant-1" });
    expect(createLevantamento).toHaveBeenCalledWith(
      expect.objectContaining({
        pilha_id: "pilha-1",
        obra_id: OBRA_ID,
        data: "2026-09-07",
        volume_m3: 850,
        forma_levantamento: "topografia",
        contaminacao: "limpo",
        observacao: null,
      })
    );
    expect(revalidatePath).toHaveBeenCalledWith("/rap/pilha-1");
  });

  it("rejeita sem pilha_id, sem chamar createLevantamento", async () => {
    const result = await criarLevantamentoAction(null, buildLevantamentoFormData({ pilha_id: "" }));
    expect(result).toEqual({ ok: false, error: "Pilha não identificada." });
    expect(createLevantamento).not.toHaveBeenCalled();
  });

  it("contaminacao='organica' sem observacao é rejeitado (refine do zod)", async () => {
    const result = (await criarLevantamentoAction(
      null,
      buildLevantamentoFormData({ contaminacao: "organica" })
    )) as { ok: false; fieldErrors?: Record<string, string> };
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.observacao).toMatch(/Descreva a contaminação/);
    expect(createLevantamento).not.toHaveBeenCalled();
  });

  it("contaminacao='organica' com observacao passa e inclui a observação no payload", async () => {
    createLevantamento.mockResolvedValueOnce({ id: "levant-2" });
    const result = await criarLevantamentoAction(
      null,
      buildLevantamentoFormData({ contaminacao: "organica", observacao: "Óleo visível" })
    );
    expect(result).toEqual({ ok: true, levantamentoId: "levant-2" });
    expect(createLevantamento).toHaveBeenCalledWith(
      expect.objectContaining({ contaminacao: "organica", observacao: "Óleo visível" })
    );
  });

  it("rejeita volume não numérico", async () => {
    const result = (await criarLevantamentoAction(
      null,
      buildLevantamentoFormData({ volume_m3: "não-é-número" })
    )) as { ok: false; fieldErrors?: Record<string, string> };
    expect(result.ok).toBe(false);
    expect(createLevantamento).not.toHaveBeenCalled();
  });

  it("propaga erro de createLevantamento", async () => {
    createLevantamento.mockResolvedValueOnce({ error: "Falha ao salvar o levantamento." });
    const result = await criarLevantamentoAction(null, buildLevantamentoFormData());
    expect(result).toEqual({ ok: false, error: "Falha ao salvar o levantamento." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("anexarLevantamentoFotoAction", () => {
  function buildFoto(overrides: { levantamento_id?: string; pilha_id?: string; foto?: File } = {}) {
    const fd = new FormData();
    fd.set("levantamento_id", overrides.levantamento_id ?? "levant-1");
    fd.set("pilha_id", overrides.pilha_id ?? "pilha-1");
    fd.set("foto", overrides.foto ?? new File([JPEG_MINIMO], "foto.jpg", { type: "image/jpeg" }));
    return fd;
  }

  it("sucesso: chama attachLevantamentoFoto e revalida /rap/[id]", async () => {
    attachLevantamentoFoto.mockResolvedValueOnce({ id: "anexo-1" });
    const result = await anexarLevantamentoFotoAction(null, buildFoto());

    expect(result).toEqual({ ok: true, anexoId: "anexo-1" });
    expect(attachLevantamentoFoto).toHaveBeenCalledWith(
      expect.objectContaining({ levantamentoId: "levant-1", obraId: OBRA_ID })
    );
    expect(revalidatePath).toHaveBeenCalledWith("/rap/pilha-1");
  });

  it("rejeita sem levantamento_id", async () => {
    const result = await anexarLevantamentoFotoAction(null, buildFoto({ levantamento_id: "" }));
    expect(result).toEqual({ ok: false, error: "Levantamento não identificado." });
    expect(attachLevantamentoFoto).not.toHaveBeenCalled();
  });

  it("rejeita arquivo que não é imagem", async () => {
    const fd = buildFoto({ foto: new File(["fake"], "doc.pdf", { type: "application/pdf" }) });
    const result = await anexarLevantamentoFotoAction(null, fd);
    expect(result).toEqual({ ok: false, error: "Apenas fotos PNG, JPEG ou WEBP são aceitas." });
    expect(attachLevantamentoFoto).not.toHaveBeenCalled();
  });

  it("envio único: o mesmo identificador duas vezes chega às duas gravações e devolve o mesmo anexo", async () => {
    const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
    attachLevantamentoFoto.mockResolvedValue({ id: ENVIO });
    const a = await anexarLevantamentoFotoAction(null, (() => { const fd = buildFoto(); fd.set("envio_id", ENVIO); return fd; })());
    const b = await anexarLevantamentoFotoAction(null, (() => { const fd = buildFoto(); fd.set("envio_id", ENVIO); return fd; })());
    expect(b).toEqual(a);
    expect(attachLevantamentoFoto).toHaveBeenNthCalledWith(1, expect.objectContaining({ envioId: ENVIO }));
    expect(attachLevantamentoFoto).toHaveBeenNthCalledWith(2, expect.objectContaining({ envioId: ENVIO }));
  });

  it("envio único: sem identificador ou fora do formato (tela antiga) segue sem identificador", async () => {
    attachLevantamentoFoto.mockResolvedValue({ id: "anexo-1" });
    const ruim = buildFoto();
    ruim.set("envio_id", "nao-e-uuid");
    await anexarLevantamentoFotoAction(null, ruim);
    await anexarLevantamentoFotoAction(null, buildFoto());
    expect(attachLevantamentoFoto).toHaveBeenNthCalledWith(1, expect.objectContaining({ envioId: undefined }));
    expect(attachLevantamentoFoto).toHaveBeenNthCalledWith(2, expect.objectContaining({ envioId: undefined }));
  });

  it("propaga erro de attachLevantamentoFoto", async () => {
    attachLevantamentoFoto.mockResolvedValueOnce({ error: "Falha no upload da foto." });
    const result = await anexarLevantamentoFotoAction(null, buildFoto());
    expect(result).toEqual({ ok: false, error: "Falha no upload da foto." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
