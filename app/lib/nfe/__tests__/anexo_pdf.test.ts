import { describe, it, expect, vi, beforeEach } from "vitest";

// T-224 F4 (item 16): a chave do PDF da NF-e não usa o nome do cliente cru
// (barra, "..", espaço) e o tipo gravado é sempre PDF — o conteúdo já foi
// conferido pela assinatura %PDF em `validateUpload`.
const uploadMock = vi.fn();
const insertMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    storage: { from: () => ({ upload: uploadMock }) },
    from: () => ({
      insert: (row: unknown) => {
        insertMock(row);
        return { select: () => ({ single: async () => ({ data: { id: "anx1" }, error: null }) }) };
      },
    }),
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { attachNfePdf } from "../queries";

describe("T-224 F4 attachNfePdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    uploadMock.mockResolvedValue({ error: null });
  });

  it("saneia o nome na chave e fixa o tipo em application/pdf", async () => {
    const file = new File(["%PDF-1.7"], "../../outro-tenant/nota fiscal.html", { type: "text/html" });
    const r = await attachNfePdf({ nfId: "nf1", obraId: "o1", tenantId: "t1", file });

    const [path, , opts] = uploadMock.mock.calls[0];
    expect(path).toBe("t1/o1/nf1/_._outro-tenant_nota_fiscal.html");
    expect(opts).toMatchObject({ contentType: "application/pdf" });
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({ storage_key: path, mime: "application/pdf" }));
    expect(r.storageKey).toBe(path);
  });
});
