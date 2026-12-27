import { describe, it, expect, vi, beforeEach } from "vitest";
import { criarTenantAction, salvarTenantAction, uploadLogoAction } from "../tenant/actions";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const insertMock = vi.fn();
const uploadMock = vi.fn();
const getPublicUrlMock = vi.fn();
const updateEqMock = vi.fn();
const updatePayloadMock = vi.fn();
const authState = { isTenantAdmin: false };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_tenant_admin: authState.isTenantAdmin } }) }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: insertMock,
      update: (payload: unknown) => {
        updatePayloadMock(payload);
        return { eq: updateEqMock };
      },
    }),
    storage: {
      from: () => ({
        upload: uploadMock,
        getPublicUrl: getPublicUrlMock,
      }),
    },
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// T-224 F4: o logo é validado pela assinatura do conteúdo.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";

describe("criarTenantAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isTenantAdmin = false;
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    insertMock.mockResolvedValue({ error: null });
  });

  it("rejeita quem não é platform_admin", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    const result = await criarTenantAction({ nome: "Nova Concessão", slug: "nova-concessao", cnpj: "" });
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  // "cria a concessão", "grava a política (trim; vazio vira null)" e "unicidade de slug" mudaram de
  // arquivo e de forma: criar cliente agora cria também o administrador, numa transação.
  // Ver `tenant_criar_cliente.test.ts`.

  it("T-227 S2.1: recusa nome > 200 e código > 60", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    const r = await criarTenantAction({
      nome: "Nova Concessão",
      slug: "nova-concessao",
      cnpj: "",
      admin_nome: "Ana Exemplo",
      admin_email: "ana@exemplo.com.br",
      politica_qualidade_nome: "a".repeat(201),
      politica_qualidade_codigo: "b".repeat(61),
    });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors).toHaveProperty("politica_qualidade_nome");
    expect(insertMock).not.toHaveBeenCalled();
  });
});

describe("uploadLogoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isTenantAdmin = true;
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    uploadMock.mockResolvedValue({ error: null });
    getPublicUrlMock.mockReturnValue({ data: { publicUrl: "https://storage.local/tenant-logos/x/logo.png" } });
    updateEqMock.mockResolvedValue({ error: null });
  });

  function fakeFormData(file: File | null) {
    const fd = new FormData();
    if (file) fd.append("logo", file);
    return fd;
  }

  it("rejeita sem arquivo", async () => {
    const result = await uploadLogoAction(TENANT_ID, fakeFormData(null));
    expect(result.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("rejeita arquivo maior que 2MB", async () => {
    const bigContent = new Uint8Array(2 * 1024 * 1024 + 1);
    const file = new File([bigContent], "logo.png", { type: "image/png" });
    const result = await uploadLogoAction(TENANT_ID, fakeFormData(file));
    expect(result.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("rejeita tenant diferente do efetivo quando não é platform_admin", async () => {
    const file = new File([PNG_BYTES], "logo.png", { type: "image/png" });
    const result = await uploadLogoAction("outro-tenant-id", fakeFormData(file));
    expect(result.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("envia o logo e atualiza a referência no tenant", async () => {
    const file = new File([PNG_BYTES], "logo.png", { type: "image/png" });
    const result = await uploadLogoAction(TENANT_ID, fakeFormData(file));
    expect(result.ok).toBe(true);
    expect(uploadMock).toHaveBeenCalledWith(
      `${TENANT_ID}/logo.png`,
      file,
      { cacheControl: "3600", upsert: true, contentType: "image/png" }
    );
    expect(updateEqMock).toHaveBeenCalledWith("id", TENANT_ID);
  });

  // T-177: o logo é servido na ORIGEM do app (/api/arquivos/publico) — HTML
  // ou SVG ali é XSS armazenado. Só imagem raster entra.
  it.each([
    ["logo.html", "text/html"],
    ["logo.svg", "image/svg+xml"],
    ["logo.png", ""],
  ])("rejeita %s (%s) sem subir nada", async (nome, tipo) => {
    const file = new File(["<script>alert(1)</script>"], nome, { type: tipo });
    const result = await uploadLogoAction(TENANT_ID, fakeFormData(file));
    expect(result.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("extensão sai do tipo, não do nome do arquivo", async () => {
    const file = new File([PNG_BYTES], "logo.html", { type: "text/html" });
    expect((await uploadLogoAction(TENANT_ID, fakeFormData(file))).ok).toBe(true);
    expect(uploadMock).toHaveBeenCalledWith(`${TENANT_ID}/logo.png`, file, expect.objectContaining({ contentType: "image/png" }));
  });

  it("só aceita PNG: os outros formatos perdem a transparência ou a cor exata", async () => {
    const r = await uploadLogoAction(TENANT_ID, fakeFormData(new File([JPG_BYTES], "logo.png", { type: "image/png" })));
    expect(r.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("logo padrão grava a cor lida dela; cor inválida é ignorada", async () => {
    const fd = fakeFormData(new File([PNG_BYTES], "l.png"));
    fd.append("cor", "#064b63");
    await uploadLogoAction(TENANT_ID, fd);
    expect(updatePayloadMock).toHaveBeenLastCalledWith({ logo_url: expect.any(String), cor_acento: "#064B63" });
    fd.set("cor", "red;}");
    await uploadLogoAction(TENANT_ID, fd);
    expect(updatePayloadMock).toHaveBeenLastCalledWith({ logo_url: expect.any(String) });
  });

  it("logo branca tem arquivo e coluna próprios e não muda a cor", async () => {
    const fd = fakeFormData(new File([PNG_BYTES], "l.png"));
    fd.append("versao", "branca");
    fd.append("cor", "#FFFFFF");
    await uploadLogoAction(TENANT_ID, fd);
    expect(uploadMock).toHaveBeenCalledWith(`${TENANT_ID}/logo-branca.png`, expect.anything(), expect.anything());
    expect(updatePayloadMock).toHaveBeenLastCalledWith({ logo_branca_url: expect.any(String) });
  });

  it("propaga falha de upload sem tocar no banco", async () => {
    uploadMock.mockResolvedValue({ error: { message: "boom" } });
    const file = new File([PNG_BYTES], "logo.png", { type: "image/png" });
    const result = await uploadLogoAction(TENANT_ID, fakeFormData(file));
    expect(result.ok).toBe(false);
    expect(updateEqMock).not.toHaveBeenCalled();
  });
});

describe("T-214 B-09 salvarTenantAction — colunas de controle só pelo Master", () => {
  const form = {
    nome: "Concessão X",
    slug: "slug-novo",
    cnpj: "",
    status: "suspenso",
    max_versoes_restauraveis: 20,
    endereco: "",
    municipio: "",
    uf: "",
    cep: "",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    updateEqMock.mockResolvedValue({ error: null });
  });

  it("admin do cliente: grava o cadastro, mas não status, slug nem versões", async () => {
    authState.isTenantAdmin = true;
    rpcMock.mockResolvedValue({ data: false, error: null });

    const r = await salvarTenantAction(TENANT_ID, form);

    expect(r.ok).toBe(true);
    const payload = updatePayloadMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.nome).toBe("Concessão X");
    expect(payload).not.toHaveProperty("status");
    expect(payload).not.toHaveProperty("slug");
    expect(payload).not.toHaveProperty("max_versoes_restauraveis");
  });

  it("admin do cliente: grava a cor; sem a cor no envio, a coluna não muda; cor inválida é recusada", async () => {
    authState.isTenantAdmin = true;
    rpcMock.mockResolvedValue({ data: false, error: null });

    await salvarTenantAction(TENANT_ID, { ...form, cor_acento: "#064B63" });
    expect(updatePayloadMock.mock.calls[0][0]).toMatchObject({ cor_acento: "#064B63" });
    await salvarTenantAction(TENANT_ID, form);
    expect(updatePayloadMock.mock.calls[1][0]).not.toHaveProperty("cor_acento");
    const r = await salvarTenantAction(TENANT_ID, { ...form, cor_acento: "red;}" });
    expect(r.ok).toBe(false);
    expect(updatePayloadMock).toHaveBeenCalledTimes(2);
  });

  it("Master: grava status, slug e versões", async () => {
    authState.isTenantAdmin = false;
    rpcMock.mockResolvedValue({ data: true, error: null });

    const r = await salvarTenantAction(TENANT_ID, form);

    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).toMatchObject({
      status: "suspenso",
      slug: "slug-novo",
      max_versoes_restauraveis: 20,
    });
  });
});

describe("T-227 S2.1 salvarTenantAction — política de qualidade (C5)", () => {
  const base = {
    nome: "Concessão X",
    slug: "slug-x",
    cnpj: "",
    status: "ativo",
    max_versoes_restauraveis: 20,
    endereco: "",
    municipio: "",
    uf: "",
    cep: "",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    updateEqMock.mockResolvedValue({ error: null });
    authState.isTenantAdmin = true;
    rpcMock.mockResolvedValue({ data: false, error: null });
  });

  it("admin do cliente grava nome e código (trim)", async () => {
    const r = await salvarTenantAction(TENANT_ID, {
      ...base,
      politica_qualidade_nome: "  Política de Controle Tecnológico de Obras ",
      politica_qualidade_codigo: " IN-ENG-01-R07 ",
    });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).toMatchObject({
      politica_qualidade_nome: "Política de Controle Tecnológico de Obras",
      politica_qualidade_codigo: "IN-ENG-01-R07",
    });
  });

  it("vazios viram null", async () => {
    const r = await salvarTenantAction(TENANT_ID, {
      ...base,
      politica_qualidade_nome: "  ",
      politica_qualidade_codigo: "",
    });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).toMatchObject({
      politica_qualidade_nome: null,
      politica_qualidade_codigo: null,
    });
  });

  it("recusa nome com mais de 200 e código com mais de 60 caracteres", async () => {
    const r = await salvarTenantAction(TENANT_ID, {
      ...base,
      politica_qualidade_nome: "a".repeat(201),
      politica_qualidade_codigo: "b".repeat(61),
    });
    expect(r.ok).toBe(false);
    expect(updatePayloadMock).not.toHaveBeenCalled();
  });
});

describe("0230 salvarTenantAction — prazo da NC automática (dias corridos, por cliente)", () => {
  const base = {
    nome: "Concessão X",
    slug: "slug-x",
    cnpj: "",
    status: "ativo",
    max_versoes_restauraveis: 20,
    endereco: "",
    municipio: "",
    uf: "",
    cep: "",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    updateEqMock.mockResolvedValue({ error: null });
    authState.isTenantAdmin = true;
    rpcMock.mockResolvedValue({ data: false, error: null });
  });

  it("administrador do cliente grava o prazo", async () => {
    const r = await salvarTenantAction(TENANT_ID, { ...base, prazo_nc_automatica_dias: 10 });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).toMatchObject({ prazo_nc_automatica_dias: 10 });
  });

  it("sem o campo no envio, a coluna não entra no update (banco sem a migration segue salvando o resto)", async () => {
    const r = await salvarTenantAction(TENANT_ID, base);
    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).not.toHaveProperty("prazo_nc_automatica_dias");
  });

  it("Master (sem ser administrador do cliente) não muda o prazo", async () => {
    authState.isTenantAdmin = false;
    rpcMock.mockResolvedValue({ data: true, error: null });
    const r = await salvarTenantAction(TENANT_ID, { ...base, prazo_nc_automatica_dias: 10 });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).not.toHaveProperty("prazo_nc_automatica_dias");
  });

  it("Master que assumiu o cliente A e edita o cliente B não muda o prazo do B (o resto salva)", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    const r = await salvarTenantAction("33333333-3333-3333-3333-333333333333", { ...base, prazo_nc_automatica_dias: 10 });
    expect(r.ok).toBe(true);
    expect(updatePayloadMock.mock.calls[0][0]).not.toHaveProperty("prazo_nc_automatica_dias");
  });

  it("fora de 1 a 90, ou não inteiro, é recusado com a frase do campo", async () => {
    for (const v of [0, 91, 7.5]) {
      updatePayloadMock.mockClear();
      const r = await salvarTenantAction(TENANT_ID, { ...base, prazo_nc_automatica_dias: v });
      expect(r).toMatchObject({ ok: false, fieldErrors: { prazo_nc_automatica_dias: expect.any(String) } });
      expect(updatePayloadMock).not.toHaveBeenCalled();
    }
  });
});
