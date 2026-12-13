import { describe, it, expect, vi, beforeEach } from "vitest";

const requireUserMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  requireUser: () => requireUserMock(),
}));

const updateMock = vi.fn();
let updateResult: { error: unknown } = { error: null };
const supabaseMock = {
  from: () => ({
    update: (payload: unknown) => {
      updateMock(payload);
      return { eq: () => Promise.resolve(updateResult) };
    },
  }),
};
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

import { salvarPerfilAction } from "../actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireUserMock.mockResolvedValue({ id: "user-1" });
  updateResult = { error: null };
});

describe("salvarPerfilAction", () => {
  it("rejeita nome curto sem chamar update", async () => {
    const result = await salvarPerfilAction({ nome: "A" });
    expect(result.ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("salva com sucesso (nome, cargo, setor — sem telefone)", async () => {
    const result = await salvarPerfilAction({
      nome: "Maria Silva",
      cargo: "Engenheira",
      setor: "Qualidade",
    });
    expect(result).toEqual({ ok: true });
    expect(updateMock).toHaveBeenCalledWith({
      nome: "Maria Silva",
      cargo: "Engenheira",
      setor: "Qualidade",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/perfil");
  });

  it("propaga erro de update", async () => {
    updateResult = { error: { message: "boom" } };
    const result = await salvarPerfilAction({ nome: "Maria Silva" });
    expect(result.ok).toBe(false);
  });
});
