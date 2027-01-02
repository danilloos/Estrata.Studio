import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  admin: true,
  definir: vi.fn(),
  criar: vi.fn(),
  atualizar: vi.fn(),
  revalidar: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidar }));
vi.mock("@/lib/auth", () => ({
  SO_CONSULTA: "só consulta",
  podeEscrever: async () => true,
  autorizar: async () => ({ isTenantAdmin: h.admin }),
  podeAdministrarCliente: (c: { isTenantAdmin: boolean }) => c.isTenantAdmin,
}));
vi.mock("@/lib/fornecedor/queries", () => ({
  definirHomologacaoLigante: h.definir,
  createFornecedor: h.criar,
  updateFornecedor: h.atualizar,
}));

import { alterarHomologacaoLiganteAction, createFornecedorAction, updateFornecedorAction } from "../actions";

beforeEach(() => {
  vi.clearAllMocks();
  h.admin = true;
  h.definir.mockResolvedValue({ ok: true });
  h.criar.mockResolvedValue({ id: "f1" });
  h.atualizar.mockResolvedValue({ ok: true });
});

describe("alterarHomologacaoLiganteAction", () => {
  it("quem não é administrador do cliente não homologa e o banco não é chamado", async () => {
    h.admin = false;
    expect(await alterarHomologacaoLiganteAction("f1", true)).toEqual({ ok: false, error: "Só o administrador da empresa homologa fornecedor de ligante." });
    expect(h.definir).not.toHaveBeenCalled();
    expect(h.revalidar).not.toHaveBeenCalled();
  });

  it("administrador homologa e a lista é revalidada", async () => {
    expect(await alterarHomologacaoLiganteAction("f1", true)).toEqual({ ok: true });
    expect(h.definir).toHaveBeenCalledWith("f1", true);
    expect(h.revalidar).toHaveBeenCalledWith("/fornecedores");
  });

  it("42501 do banco vira a frase da homologação", async () => {
    h.definir.mockResolvedValue({ ok: false, error: "Só o administrador da empresa muda a homologação do fornecedor de ligante." });
    expect(await alterarHomologacaoLiganteAction("f1", false)).toEqual({
      ok: false,
      error: "Só o administrador da empresa muda a homologação do fornecedor de ligante.",
    });
    expect(h.revalidar).not.toHaveBeenCalled();
  });
});

describe("criar e editar fornecedor: a marca só segue do administrador", () => {
  function form(extra: Record<string, string> = {}) {
    const fd = new FormData();
    fd.set("id", "f1");
    fd.set("nome", "Fornecedor Exemplo");
    fd.set("cnpj", "11222333000181");
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  }

  it("administrador com a caixa marcada manda true; sem a caixa, false", async () => {
    await createFornecedorAction(null, form({ homologado_ligante: "on" }));
    expect(h.criar.mock.calls[0][0]).toMatchObject({ homologado_ligante: true });
    await createFornecedorAction(null, form());
    expect(h.criar.mock.calls[1][0]).toMatchObject({ homologado_ligante: false });
  });

  it("quem não é administrador nunca manda a marca, mesmo forjando o campo", async () => {
    h.admin = false;
    await createFornecedorAction(null, form({ homologado_ligante: "on" }));
    expect(h.criar.mock.calls[0][0].homologado_ligante).toBeUndefined();
    await updateFornecedorAction(null, form({ homologado_ligante: "on" }));
    expect(h.atualizar.mock.calls[0][1].homologado_ligante).toBeUndefined();
  });
});
