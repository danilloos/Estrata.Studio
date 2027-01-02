import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ admin: true, incluir: vi.fn(), remover: vi.fn(), revalidar: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidar }));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ isTenantAdmin: h.admin }),
  podeAdministrarCliente: (c: { isTenantAdmin: boolean }) => c.isTenantAdmin,
}));
vi.mock("@/lib/cnpj_aceito/queries", () => ({ incluirCnpjAceito: h.incluir, removerCnpjAceito: h.remover }));

import { incluirCnpjAceitoAction, removerCnpjAceitoAction } from "../actions";

function form(cnpj: string, razao: string) {
  const fd = new FormData();
  fd.set("cnpj", cnpj);
  fd.set("razao_social", razao);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.admin = true;
  h.incluir.mockResolvedValue({ ok: true });
  h.remover.mockResolvedValue({ ok: true });
});

describe("incluirCnpjAceitoAction", () => {
  it("quem não é administrador do cliente é recusado e o banco não é chamado", async () => {
    h.admin = false;
    const r = await incluirCnpjAceitoAction(null, form("11444777000161", "Empresa Exemplo Ltda"));
    expect(r).toEqual({ ok: false, error: "Só o administrador da empresa muda a lista de CNPJ aceitos." });
    expect(h.incluir).not.toHaveBeenCalled();
  });

  it("CNPJ com máscara chega ao banco só com dígitos e a página é revalidada", async () => {
    const r = await incluirCnpjAceitoAction(null, form("11.444.777/0001-61", "  Empresa Exemplo Ltda "));
    expect(r).toEqual({ ok: true });
    expect(h.incluir).toHaveBeenCalledWith({ cnpj: "11444777000161", razao_social: "Empresa Exemplo Ltda" });
    expect(h.revalidar).toHaveBeenCalledWith("/admin/minha-empresa");
  });

  it("13 dígitos é recusado antes do banco", async () => {
    const r = await incluirCnpjAceitoAction(null, form("1144477700016", "Empresa Exemplo Ltda"));
    expect(r?.ok).toBe(false);
    expect(h.incluir).not.toHaveBeenCalled();
  });

  it("a frase do banco volta sem revalidar", async () => {
    h.incluir.mockResolvedValue({ ok: false, error: "Este CNPJ já está na lista." });
    const r = await incluirCnpjAceitoAction(null, form("11444777000161", "Empresa Exemplo Ltda"));
    expect(r).toEqual({ ok: false, error: "Este CNPJ já está na lista." });
    expect(h.revalidar).not.toHaveBeenCalled();
  });
});

describe("removerCnpjAceitoAction", () => {
  it("quem não é administrador do cliente é recusado e o banco não é chamado", async () => {
    h.admin = false;
    expect(await removerCnpjAceitoAction("l1")).toEqual({ ok: false, error: "Só o administrador da empresa muda a lista de CNPJ aceitos." });
    expect(h.remover).not.toHaveBeenCalled();
  });

  it("administrador remove e a página é revalidada", async () => {
    expect(await removerCnpjAceitoAction("l1")).toEqual({ ok: true });
    expect(h.remover).toHaveBeenCalledWith("l1");
    expect(h.revalidar).toHaveBeenCalledWith("/admin/minha-empresa");
  });
});
