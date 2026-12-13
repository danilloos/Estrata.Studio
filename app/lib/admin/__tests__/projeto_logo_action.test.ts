import { describe, it, expect, vi, beforeEach } from "vitest";
import { uploadProjetoLogoAction } from "../projeto/actions";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const projetoSelectMock = vi.fn();
const uploadMock = vi.fn();
const getPublicUrlMock = vi.fn();
const updateMock = vi.fn();
const updateEqMock = vi.fn();
const authState = { isTenantAdmin: true };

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
        if (table === "projeto") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      update: (patch: unknown) => {
        updateMock(table, patch);
        return { eq: updateEqMock };
      },
    }),
    storage: { from: () => ({ upload: uploadMock, getPublicUrl: getPublicUrlMock }) },
  }),
}));

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// T-224 F4: o logo é validado pela assinatura do conteúdo.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";

function fd(file: File | null) {
  const f = new FormData();
  if (file) f.append("logo", file);
  return f;
}

describe("T-210 uploadProjetoLogoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isTenantAdmin = true;
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID, tenant_id: TENANT_ID } });
    uploadMock.mockResolvedValue({ error: null });
    getPublicUrlMock.mockReturnValue({ data: { publicUrl: "https://storage.local/tenant-logos/x.png" } });
    updateEqMock.mockResolvedValue({ error: null });
  });

  it("nega quem não é administrador", async () => {
    authState.isTenantAdmin = false;
    const r = await uploadProjetoLogoAction(PROJETO_ID, fd(new File([PNG_BYTES], "l.png", { type: "image/png" })));
    expect(r.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("nega concessão invisível pela RLS (outro tenant)", async () => {
    projetoSelectMock.mockResolvedValue({ data: null });
    const r = await uploadProjetoLogoAction(PROJETO_ID, fd(new File([PNG_BYTES], "l.png", { type: "image/png" })));
    expect(r.ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("rejeita sem arquivo, maior que 2 MB e SVG", async () => {
    expect((await uploadProjetoLogoAction(PROJETO_ID, fd(null))).ok).toBe(false);
    const grande = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "l.png", { type: "image/png" });
    expect((await uploadProjetoLogoAction(PROJETO_ID, fd(grande))).ok).toBe(false);
    const svg = new File(["<svg/>"], "l.svg", { type: "image/svg+xml" });
    expect((await uploadProjetoLogoAction(PROJETO_ID, fd(svg))).ok).toBe(false);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("envia no caminho do tenant da concessão e grava projeto.logo_url com cache-bust", async () => {
    const file = new File([PNG_BYTES], "l.png", { type: "image/png" });
    const r = await uploadProjetoLogoAction(PROJETO_ID, fd(file));
    expect(r.ok).toBe(true);
    expect(uploadMock).toHaveBeenCalledWith(`${TENANT_ID}/projeto-${PROJETO_ID}.png`, file,
      { cacheControl: "3600", upsert: true, contentType: "image/png" });
    expect(updateMock).toHaveBeenCalledWith("projeto",
      { logo_url: expect.stringMatching(/^https:\/\/storage\.local\/tenant-logos\/x\.png\?v=\d+$/) });
    expect(updateEqMock).toHaveBeenCalledWith("id", PROJETO_ID);
  });
});
